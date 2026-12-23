package io.github.novaatlasli.fortis;

import android.database.Cursor;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteDatabaseCorruptException;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteStatement;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 本地数据库（系统自带的 SQLite）。表结构和升级语句都在内容层 src/db.js，这里只负责执行、备份和损坏恢复。
 * 数据库损坏时，系统默认的做法是直接删库；这里改成把坏文件改名留存，再从最近的备份恢复。
 */
@CapacitorPlugin(name = "FortisDb")
public class FortisDbPlugin extends Plugin {
    private static final String NAME = "fortis.db";
    private static final int KEEP_DAILY = 7, KEEP_MONTHLY = 6;

    private SQLiteDatabase db;
    private String recovered = "";   // 本次启动如果恢复过，记下来源
    private volatile boolean corrupt = false;

    private File dbFile() { return getContext().getDatabasePath(NAME); }
    private File backupDir() { File d = new File(getContext().getFilesDir(), "backups"); d.mkdirs(); return d; }

    @PluginMethod
    public synchronized void open(PluginCall call) {
        try {
            if (db == null || !db.isOpen()) {
                File f = dbFile();
                if (f.getParentFile() != null) f.getParentFile().mkdirs();
                boolean gone = f.length() == 0 && backups().length > 0; // 有备份却没有库：上次恢复中断，或文件丢失
                db = gone ? null : tryOpen(f);
                if (db == null) recover(f);
            }
            call.resolve(describe());
        } catch (Throwable t) {
            call.reject("数据库打不开：" + t.getMessage());
        }
    }

    /** 打开并检查；文件损坏返回 null，其他错误（例如存储空间不足）照常抛出，不能当成损坏处理。 */
    private SQLiteDatabase tryOpen(File f) {
        corrupt = false;
        SQLiteDatabase d = null;
        try {
            d = SQLiteDatabase.openDatabase(f.getPath(), null,
                SQLiteDatabase.CREATE_IF_NECESSARY | SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING, x -> corrupt = true);
            try (Cursor c = d.rawQuery("PRAGMA quick_check(1)", null)) {
                if (!c.moveToFirst() || !"ok".equalsIgnoreCase(c.getString(0))) corrupt = true;
            }
        } catch (SQLiteDatabaseCorruptException e) {
            corrupt = true;
        } catch (RuntimeException e) {
            if (!corrupt) { if (d != null) d.close(); throw e; }
        }
        if (!corrupt) return d;
        if (d != null) try { d.close(); } catch (RuntimeException ignored) { }
        return null;
    }

    private void recover(File f) throws IOException {
        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
        for (String s : new String[] { "", "-wal", "-shm", "-journal" }) {
            File x = new File(f.getPath() + s);
            if (x.exists() && !x.renameTo(new File(f.getPath() + ".corrupt-" + stamp + s))) throw new IOException("坏文件移不开");
        }
        File[] b = backups();
        for (int i = b.length - 1; i >= 0; i--) {
            File tmp = new File(f.getPath() + ".restore"); // 先在旁边验好再换上，中途断掉也不会留下半个库
            for (String s : new String[] { "", "-wal", "-shm", "-journal" }) new File(tmp.getPath() + s).delete();
            copy(b[i], tmp);
            SQLiteDatabase t = tryOpen(tmp);
            if (t == null) continue;
            t.close();
            if (!tmp.renameTo(f)) throw new IOException("备份换不上");
            db = tryOpen(f);
            if (db != null) { recovered = b[i].getName(); return; }
        }
        db = tryOpen(f);
        if (db == null) throw new IOException("重建失败");
        recovered = "空库";
    }

    /** 在一个事务里依次执行；任何一句失败，全部撤销。带 version 时，在同一个事务里更新结构版本。 */
    @PluginMethod
    public synchronized void exec(PluginCall call) {
        if (db == null) { call.reject("数据库还没打开"); return; }
        JSArray list = call.getArray("statements", new JSArray());
        Integer version = call.getInt("version");
        try { db.beginTransactionNonExclusive(); } catch (Throwable t) { call.reject("写入失败：" + t.getMessage()); return; }
        try {
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.getJSONObject(i);
                JSONArray args = o.optJSONArray("args");
                if (args == null || args.length() == 0) { db.execSQL(o.getString("sql")); continue; }
                try (SQLiteStatement st = db.compileStatement(o.getString("sql"))) { bind(st, args); st.execute(); }
            }
            if (version != null) db.setVersion(version);
            db.setTransactionSuccessful();
        } catch (Throwable t) {
            try { db.endTransaction(); } catch (Throwable ignored) { }
            call.reject("写入失败：" + t.getMessage());
            return;
        }
        try { db.endTransaction(); } catch (Throwable t) { call.reject("写入失败：" + t.getMessage()); return; }
        call.resolve();
    }

    @PluginMethod
    public synchronized void query(PluginCall call) {
        if (db == null) { call.reject("数据库还没打开"); return; }
        String sql = call.getString("sql", "");
        JSArray args = call.getArray("args", new JSArray());
        try (Cursor c = db.rawQueryWithFactory((d, driver, table, q) -> {
                try { bind(q, args); } catch (JSONException e) { throw new IllegalArgumentException(e); }
                return new SQLiteCursor(driver, table, q);
            }, sql, null, null)) {
            JSArray rows = new JSArray();
            String[] names = c.getColumnNames();
            while (c.moveToNext()) {
                JSObject r = new JSObject();
                for (int i = 0; i < names.length; i++) {
                    switch (c.getType(i)) {
                        case Cursor.FIELD_TYPE_NULL: r.put(names[i], JSONObject.NULL); break;
                        case Cursor.FIELD_TYPE_INTEGER: r.put(names[i], c.getLong(i)); break;
                        case Cursor.FIELD_TYPE_FLOAT: r.put(names[i], c.getDouble(i)); break;
                        default: r.put(names[i], c.getString(i));
                    }
                }
                rows.put(r);
            }
            JSObject ret = new JSObject();
            ret.put("rows", rows);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("读取失败：" + t.getMessage());
        }
    }

    /** 每天一份备份：保留最近 7 天，另外每月第一份保留 6 个月。 */
    @PluginMethod
    public synchronized void backup(PluginCall call) {
        if (db == null) { call.reject("数据库还没打开"); return; }
        try {
            boolean flushed = false;
            try (Cursor c = db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE)", null)) { flushed = c.moveToFirst() && c.getInt(0) == 0; }
            if (!flushed) { call.reject("数据库正忙，稍后再备份"); return; }
            File out = new File(backupDir(), "fortis-" + new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date()) + ".db");
            File tmp = new File(backupDir(), "tmp");
            copy(dbFile(), tmp);
            if (!tmp.renameTo(out)) throw new IOException("备份文件写不进去");
            prune();
            call.resolve(describe());
        } catch (Throwable t) {
            call.reject("备份失败：" + t.getMessage());
        }
    }

    private void prune() {
        File[] b = backups();
        String month = "";
        java.util.ArrayList<File> monthly = new java.util.ArrayList<>();
        for (File f : b) { String m = f.getName().substring(7, 14); if (!m.equals(month)) { month = m; monthly.add(f); } }
        while (monthly.size() > KEEP_MONTHLY) monthly.remove(0);
        for (int i = 0; i < b.length - KEEP_DAILY; i++) if (!monthly.contains(b[i])) b[i].delete();
    }

    private File[] backups() {
        File[] b = backupDir().listFiles((d, n) -> n.matches("fortis-\\d{4}-\\d{2}-\\d{2}\\.db"));
        if (b == null) return new File[0];
        Arrays.sort(b, (x, y) -> x.getName().compareTo(y.getName()));
        return b;
    }

    @PluginMethod
    public synchronized void info(PluginCall call) {
        if (db == null) { call.reject("数据库还没打开"); return; }
        try { call.resolve(describe()); } catch (Throwable t) { call.reject("读取失败：" + t.getMessage()); }
    }

    private JSObject describe() {
        JSObject r = new JSObject();
        r.put("version", db.getVersion());
        r.put("bytes", dbFile().length());
        try (Cursor c = db.rawQuery("SELECT sqlite_version()", null)) { if (c.moveToFirst()) r.put("sqlite", c.getString(0)); }
        File[] b = backups();
        r.put("backups", b.length);
        r.put("lastBackup", b.length == 0 ? "" : b[b.length - 1].getName().substring(7, 17));
        r.put("recovered", recovered);
        return r;
    }

    private static void bind(SQLiteProgram p, JSONArray a) throws JSONException {
        for (int i = 0; i < a.length(); i++) {
            Object v = a.get(i);
            if (v == null || v == JSONObject.NULL) p.bindNull(i + 1);
            else if (v instanceof Boolean) p.bindLong(i + 1, (Boolean) v ? 1 : 0);
            else if (v instanceof Integer || v instanceof Long) p.bindLong(i + 1, ((Number) v).longValue());
            else if (v instanceof Number) p.bindDouble(i + 1, ((Number) v).doubleValue());
            else p.bindString(i + 1, String.valueOf(v));
        }
    }

    private static void copy(File from, File to) throws IOException {
        try (InputStream in = new FileInputStream(from); FileOutputStream out = new FileOutputStream(to)) {
            pump(in, out);
            out.getFD().sync();
        }
    }

    private static void pump(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[1 << 16];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
    }
}
