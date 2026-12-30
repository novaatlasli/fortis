package io.github.novaatlasli.fortis;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import org.json.JSONException;

@CapacitorPlugin(name = "Reminders", permissions = { @Permission(alias = "notify", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class RemindersPlugin extends Plugin {
    /** 所有插件共用一条线程；排提醒要登记几十个闹钟，单独排队做，免得挡住数据库写入。 */
    private final java.util.concurrent.ExecutorService line = java.util.concurrent.Executors.newSingleThreadExecutor();

    @Override
    public void load() { try { Reminders.tidy(getContext()); RingService.recover(getContext()); } catch (RuntimeException ignored) { } }

    /* ---------- 通知权限 ---------- */
    private void state(PluginCall call) { JSObject r = new JSObject(); r.put("ok", NotificationManagerCompat.from(getContext()).areNotificationsEnabled()); call.resolve(r); }
    @PluginMethod
    public void notifyState(PluginCall call) { state(call); }
    @PluginMethod
    public void askNotify(PluginCall call) { if (Build.VERSION.SDK_INT >= 33 && !NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) requestPermissionForAlias("notify", call, "asked"); else state(call); }
    @PermissionCallback
    private void asked(PluginCall call) { state(call); }

    /* ---------- 铃声 ---------- */
    private static boolean strong(PluginCall call) { return "strong".equals(call.getString("kind")); }
    @PluginMethod
    public void tones(PluginCall call) {
        new Thread(() -> { try { JSObject r = new JSObject(); r.put("now", Tones.get(getContext(), strong(call))); if (strong(call)) r.put("vol", Tones.volume(getContext())); r.put("list", Tones.list(getContext(), strong(call))); call.resolve(r); } catch (JSONException e) { call.reject("铃声列表读取失败"); } }).start();
    }
    @PluginMethod
    public void playTone(PluginCall call) { new Thread(() -> { try { Tones.play(getContext(), call.getString("id", ""), strong(call)); call.resolve(); } catch (Exception e) { call.reject("此铃声无法播放"); } }).start(); }
    @PluginMethod
    public void setVolume(PluginCall call) { Tones.setVolume(getContext(), call.getInt("v", 100)); call.resolve(); }
    @PluginMethod
    public void stopTone(PluginCall call) { Tones.quit(); call.resolve(); }
    @PluginMethod
    public void setTone(PluginCall call) { Tones.set(getContext(), strong(call), call.getString("id", "")); Reminders.tidy(getContext()); call.resolve(); }
    @PluginMethod
    public void pickTone(PluginCall call) {
        try { startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*"), "tonePicked"); } catch (Exception e) { call.reject("这台手机没有文件选择器"); }
    }
    /** 复制一份到应用里，原文件删了也不影响；放得出声音才算数。 */
    @ActivityCallback
    private void tonePicked(PluginCall call, ActivityResult result) {
        if (call == null) return; Uri u = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null; if (u == null) { call.resolve(new JSObject()); return; }
        new Thread(() -> {
            Context c = getContext(); File tmp = new File(c.getCacheDir(), "tone.tmp"); String name = "我的铃声";
            try (android.database.Cursor q = c.getContentResolver().query(u, new String[] { android.provider.OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (q != null && q.moveToFirst() && !q.isNull(0)) name = q.getString(0).replaceAll("\\.[^.]*$", ""); } catch (RuntimeException ignored) { }
            try (InputStream in = c.getContentResolver().openInputStream(u); OutputStream out = new FileOutputStream(tmp)) {
                byte[] b = new byte[1 << 16]; long n = 0; for (int k; (k = in.read(b)) > 0; ) { n += k; if (n > 20_000_000) throw new java.io.IOException("文件超过 20 MB"); out.write(b, 0, k); }
            } catch (Exception e) { tmp.delete(); call.reject("文件超过 20 MB".equals(e.getMessage()) ? "文件超过 20 MB" : "无法读取此文件"); return; }
            try { Tones.open(c, Uri.fromFile(tmp), true, false).release(); } catch (Exception e) { tmp.delete(); call.reject("此文件无法用作铃声"); return; }
            File[] old = Tones.dir(c).listFiles(); File to = new File(Tones.dir(c), "custom-" + System.currentTimeMillis()); if (!tmp.renameTo(to)) { tmp.delete(); call.reject("铃声保存失败"); return; }
            if (old != null) for (File f : old) f.delete();
            Tones.remember(c, name); JSObject r = new JSObject(); r.put("id", "file:" + to.getName()); call.resolve(r);
        }).start();
    }

    @PluginMethod
    public void setAll(PluginCall call) {
        line.execute(() -> {
            try { Reminders.setAll(getContext(), call.getArray("list", new JSArray())); JSObject r = new JSObject(); r.put("armed", Reminders.armed(getContext())); call.resolve(r); }
            catch (Exception e) { call.reject("提醒没有排上：" + e.getMessage()); }
        });
    }
    @PluginMethod
    public void put(PluginCall call) {
        line.execute(() -> { try { Reminders.put(getContext(), call.getData()); call.resolve(); } catch (JSONException | RuntimeException e) { call.reject("提醒没有排上：" + e.getMessage()); } });
    }
    @PluginMethod
    public void cancel(PluginCall call) { line.execute(() -> { Integer id = call.getInt("id"); if (id != null) Reminders.remove(getContext(), id); call.resolve(); }); }
    @PluginMethod
    public void log(PluginCall call) { JSObject r = new JSObject(); r.put("list", Reminders.log(getContext())); r.put("armed", Reminders.armed(getContext())); call.resolve(r); }

    static boolean fullScreen(Context c) { return Build.VERSION.SDK_INT < 34 || ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).canUseFullScreenIntent(); }
    @PluginMethod
    public void canFullScreen(PluginCall call) { JSObject r = new JSObject(); r.put("ok", fullScreen(getContext())); call.resolve(r); }
    @PluginMethod
    public void openFullScreen(PluginCall call) {
        Uri pkg = Uri.parse("package:" + getContext().getPackageName());
        try { getActivity().startActivity(new Intent(Build.VERSION.SDK_INT >= 34 ? Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT : Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)); }
        catch (Exception e) { getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)); }
        call.resolve();
    }
}
