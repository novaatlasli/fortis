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
import android.net.Uri;
import android.os.Build;
import android.service.notification.StatusBarNotification;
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
    static final String FIRE = "io.github.novaatlasli.fortis.FIRE", HUSH = "io.github.novaatlasli.fortis.HUSH", STOP = "io.github.novaatlasli.fortis.STOP", SNOOZE = "io.github.novaatlasli.fortis.SNOOZE",
        OLD_STOP = "io.github.novaatlasli.fortis.OLD_STOP", OLD_SNOOZE = "io.github.novaatlasli.fortis.OLD_SNOOZE";
    private static final int WINDOW = 60, LOG_MAX = 200;
    static final long HUSH_AFTER = 3 * 60000L;
    private static final long LATE_OK = 60 * 60000L, SNOOZE_MS = 10 * 60000L;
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
        RingService.cancel(c, id); if (id >= 300 && id < 400) manager(c).cancel(slot("study"));
    }
    private static JSONArray without(JSONArray a, int id) { JSONArray out = new JSONArray(); for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && o.optInt("id") != id) out.put(o); } return out; }
    private static void save(Context c, JSONArray items) { prefs(c).edit().putString("items", items.toString()).commit(); arm(c, false); }

    /** 登记最近的一批。late 为真时（开机、换时区后），刚错过不到一小时的补发，更早的只记为未送达。 */
    static void arm(Context c, boolean late) {
        if (late) RingService.recover(c);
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
        try { if (late) o = new JSONObject(o.toString()).put("body", "（延迟送达）" + o.optString("body")); } catch (JSONException ignored) { }
        if (o.optInt("level", NORMAL) == STRONG) { if (!RingService.start(c, o)) postStrong(c, o); } else post(c, o, o.optInt("level", NORMAL));
    }

    /* ---------- 通知。每一类只占一条：日程和截止日期把没看的几条并在一起，其余新的替换旧的 ---------- */

    private static final String[] TYPES = { "event", "deadline", "morning", "train", "stretch", "bed", "study", "plan", "app" };
    private static int slot(String type) { for (int i = 0; i < TYPES.length; i++) if (TYPES[i].equals(type)) return 101 + i; return 101; }
    private static boolean merges(String type) { return type.equals("event") || type.equals("deadline"); }
    private static long keep(String type) { return merges(type) || type.equals("app") ? 0 : type.equals("study") ? 60 * 60000L : 3 * 60 * 60000L; } // 过时的自动消失

    /** 普通和静默提醒，以及强提醒没处理时留下的一条。 */
    static void post(Context c, JSONObject o, int level) {
        String type = o.optString("type", "event"), title = o.optString("title"), body = o.optString("body"); int id = slot(type); long at = when(o);
        JSONArray lines = new JSONArray();
        try {
            lines.put(new JSONObject().put("title", title).put("line", new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at)) + "  " + title));
            if (merges(type)) for (StatusBarNotification s : manager(c).getActiveNotifications()) {
                if (s.getId() != id || s.getTag() != null) continue;
                JSONArray old = new JSONArray(s.getNotification().extras.getString("fortis.lines", "[]"));
                for (int i = 0; i < old.length() && lines.length() < 6; i++) if (!old.getJSONObject(i).optString("title").equals(title)) lines.put(old.getJSONObject(i));
            }
        } catch (JSONException | RuntimeException ignored) { }
        NotificationCompat.Builder b = base(c, channel(c, level), title, body, at).setGroup("r-" + id).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_ALL)
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(level == QUIET ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH);
        android.os.Bundle x = new android.os.Bundle(); x.putString("fortis.lines", lines.toString()); b.addExtras(x);
        if (lines.length() > 1) {
            NotificationCompat.InboxStyle in = new NotificationCompat.InboxStyle().setBigContentTitle((type.equals("deadline") ? "截止日期" : "日程") + " · " + lines.length() + " 项");
            for (int i = 0; i < lines.length(); i++) in.addLine(lines.optJSONObject(i).optString("line"));
            b.setStyle(in).setNumber(lines.length());
        }
        if (keep(type) > 0) b.setTimeoutAfter(keep(type));
        send(c, id, b.build());
    }
    private static NotificationCompat.Builder base(Context c, String channel, String title, String body, long at) {
        return new NotificationCompat.Builder(c, channel).setSmallIcon(R.drawable.ic_stat_fortis).setColor(0xff1f3b52).setContentTitle(title).setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body)).setContentIntent(open(c)).setAutoCancel(true).setWhen(at).setShowWhen(true);
    }
    private static void send(Context c, int id, Notification n) { try { manager(c).notify(id, n); } catch (SecurityException ignored) { } }

    /** 响铃期间的通知。声音由 RingService 放，这里不带声音；loud 为真时允许系统弹横幅、在锁屏上全屏。 */
    static Notification ringing(Context c, List<JSONObject> l, boolean loud) {
        JSONObject o = l.isEmpty() ? new JSONObject() : l.get(l.size() - 1); String title = l.isEmpty() ? "提醒" : RingService.titles(l);
        NotificationCompat.Builder b = base(c, channelRing(c, loud), title, o.optString("body"), l.isEmpty() ? System.currentTimeMillis() : when(o)).setAutoCancel(false).setOngoing(true).setGroup("r-ring").setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(loud ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_LOW).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, "停止", action(c, STOP, 0)).addAction(0, "10 分钟后", action(c, SNOOZE, 0));
        if (loud) b.setFullScreenIntent(PendingIntent.getActivity(c, RingService.NOTE, AlarmActivity.intent(c), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT), true);
        return b.build();
    }

    /** 备用：系统不让启动响铃服务时，仍用通知自己响。 */
    static void postStrong(Context c, JSONObject o) {
        int id = 200 + o.optInt("id") % 700; String j = o.toString();
        NotificationManager m = manager(c); if (m.getNotificationChannel("strong") == null) {
            NotificationChannel s = new NotificationChannel("strong", "强提醒（备用）", NotificationManager.IMPORTANCE_HIGH);
            s.setSound(Tones.fallback(c, true), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            s.enableVibration(true); s.setVibrationPattern(new long[] { 0, 600, 400, 600, 1200 }); s.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); m.createNotificationChannel(s);
        }
        PendingIntent stop = PendingIntent.getBroadcast(c, id, to(c, OLD_STOP).putExtra("id", id).putExtra("item", j), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT), later = PendingIntent.getBroadcast(c, id, to(c, OLD_SNOOZE).putExtra("id", id).putExtra("item", j), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = base(c, "strong", o.optString("title"), o.optString("body"), when(o)).setGroup("r-" + id).setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX).setTimeoutAfter(HUSH_AFTER).addAction(0, "停止", stop).addAction(0, "10 分钟后", later).build();
        n.flags |= Notification.FLAG_INSISTENT; send(c, id, n);
    }
    static void answer(Context c, Intent i, boolean later) { manager(c).cancel(i.getIntExtra("id", 0)); if (later) try { again(c, new JSONObject(i.getStringExtra("item"))); } catch (JSONException | RuntimeException ignored) { } }

    /** 十分钟后再响。编号从 1000 起找一个没用到的，几条一起推迟也不会互相盖掉。 */
    static void again(Context c, JSONObject o) {
        try { synchronized (LOCK) {
            JSONArray a = read(c, "items"); java.util.Set<Integer> used = new java.util.HashSet<>(); for (int i = 0; i < a.length(); i++) used.add(a.getJSONObject(i).optInt("id"));
            int id = 1000 + o.optInt("id") % 900; while (used.contains(id)) id = id < 1899 ? id + 1 : 1000;
            put(c, new JSONObject().put("id", id).put("at", System.currentTimeMillis() + SNOOZE_MS).put("title", o.optString("title")).put("body", o.optString("body").replace("（延迟送达）", "")).put("level", STRONG).put("type", o.optString("type", "event")));
        } } catch (JSONException ignored) { }
    }
    static void leave(Context c, JSONObject o) { post(c, o, QUIET); }

    /** 三分钟后转静默，由系统闹钟触发，应用被关掉也有效。 */
    static void hushAt(Context c, boolean on) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE); PendingIntent pi = action(c, HUSH, 0); if (!on) { am.cancel(pi); return; } long t = System.currentTimeMillis() + HUSH_AFTER;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi); else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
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

    private static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }
    private static PendingIntent fire(Context c, int id) { return PendingIntent.getBroadcast(c, id, new Intent(c, ReminderReceiver.class).setAction(FIRE).addFlags(Intent.FLAG_RECEIVER_FOREGROUND).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static Intent to(Context c, String a) { return new Intent(c, ReminderReceiver.class).setAction(a).addFlags(Intent.FLAG_RECEIVER_FOREGROUND); }
    private static PendingIntent action(Context c, String a, int id) { return PendingIntent.getBroadcast(c, id, to(c, a), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
    private static PendingIntent open(Context c) { return PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }

    /* ---------- 通知类别。安卓不许改已有类别的铃声，所以普通提醒的类别名里带上铃声，换铃声就是换一个类别 ---------- */

    private static String channel(Context c, int level) {
        NotificationManager m = manager(c);
        if (level != NORMAL) { if (m.getNotificationChannel("quiet") == null) m.createNotificationChannel(new NotificationChannel("quiet", "静默提醒", NotificationManager.IMPORTANCE_LOW)); return "quiet"; }
        String tone = Tones.get(c, false), id = "normal-" + Integer.toHexString(tone.hashCode());
        if (m.getNotificationChannel(id) == null) {
            NotificationChannel n = new NotificationChannel(id, "普通提醒", NotificationManager.IMPORTANCE_HIGH); Uri u = Tones.uri(c, tone);
            n.setSound(u != null ? u : Tones.fallback(c, false), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            n.enableVibration(true); n.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); m.createNotificationChannel(n);
        }
        return id;
    }
    private static String channelRing(Context c, boolean loud) {
        String id = loud ? "ring" : "ring-low"; NotificationManager m = manager(c); if (m.getNotificationChannel(id) != null) return id;
        NotificationChannel n = new NotificationChannel(id, loud ? "强提醒" : "强提醒（使用手机时）", loud ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_LOW);
        n.setSound(null, null); n.enableVibration(false); n.setBypassDnd(true); n.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); m.createNotificationChannel(n); return id;
    }
    /** 换铃声或升级后，删掉不用的类别；0.4.0 以前的通知组件已经移除，它留下的数据和通知一并清掉。 */
    static void tidy(Context c) {
        NotificationManager m = manager(c); String now = channel(c, NORMAL); channel(c, QUIET); channelRing(c, true); channelRing(c, false);
        for (NotificationChannel n : m.getNotificationChannels()) { String id = n.getId(); if (id.equals("normal") || id.equals("default") || (id.startsWith("normal-") && !id.equals(now)) || (id.equals("strong") && !prefs(c).getBoolean("tidied", false))) m.deleteNotificationChannel(id); }
        if (!prefs(c).getBoolean("tidied", false)) { for (int i = 1; i <= 4; i++) m.cancel(i); c.getSharedPreferences("NOTIFICATION_STORE", Context.MODE_PRIVATE).edit().clear().commit(); prefs(c).edit().putBoolean("tidied", true).commit(); }
    }
    static JSONArray channelState(Context c) throws JSONException { JSONArray a = new JSONArray(); for (NotificationChannel n : manager(c).getNotificationChannels()) a.put(new JSONObject().put("name", String.valueOf(n.getName())).put("on", n.getImportance())); return a; }
}
