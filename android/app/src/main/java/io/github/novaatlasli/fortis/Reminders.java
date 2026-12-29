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
        OLD_STOP = "io.github.novaatlasli.fortis.OLD_STOP", OLD_SNOOZE = "io.github.novaatlasli.fortis.OLD_SNOOZE", OLD_HUSH = "io.github.novaatlasli.fortis.OLD_HUSH", SEEN = "io.github.novaatlasli.fortis.SEEN";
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
            for (JSONObject o : missed) { if (now - when(o) <= LATE_OK) show(c, o, true); else { log(c, o, 0); if (now - when(o) < 48 * 3600000L && merges(o.optString("type", "event"))) try { post(c, new JSONObject(o.toString()).put("body", "关机期间错过的提醒"), QUIET); } catch (JSONException ignored) { } } }
        }
    }

    /** 到点：发通知、记下实际时间、补登后面的。同一时刻的几条一次取出：逐条登记的话，系统会把后一条推迟约 5 秒，刚点停止又响。 */
    static void onFire(Context c, int id) {
        List<JSONObject> due = new ArrayList<>();
        synchronized (LOCK) {
            JSONArray a = read(c, "items"), keep = new JSONArray(); long now = System.currentTimeMillis(); JSONObject hit = null;
            for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && o.optInt("id") == id) hit = o; }
            if (hit == null) return;
            if (when(hit) > now + 30000) { arm(c, false); return; } // 时间被改到了以后
            for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o == null) continue; if (o == hit || (when(o) <= now + 2000 && when(o) > now - LATE_OK)) due.add(o); else keep.put(o); }
            prefs(c).edit().putString("items", keep.toString()).commit();
        }
        due.sort((x, y) -> Long.compare(when(x), when(y)));
        for (JSONObject o : due) show(c, o, false);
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

    /* 没看的条目自己存一份：连着发两条时，系统的通知列表来不及更新，靠它会漏 */
    private static JSONArray unseen(Context c, String type) { try { return new JSONArray(prefs(c).getString("unseen." + type, "[]")); } catch (JSONException e) { return new JSONArray(); } }
    static void seen(Context c, String type) { if (type != null) synchronized (LOCK) { prefs(c).edit().remove("unseen." + type).commit(); } }

    /** 普通和静默提醒，以及强提醒没处理时留下的一条。 */
    static void post(Context c, JSONObject o, int level) {
        String type = o.optString("type", "event"); JSONArray l = new JSONArray(); long now = System.currentTimeMillis();
        if (merges(type)) synchronized (LOCK) {
            l.put(o); JSONArray old = unseen(c, type);
            for (int i = 0; i < old.length() && l.length() < 40; i++) { JSONObject x = old.optJSONObject(i); if (x != null && now - when(x) < 48 * 3600000L && !(x.optString("title").equals(o.optString("title")) && line(x).equals(line(o)))) l.put(x); }
            prefs(c).edit().putString("unseen." + type, l.toString()).commit();
        } else l.put(o);
        draw(c, type, l, level, true);
    }
    /** 日程自己的日期和时间，由内容层给出；没有时用提醒的时刻。 */
    private static String line(JSONObject o) { String s = o.optString("line"); return s.isEmpty() ? new SimpleDateFormat("M/d HH:mm", Locale.US).format(new Date(when(o))) + "  " + o.optString("title") : s; }
    private static void draw(Context c, String type, JSONArray l, int level, boolean alert) {
        JSONObject o = l.optJSONObject(0); if (o == null) return; int id = slot(type), n = l.length(); String body = o.optString("body");
        NotificationCompat.Builder b = base(c, channel(c, level), o.optString("title"), n > 1 ? body + (body.isEmpty() ? "" : "　") + "另有 " + (n - 1) + " 项" : body, when(o)).setGroup("r-" + id).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_ALL)
            .setCategory(o.optBoolean("left") ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER).setPriority(level == QUIET ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH).setSilent(!alert);
        if (n > 1) {
            NotificationCompat.InboxStyle in = new NotificationCompat.InboxStyle().setBigContentTitle((type.equals("deadline") ? "截止日期" : "日程") + " · " + n + " 项");
            for (int i = 0; i < Math.min(6, n); i++) in.addLine(line(l.optJSONObject(i)));
            if (n > 6) in.setSummaryText("另有 " + (n - 6) + " 项");
            b.setStyle(in).setNumber(n);
        }
        if (merges(type)) {
            b.setDeleteIntent(PendingIntent.getBroadcast(c, id, to(c, SEEN).putExtra("type", type), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            b.setContentIntent(PendingIntent.getActivity(c, id, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("seen", type), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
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
        NotificationManager m = manager(c); if (m.getNotificationChannel("strong-2") == null) {
            NotificationChannel s = new NotificationChannel("strong-2", "强提醒（备用）", NotificationManager.IMPORTANCE_HIGH);
            s.setSound(Tones.fallback(c, true), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            s.enableVibration(true); s.setVibrationPattern(new long[] { 0, 600, 400, 600, 1200 }); s.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); m.createNotificationChannel(s);
        }
        PendingIntent stop = PendingIntent.getBroadcast(c, id, to(c, OLD_STOP).putExtra("id", id).putExtra("item", j), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT), later = PendingIntent.getBroadcast(c, id, to(c, OLD_SNOOZE).putExtra("id", id).putExtra("item", j), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = base(c, "strong-2", o.optString("title"), o.optString("body"), when(o)).setGroup("r-" + id).setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX).addAction(0, "停止", stop).addAction(0, "10 分钟后", later).build();
        n.flags |= Notification.FLAG_INSISTENT; send(c, id, n);
        PendingIntent quiet = PendingIntent.getBroadcast(c, id, to(c, OLD_HUSH).putExtra("id", id).putExtra("item", j), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); // 三分钟后转成静默通知，不能直接消失
        ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + HUSH_AFTER, quiet);
    }
    static void answer(Context c, Intent i) {
        int id = i.getIntExtra("id", 0); String a = i.getAction(); manager(c).cancel(id); if (!OLD_HUSH.equals(a)) ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(PendingIntent.getBroadcast(c, id, to(c, OLD_HUSH), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        try { JSONObject o = new JSONObject(i.getStringExtra("item")); if (OLD_SNOOZE.equals(a)) again(c, o); else if (OLD_HUSH.equals(a)) leave(c, o); } catch (JSONException | RuntimeException ignored) { }
    }

    /** 十分钟后再响。编号从 1000 起找一个没用到的，几条一起推迟也不会互相盖掉。 */
    static void again(Context c, JSONObject o) {
        try { synchronized (LOCK) {
            JSONArray a = read(c, "items"); java.util.Set<Integer> used = new java.util.HashSet<>(); for (int i = 0; i < a.length(); i++) used.add(a.getJSONObject(i).optInt("id"));
            int id = 1000 + o.optInt("id") % 900; while (used.contains(id)) id = id < 1899 ? id + 1 : 1000;
            put(c, new JSONObject().put("id", id).put("at", System.currentTimeMillis() + SNOOZE_MS).put("title", o.optString("title")).put("body", o.optString("body").replace("（延迟送达）", "")).put("level", STRONG).put("type", o.optString("type", "event")).put("line", o.optString("line")));
        } } catch (JSONException ignored) { }
    }
    static void leave(Context c, JSONObject o) { try { o = new JSONObject(o.toString()).put("left", true); } catch (JSONException ignored) { } post(c, o, QUIET); } // 仍算闹钟类，免打扰时不会被系统从通知栏里藏起来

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
        boolean gone = false; for (NotificationChannel n : m.getNotificationChannels()) { String id = n.getId(); if (id.equals("normal") || id.equals("default") || id.equals("strong") || (id.startsWith("normal-") && !id.equals(now))) { m.deleteNotificationChannel(id); gone = true; } }
        if (gone) for (String t : TYPES) if (merges(t) && unseen(c, t).length() > 0) draw(c, t, unseen(c, t), NORMAL, false); // 删类别会带走通知栏里的通知，没看的重新放回去，不再响
        if (!prefs(c).getBoolean("tidied", false)) { for (int i = 1; i <= 4; i++) m.cancel(i); c.getSharedPreferences("NOTIFICATION_STORE", Context.MODE_PRIVATE).edit().clear().commit(); prefs(c).edit().putBoolean("tidied", true).commit(); }
    }
    /** 从 0.4.0 以前覆盖安装：旧提醒已失效，新的要打开一次应用才排上。 */
    static void upgraded(Context c) { if (prefs(c).getString("items", null) == null && c.getDatabasePath("fortis.db").exists()) try { post(c, new JSONObject().put("type", "app").put("title", "Fortis 已更新").put("body", "打开一次即可恢复日程和训练提醒。").put("at", System.currentTimeMillis()), QUIET); } catch (JSONException ignored) { } }
    static JSONArray channelState(Context c) throws JSONException { JSONArray a = new JSONArray(); for (NotificationChannel n : manager(c).getNotificationChannels()) a.put(new JSONObject().put("name", String.valueOf(n.getName())).put("on", n.getImportance())); return a; }
}
