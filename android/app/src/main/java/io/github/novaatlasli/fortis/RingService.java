package io.github.novaatlasli.fortis;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 强提醒响铃。做法和闹钟应用相同：自己用闹钟音量放铃声、自己显示页面，不靠通知，所以应用被设成静默、开着免打扰时仍然响。
 * 锁屏或熄屏时显示全屏页；正在用手机时在屏幕上方显示横幅。几条同时到，合在一起响，一次处理。
 */
public class RingService extends Service {
    static final int NOTE = 7;
    private static final Object LOCK = new Object();
    private static volatile boolean live = false; // 进程被系统杀掉后自然变回 false，据此找回没处理完的
    private static RingService self;
    private static PowerManager.WakeLock wake; // 从到点那一刻就拿着，免得处理器在服务启动前又睡下去

    private final Handler ui = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private Vibrator vibrator;
    private AudioFocusRequest focus;
    private int lastStart;
    private boolean muted;
    private AlarmBanner banner;
    private BroadcastReceiver screen;

    /* ---------- 正在响的几条，存在手机上，进程没了也找得回来 ---------- */

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fortis_ring", Context.MODE_PRIVATE); }
    static List<JSONObject> items(Context c) {
        synchronized (LOCK) { List<JSONObject> out = new ArrayList<>(); try { JSONArray a = new JSONArray(prefs(c).getString("items", "[]")); for (int i = 0; i < a.length(); i++) out.add(a.getJSONObject(i)); } catch (JSONException ignored) { } return out; }
    }
    private static void store(Context c, List<JSONObject> l) { synchronized (LOCK) { prefs(c).edit().putString("items", new JSONArray(l).toString()).commit(); } }
    private static List<JSONObject> take(Context c) { synchronized (LOCK) { List<JSONObject> l = items(c); store(c, new ArrayList<>()); return l; } }

    /** 开始响。系统不让启动时返回 false，由调用的地方改用通知。 */
    static boolean start(Context c, JSONObject o) {
        synchronized (LOCK) {
            live = true; List<JSONObject> l = items(c); drop(l, o.optInt("id")); l.add(o); store(c, l); awake(c);
            try { ContextCompat.startForegroundService(c, new Intent(c, RingService.class)); Reminders.hushAt(c, true); return true; }
            catch (RuntimeException e) { l = items(c); drop(l, o.optInt("id")); store(c, l); live = !l.isEmpty() && self != null; return false; }
        }
    }
    private static void awake(Context c) {
        if (wake == null) { wake = ((PowerManager) c.getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "fortis:ring"); wake.setReferenceCounted(false); }
        wake.acquire(Reminders.HUSH_AFTER + 20000);
    }
    private static void sleep() { synchronized (LOCK) { if (wake != null && wake.isHeld() && !live) wake.release(); } }
    private static void drop(List<JSONObject> l, int id) { for (Iterator<JSONObject> i = l.iterator(); i.hasNext(); ) if (i.next().optInt("id") == id) i.remove(); }

    static void stop(Context c) { synchronized (LOCK) { take(c); end(c); } }
    static void snooze(Context c) { List<JSONObject> l; synchronized (LOCK) { l = take(c); end(c); } for (JSONObject o : l) Reminders.again(c, o); }
    /** 三分钟没处理：停止响铃，留一条静默通知。 */
    static void hush(Context c) { List<JSONObject> l; synchronized (LOCK) { l = take(c); end(c); } for (JSONObject o : l) Reminders.leave(c, o); }
    /** 单独撤掉一条（例如学习已经手动结束）。 */
    static void cancel(Context c, int id) {
        synchronized (LOCK) { List<JSONObject> l = items(c); int n = l.size(); drop(l, id); if (l.size() == n) return; store(c, l); if (l.isEmpty()) end(c); else if (self != null) self.ui.post(self::refresh); }
    }
    /** 上次响铃时进程被系统关掉的，补成静默通知。 */
    static void recover(Context c) { if (!live) { if (!items(c).isEmpty()) hush(c); Tones.lower(c); } }
    static void mute() { RingService s = self; if (s != null) s.ui.post(() -> { s.muted = true; s.silence(); }); }
    static boolean hidden(Context c) { RingService s = self; return ringing(c) && (s == null || s.banner == null) && !AlarmActivity.showing(); }
    static boolean sounding() { RingService s = self; return s != null && s.player != null; }
    static boolean ringing(Context c) { return live && !items(c).isEmpty(); }
    /** 全屏页被切到后面、手机解锁后：还在响，就把操作放到看得见的地方。 */
    static void recheck() { RingService s = self; if (s != null) s.ui.postDelayed(() -> { if (self == s && !AlarmActivity.showing() && s.banner == null && !items(s).isEmpty() && !s.locked()) s.display(); }, 500); }

    private static void end(Context c) {
        live = false; Reminders.hushAt(c, false); AlarmActivity.close(); RingService s = self;
        if (s != null) s.ui.post(() -> { if (items(s).isEmpty()) s.finish(); }); else ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancel(NOTE);
    }

    static String titles(List<JSONObject> l) { StringBuilder b = new StringBuilder(); for (int i = l.size() - 1; i >= 0; i--) { if (b.length() > 0) b.append("、"); b.append(l.get(i).optString("title")); } return b.toString(); }

    /* ---------- 服务 ---------- */

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onCreate() { super.onCreate(); self = this; }

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        lastStart = startId; List<JSONObject> l = items(this);
        if (!foreground(Reminders.ringing(this, l, locked() || !Settings.canDrawOverlays(this)))) { // 系统不允许前台服务：退回系统通知
            for (JSONObject o : take(this)) Reminders.postStrong(this, o); live = false; finish(); return START_NOT_STICKY;
        }
        if (l.isEmpty()) { live = false; finish(); return START_NOT_STICKY; }
        muted = false; ui.removeCallbacksAndMessages(null); ui.postDelayed(() -> { if (!items(this).isEmpty()) hush(this); }, Reminders.HUSH_AFTER + 10000); // 系统闹钟没触发时的第二道保险
        ring(); display(); watchScreen();
        return START_NOT_STICKY;
    }

    private boolean foreground(Notification n) {
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                try { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED); } // 有闹钟权限的应用可以用这一类
                catch (RuntimeException e) { startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK); }
            } else startForeground(NOTE, n);
            return true;
        } catch (RuntimeException e) { return false; }
    }

    private boolean locked() { return ((KeyguardManager) getSystemService(KEYGUARD_SERVICE)).isKeyguardLocked() || !((PowerManager) getSystemService(POWER_SERVICE)).isInteractive(); }

    /** 锁屏用全屏页，正在用手机用横幅。没有悬浮窗权限时交给系统通知。 */
    private void display() {
        List<JSONObject> l = items(this); if (l.isEmpty()) return; boolean overlay = Settings.canDrawOverlays(this), lock = locked(); String mode;
        foreground(Reminders.ringing(this, l, lock || !overlay)); // 锁屏时始终带上系统的全屏通知：有些系统会悄悄拦下应用自己打开的页面
        if (lock) {
            hideBanner(); mode = overlay ? "全屏" : "通知全屏";
            if (overlay) try { startActivity(AlarmActivity.intent(this)); } catch (RuntimeException e) { mode = "通知全屏"; }
        } else if (overlay && !AlarmActivity.showing()) {
            mode = "横幅"; try { if (banner == null) banner = new AlarmBanner(this); banner.show(l); } catch (RuntimeException e) { hideBanner(); mode = "通知横幅"; foreground(Reminders.ringing(this, l, true)); }
        } else mode = overlay ? "全屏" : "通知横幅";
        AlarmActivity.refresh(); note(l.get(l.size() - 1).optString("title"), mode);
    }
    private void refresh() { List<JSONObject> l = items(this); if (l.isEmpty()) { finish(); return; } AlarmActivity.refresh(); if (banner != null) banner.show(l); foreground(Reminders.ringing(this, l, locked() || !Settings.canDrawOverlays(this))); }
    private void hideBanner() { if (banner != null) { banner.hide(); banner = null; } }

    /** 横幅显示时锁了屏，换成全屏页，否则锁屏上看不到。 */
    private void watchScreen() {
        if (screen != null) return;
        screen = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) {
            if (Intent.ACTION_USER_PRESENT.equals(i.getAction())) { recheck(); return; }
            if (banner != null) { hideBanner(); ui.postDelayed(() -> { if (self != null && !items(RingService.this).isEmpty()) display(); }, 600); }
        } };
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_OFF); f.addAction(Intent.ACTION_USER_PRESENT); ContextCompat.registerReceiver(this, screen, f, ContextCompat.RECEIVER_EXPORTED);
    }

    private void ring() {
        AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE); int m = am.getMode(); boolean call = m == AudioManager.MODE_IN_CALL || m == AudioManager.MODE_IN_COMMUNICATION || m == AudioManager.MODE_RINGTONE;
        AudioAttributes attr = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        if (vibrator == null) { vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE); if (vibrator != null && vibrator.hasVibrator()) vibrator.vibrate(VibrationEffect.createWaveform(new long[] { 0, 600, 400, 600, 1200 }, 0), attr); }
        if (player != null) return;
        if (call) { ui.postDelayed(() -> { if (self == this && !muted && !items(this).isEmpty()) ring(); }, 3000); return; } // 正在通话：先只震动，挂断后再响
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attr).build(); am.requestAudioFocus(focus);
        for (Uri u : new Uri[] { Tones.uri(this, Tones.get(this, true)), Tones.fallback(this, true) }) {
            if (u == null) continue;
            try { player = Tones.open(this, u, true, true); player.start(); Tones.raise(this); return; } catch (java.io.IOException | RuntimeException e) { player = null; }
        }
    }
    private void silence() {
        if (player != null) { try { player.stop(); } catch (IllegalStateException ignored) { } player.release(); player = null; Tones.lower(this); }
        if (vibrator != null) { vibrator.cancel(); vibrator = null; }
        if (focus != null) { ((AudioManager) getSystemService(AUDIO_SERVICE)).abandonAudioFocusRequest(focus); focus = null; }
    }
    private void finish() {
        ui.removeCallbacksAndMessages(null); silence(); hideBanner(); if (screen != null) { unregisterReceiver(screen); screen = null; }
        sleep(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(lastStart); // 恰好又来一条时，编号对不上，服务会留着继续响
    }
    @Override public void onDestroy() { silence(); hideBanner(); if (screen != null) { unregisterReceiver(screen); screen = null; } if (self == this) self = null; sleep(); super.onDestroy(); }

    /* ---------- 响铃记录：真机上出问题时看得到当时的情况 ---------- */

    private void note(String title, String mode) {
        try {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE); JSONArray a = new JSONArray(prefs(this).getString("log", "[]")), out = new JSONArray();
            out.put(new JSONObject().put("t", System.currentTimeMillis()).put("title", title).put("mode", mode).put("shown", mode.equals("横幅")).put("sound", player != null).put("vol", am.getStreamVolume(AudioManager.STREAM_ALARM) + "/" + am.getStreamMaxVolume(AudioManager.STREAM_ALARM))
                .put("dnd", ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL));
            for (int i = 0; i < Math.min(9, a.length()); i++) out.put(a.get(i)); prefs(this).edit().putString("log", out.toString()).commit();
        } catch (JSONException ignored) { }
    }
    /** 全屏页真的显示出来时补记。 */
    static void shown(Context c) {
        RingService r = self; if (r != null) r.ui.postDelayed(() -> { List<JSONObject> l = items(r); if (self == r && AlarmActivity.showing() && !l.isEmpty()) { r.hideBanner(); r.foreground(Reminders.ringing(r, l, false)); } }, 400); // 页面已经在眼前，系统横幅不再盖在上面
        try { JSONArray a = log(c); if (a.length() > 0) { a.getJSONObject(0).put("shown", true); prefs(c).edit().putString("log", a.toString()).commit(); } } catch (JSONException ignored) { }
    }
    static JSONArray log(Context c) { try { return new JSONArray(prefs(c).getString("log", "[]")); } catch (JSONException e) { return new JSONArray(); } }
}
