package io.github.novaatlasli.fortis;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** 提醒的铃声：应用自带的、手机系统里的、自己选的文件。选中的记成一个字符串：app:名字、uri:地址、file:文件名。 */
final class Tones {
    private static final String[][] NOTICE = { { "tone_mallet", "木琴" }, { "tone_drop", "水滴" }, { "tone_bell", "钟声" } };
    private static final String[][] RING = { { "ring_dawn", "晨光" }, { "ring_chime", "铃音" }, { "ring_pulse", "脉冲" } };
    private static final int SYSTEM_MAX = 80;
    private static MediaPlayer trial;
    private static Context app;
    private static volatile int turn; // 弹窗已关掉的，准备好了也不再播
    private static final Handler ui = new Handler(Looper.getMainLooper());

    private Tones() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fortis_tones", Context.MODE_PRIVATE); }
    static String get(Context c, boolean strong) { return prefs(c).getString(strong ? "strong" : "normal", "app:" + (strong ? RING : NOTICE)[0][0]); }
    static void set(Context c, boolean strong, String id) { prefs(c).edit().putString(strong ? "strong" : "normal", id).commit(); }

    /* ---------- 强提醒的响铃音量：响的时候临时调闹钟音量，响完放回去，不影响手机自己的闹钟 ---------- */
    /** 没设过时跟随手机当前的闹钟音量。 */
    static int volume(Context c) { int v = prefs(c).getInt("vol", 0); if (v > 0) return v; AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); int p = prefs(c).getInt("volBack", -1); return Math.max(5, Math.round((p >= 0 ? p : am.getStreamVolume(AudioManager.STREAM_ALARM)) * 20f / am.getStreamMaxVolume(AudioManager.STREAM_ALARM)) * 5); }
    static void setVolume(Context c, int v) { prefs(c).edit().putInt("vol", Math.max(5, Math.min(100, v))).commit(); }
    static synchronized void raise(Context c) {
        int v = prefs(c).getInt("vol", 0); if (v <= 0) return;
        try {
            AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); int to = Math.max(1, Math.round(am.getStreamMaxVolume(AudioManager.STREAM_ALARM) * v / 100f)), now = am.getStreamVolume(AudioManager.STREAM_ALARM);
            SharedPreferences.Editor e = prefs(c).edit().putInt("volSet", to); if (prefs(c).getInt("volBack", -1) < 0) e.putInt("volBack", now); e.commit(); if (to != now) am.setStreamVolume(AudioManager.STREAM_ALARM, to, 0);
        } catch (RuntimeException ignored) { } // 系统不让改时按原来的音量响
    }
    /** 响铃途中用户自己又调过音量的，以用户调的为准。 */
    static synchronized void lower(Context c) {
        int back = prefs(c).getInt("volBack", -1); if (back < 0) return;
        try { AudioManager am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE); if (am.getStreamVolume(AudioManager.STREAM_ALARM) == prefs(c).getInt("volSet", -1)) am.setStreamVolume(AudioManager.STREAM_ALARM, back, 0); } catch (RuntimeException ignored) { }
        prefs(c).edit().remove("volBack").remove("volSet").commit();
    }

    static File dir(Context c) { File d = new File(c.getFilesDir(), "tones"); d.mkdirs(); return d; }

    /** 找不到（文件被删、换了手机）时返回 null，由调用的地方退回自带铃声。 */
    static Uri uri(Context c, String id) {
        if (id.startsWith("app:")) { int r = raw(c, id.substring(4)); return r == 0 ? null : Uri.parse("android.resource://" + c.getPackageName() + "/raw/" + id.substring(4)); }
        if (id.startsWith("uri:")) return Uri.parse(id.substring(4));
        if (id.startsWith("file:")) { File f = new File(dir(c), new File(id.substring(5)).getName()); return f.exists() ? Uri.fromFile(f) : null; }
        return null;
    }
    private static int raw(Context c, String name) {
        switch (name) { // 写明每个资源，免得打包时被当成没用到的文件删掉
            case "tone_mallet": return R.raw.tone_mallet; case "tone_drop": return R.raw.tone_drop; case "tone_bell": return R.raw.tone_bell;
            case "ring_dawn": return R.raw.ring_dawn; case "ring_chime": return R.raw.ring_chime; case "ring_pulse": return R.raw.ring_pulse; default: return 0;
        }
    }
    static Uri fallback(Context c, boolean strong) { return uri(c, "app:" + (strong ? RING : NOTICE)[0][0]); }

    static JSONArray list(Context c, boolean strong) throws JSONException {
        JSONArray out = new JSONArray();
        for (String[] t : strong ? RING : NOTICE) out.put(new JSONObject().put("id", "app:" + t[0]).put("name", t[1]).put("from", "app"));
        if (strong) { String name = prefs(c).getString("fileName", ""); File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) if (f.getName().startsWith("custom")) out.put(new JSONObject().put("id", "file:" + f.getName()).put("name", name.isEmpty() ? "我的铃声" : name).put("from", "file")); }
        try {
            RingtoneManager m = new RingtoneManager(c); m.setType(strong ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION); Cursor q = m.getCursor();
            for (int i = 0; q != null && i < Math.min(SYSTEM_MAX, q.getCount()); i++) if (q.moveToPosition(i)) out.put(new JSONObject().put("id", "uri:" + m.getRingtoneUri(i)).put("name", q.getString(RingtoneManager.TITLE_COLUMN_INDEX)).put("from", "system"));
            if (q != null) q.close();
        } catch (RuntimeException ignored) { } // 个别系统不给列表，自带的仍可用
        return out;
    }
    static void remember(Context c, String name) { prefs(c).edit().putString("fileName", name).commit(); }

    static MediaPlayer open(Context c, Uri u, boolean strong, boolean loop) throws java.io.IOException {
        MediaPlayer p = new MediaPlayer();
        try {
            p.setAudioAttributes(new AudioAttributes.Builder().setUsage(strong ? AudioAttributes.USAGE_ALARM : AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            p.setDataSource(c, u); p.setLooping(loop); p.prepare(); return p;
        } catch (java.io.IOException | RuntimeException e) { p.release(); throw e; }
    }
    /** 试听，最多 8 秒。 */
    static synchronized void play(Context c, String id, boolean strong) throws java.io.IOException {
        hush(); int mine = ++turn; Uri u = uri(c, id); if (u == null) throw new java.io.IOException("铃声不存在"); final MediaPlayer p = open(c, u, strong, false); if (mine != turn) { p.release(); return; } trial = p; app = c.getApplicationContext(); if (strong) raise(c); p.setOnCompletionListener(x -> hush(p)); p.start(); ui.postDelayed(() -> hush(p), 8000);
    }
    static void quit() { turn++; hush(); }
    static synchronized void hush() { if (trial != null) hush(trial); }
    private static synchronized void hush(MediaPlayer p) { if (trial != p) return; trial = null; try { p.stop(); } catch (IllegalStateException ignored) { } p.release(); if (!RingService.sounding()) lower(app); }
}
