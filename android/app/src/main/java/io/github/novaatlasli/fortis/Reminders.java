package io.github.novaatlasli.fortis;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 提醒的排定、发出和记录。内容层给的是一份清单；日程类用当地时间（local），换时区后按新时区重算，计时类用绝对时刻（at）。
 * 系统对闹钟数量有上限，这里只登记最近的一批，每响一次、开机、换时区时再补上后面的。
 */
final class Reminders {
    static final int QUIET = 0, NORMAL = 1, STRONG = 2;
    static final String FIRE = "io.github.novaatlasli.fortis.FIRE", HUSH = "io.github.novaatlasli.fortis.HUSH", STOP = "io.github.novaatlasli.fortis.STOP", SNOOZE = "io.github.novaatlasli.fortis.SNOOZE";
    private static final int WINDOW = 60, LOG_MAX = 200;
    private static final long LATE_OK = 60 * 60000L, HUSH_AFTER = 3 * 60000L, SNOOZE_MS = 10 * 60000L;
    private static final Object LOCK = new Object();

    private Reminders() { }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("fortis_reminders", Context.MODE_PRIVATE); }
    private static JSONArray read(Context c, String key) { try { return new JSONArray(prefs(c).getString(key, "[]")); } catch (JSONException e) { return new JSONArray(); } }

    static long when(JSONObject o) {
        String local = o.optString("local", "");
        if (local.isEmpty()) return o.optLong("at");
        try { Date d = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).parse(local); return d == null ? 0 : d.getTime(); } catch (java.text.ParseException e) { return 0; }
    }

    /** 整份替换日程类（编号 2000 起），计时类不动。 */
    static void setAll(Context c, JSONArray list) throws JSONException {
        synchronized (LOCK) {
            arm(c, true); // 被系统强行停止期间错过的，先补发或记为未送达，再换新清单
            JSONArray out = new JSONArray(), old = read(c, "items");
            for (int i = 0; i < old.length(); i++) if (old.getJSONObject(i).optInt("id") < 2000) out.put(old.getJSONObject(i));
            for (int i = 0; i < list.length(); i++) out.put(list.getJSONObject(i));
            save(c, out);
        }
    }
    static void put(Context c, JSONObject o) throws JSONException {
        synchronized (LOCK) { JSONArray out = without(read(c, "items"), o.getInt("id")); out.put(o); save(c, out); }
    }
    static void remove(Context c, int id) {
        synchronized (LOCK) { save(c, without(read(c, "items"), id)); }
        stop(c, id, null, null);
    }
    private static JSONArray without(JSONArray a, int id) { JSONArray out = new JSONArray(); for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && o.optInt("id") != id) out.put(o); } return out; }
    private static void save(Context c, JSONArray items) { prefs(c).edit().putString("items", items.toString()).commit(); arm(c, false); }

    /** 登记最近的一批。late 为真时（开机、换时区后），刚错过不到一小时的补发，更早的只记为未送达。 */
    static void arm(Context c, boolean late) {
        synchronized (LOCK) {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            for (String s : prefs(c).getString("armed", "").split(",")) if (!s.isEmpty()) am.cancel(fire(c, Integer.parseInt(s)));
            long now = System.currentTimeMillis();
            List<JSONObject> next = new ArrayList<>(), missed = new ArrayList<>();
            JSONArray a = read(c, "items"), keep = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i); if (o == null) continue;
                if (when(o) > now) { next.add(o); keep.put(o); } else if (late) missed.add(o); else if (when(o) > now - 60000) { next.add(o); keep.put(o); } else missed.add(o);
            }
            next.sort((x, y) -> Long.compare(when(x), when(y)));
            StringBuilder armed = new StringBuilder();
            for (int i = 0; i < Math.min(WINDOW, next.size()); i++) {
                JSONObject o = next.get(i); int id = o.optInt("id"); long t = Math.max(when(o), now + 500); PendingIntent pi = fire(c, id);
                boolean exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
                if (exact && o.optInt("level", NORMAL) == STRONG) am.setAlarmClock(new AlarmManager.AlarmClockInfo(t, open(c)), pi); // 系统按闹钟对待，省电时也不推迟
                else if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
                if (armed.length() > 0) armed.append(','); armed.append(id);
            }
            prefs(c).edit().putString("armed", armed.toString()).putString("items", keep.toString()).commit();
            for (JSONObject o : missed) { if (now - when(o) <= LATE_OK) show(c, o, true); else log(c, o, 0); }
        }
    }

    /** 到点：发通知、记下实际时间、补登后面的。 */
    static void onFire(Context c, int id) {
        JSONObject hit = null;
        synchronized (LOCK) {
            JSONArray a = read(c, "items");
            for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && o.optInt("id") == id) hit = o; }
            if (hit == null) return;
            if (when(hit) > System.currentTimeMillis() + 30000) { arm(c, false); return; } // 时间被改到了以后
            prefs(c).edit().putString("items", without(a, id).toString()).commit();
        }
        show(c, hit, false);
        arm(c, false);
    }

    private static void show(Context c, JSONObject o, boolean late) {
        log(c, o, System.currentTimeMillis());
        post(c, o.optInt("id"), o.optString("title"), (late ? "（延迟送达）" : "") + o.optString("body"), o.optInt("level", NORMAL), when(o), true);
    }

    static void post(Context c, int id, String title, String body, int level, long at, boolean alert) {
        channels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, alert ? channel(level) : channel(QUIET))
            .setSmallIcon(R.drawable.ic_stat_fortis).setColor(0xff1f3b52).setContentTitle(title).setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body)).setContentIntent(open(c)).setAutoCancel(true).setWhen(at).setShowWhen(true)
            .setPriority(level == QUIET || !alert ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH);
        if (level == STRONG && alert && title.contains("G")) b.setGroup("strong-" + id).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_ALL);
        if (title.contains("N")) b.setGroup("one-" + id);
        if (level == STRONG && alert && title.contains("S")) b.setGroup("strong-" + id).setGroupSummary(true);
        if (level == STRONG && alert) {
            Intent full = new Intent(c, AlarmActivity.class).putExtra("id", id).putExtra("title", title).putExtra("body", body).putExtra("at", at).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
            b.setCategory(NotificationCompat.CATEGORY_ALARM).setAutoCancel(false).setOngoing(true)
                .setFullScreenIntent(PendingIntent.getActivity(c, id, full, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT), true)
                .addAction(0, "停止", action(c, STOP, id, title, body)).addAction(0, "10 分钟后", action(c, SNOOZE, id, title, body));
        } else b.setCategory(NotificationCompat.CATEGORY_REMINDER);
        Notification n = b.build();
        if (level == STRONG && alert) {
            n.flags |= Notification.FLAG_INSISTENT; // 一直响到处理为止；三分钟后转为静默留在通知栏
            alarmAt(c, System.currentTimeMillis() + HUSH_AFTER, action(c, HUSH, id, title, body));
        }
        try { manager(c).notify(id, n); } catch (SecurityException ignored) { }
    }

    static void stop(Context c, int id, String title, String body) {
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(action(c, HUSH, id, title, body));
        manager(c).cancel(id);
        AlarmActivity.close(id);
    }
    static void snooze(Context c, int id, String title, String body) {
        stop(c, id, title, body);
        try { put(c, new JSONObject().put("id", 1000 + id % 900).put("at", System.currentTimeMillis() + SNOOZE_MS).put("title", title).put("body", body).put("level", STRONG).put("type", "snooze")); } catch (JSONException ignored) { }
    }

    private static void log(Context c, JSONObject o, long real) {
        try {
            JSONArray a = read(c, "log"), out = new JSONArray();
            out.put(new JSONObject().put("title", o.optString("title")).put("key", o.optString("key")).put("type", o.optString("type")).put("level", o.optInt("level", NORMAL)).put("at", when(o)).put("real", real));
            for (int i = 0; i < Math.min(LOG_MAX - 1, a.length()); i++) out.put(a.get(i));
            prefs(c).edit().putString("log", out.toString()).commit();
        } catch (JSONException ignored) { }
    }
    static JSONArray log(Context c) { return read(c, "log"); }
    static int armed(Context c) { String s = prefs(c).getString("armed", ""); return s.isEmpty() ? 0 : s.split(",").length; }

    private static void alarmAt(Context c, long t, PendingIntent pi) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi); else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
    }
    private static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
    private static PendingIntent fire(Context c, int id) { return PendingIntent.getBroadcast(c, id, new Intent(c, ReminderReceiver.class).setAction(FIRE).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static PendingIntent action(Context c, String a, int id, String title, String body) { return PendingIntent.getBroadcast(c, id, new Intent(c, ReminderReceiver.class).setAction(a).putExtra("id", id).putExtra("title", title).putExtra("body", body), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static PendingIntent open(Context c) { return PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }

    private static String channel(int level) { return level == STRONG ? "strong" : level == QUIET ? "quiet" : "normal"; }
    private static void channels(Context c) {
        NotificationManager m = manager(c);
        if (m.getNotificationChannel("strong") != null) return;
        NotificationChannel q = new NotificationChannel("quiet", "静默提醒", NotificationManager.IMPORTANCE_LOW);
        NotificationChannel n = new NotificationChannel("normal", "普通提醒", NotificationManager.IMPORTANCE_HIGH);
        n.enableVibration(true); n.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        NotificationChannel s = new NotificationChannel("strong", "强提醒", NotificationManager.IMPORTANCE_HIGH);
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        s.setSound(tone, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        s.enableVibration(true); s.setVibrationPattern(new long[] { 0, 600, 400, 600, 1200 }); s.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        m.createNotificationChannel(q); m.createNotificationChannel(n); m.createNotificationChannel(s);
    }
}
