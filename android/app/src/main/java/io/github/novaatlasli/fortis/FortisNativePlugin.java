package io.github.novaatlasli.fortis;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.AlarmClock;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.WebView;
import androidx.core.app.NotificationManagerCompat;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "FortisNative")
public class FortisNativePlugin extends Plugin {

    public static final String PREFS = "fortis";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE);
    }

    /** 在系统闹钟里建一个闹钟（不弹出闹钟界面）。 */
    @PluginMethod
    public void setAlarm(PluginCall call) {
        Integer hour = call.getInt("hour");
        Integer minute = call.getInt("minute");
        if (hour == null || minute == null) { call.reject("缺少时间"); return; }
        Intent i = new Intent(AlarmClock.ACTION_SET_ALARM);
        i.putExtra(AlarmClock.EXTRA_HOUR, hour);
        i.putExtra(AlarmClock.EXTRA_MINUTES, minute);
        i.putExtra(AlarmClock.EXTRA_MESSAGE, call.getString("label", "Fortis 起床"));
        i.putExtra(AlarmClock.EXTRA_SKIP_UI, call.getBoolean("skipUi", true));
        if (call.getBoolean("daily", true)) {
            ArrayList<Integer> days = new ArrayList<>();
            for (int d = 1; d <= 7; d++) days.add(d);
            i.putExtra(AlarmClock.EXTRA_DAYS, days);
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("这台手机的闹钟应用不支持自动设置：" + e.getMessage());
        }
    }

    /** 训练、计时时保持屏幕常亮。 */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = call.getBoolean("on", true);
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    /** 更新桌面小组件显示的内容。 */
    @PluginMethod
    public void updateWidget(PluginCall call) {
        prefs().edit()
            .putString("w_title", call.getString("title", "Fortis"))
            .putString("w_sub", call.getString("sub", ""))
            .putString("w_next", call.getString("next", ""))
            .putString("w_day", call.getString("day", ""))
            .apply();
        Intent i = new Intent(getContext(), TodayWidget.class);
        i.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        int[] ids = AppWidgetManager.getInstance(getContext()).getAppWidgetIds(new ComponentName(getContext(), TodayWidget.class));
        i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        getContext().sendBroadcast(i);
        call.resolve();
    }

    /** 下次启动改用下载好的内容（目录里要有 index.html）。 */
    @PluginMethod
    public void applyBundle(PluginCall call) {
        String path = call.getString("path");
        if (path == null) { call.reject("缺少路径"); return; }
        if (path.startsWith("file://")) path = path.substring(7);
        File html = new File(path, "index.html");
        String root = getContext().getFilesDir().getPath() + "/updates/", version = call.getString("version", "");
        if (!version.matches("\\d+\\.\\d+\\.\\d+")) { call.reject("版本号不对"); return; }
        try {
            if (!html.getCanonicalPath().startsWith(new File(root).getCanonicalPath() + "/")) { call.reject("更新位置不对"); return; }
            if (!UpdateCheck.ok(html, version, call.getString("minShell", ""), call.getString("sig", ""))) { html.delete(); call.reject("更新签名不对，已丢弃"); return; }
            File dir = new File(getContext().getFilesDir(), "bundles/" + version); dir.mkdirs();
            if (!html.renameTo(new File(dir, "index.html"))) { call.reject("更新文件放不进去"); return; }
            path = dir.getPath();
        } catch (Exception e) { call.reject("更新核对失败：" + e.getMessage()); return; }
        getContext().getSharedPreferences("CapWebViewSettings", android.content.Context.MODE_PRIVATE)
            .edit().putString("serverBasePath", path).apply();
        prefs().edit().putBoolean("trial", true).putString("bundleVersion", call.getString("version", "")).apply();
        call.resolve();
    }

    /** 新内容启动正常后调用，确认这次更新。 */
    @PluginMethod
    public void bootOk(PluginCall call) {
        SharedPreferences p = prefs();
        JSObject ret = new JSObject();
        ret.put("rolledBack", p.getBoolean("rolledBack", false));
        p.edit().putBoolean("attempting", false).putBoolean("rolledBack", false).apply();
        call.resolve(ret);
    }

    /** 退回安装包自带的内容。 */
    @PluginMethod
    public void resetBundle(PluginCall call) {
        getContext().getSharedPreferences("CapWebViewSettings", android.content.Context.MODE_PRIVATE)
            .edit().remove("serverBasePath").apply();
        prefs().edit().putBoolean("trial", false).putBoolean("attempting", false).remove("bundleVersion").apply();
        call.resolve();
    }

    /* ---------- 机密：令牌、同步钥匙。用系统密钥库里的钥匙加密后存放，不进数据库、备份和导出文件 ---------- */

    private static final String KEY_ALIAS = "fortis.secret";

    private SharedPreferences secrets() { return getContext().getSharedPreferences("fortis_secret", Context.MODE_PRIVATE); }

    private static SecretKey secretKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(KEY_ALIAS, null);
        if (k != null) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }

    /** value 为空时删除。 */
    @PluginMethod
    public void secretSet(PluginCall call) {
        String key = call.getString("key"), value = call.getString("value", "");
        if (key == null) { call.reject("缺少名称"); return; }
        try {
            if (value.isEmpty()) { secrets().edit().remove(key).commit(); call.resolve(); return; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, secretKey());
            byte[] ct = c.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String packed = Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + "." + Base64.encodeToString(ct, Base64.NO_WRAP);
            if (!secrets().edit().putString(key, packed).commit()) { call.reject("机密没存上"); return; }
            call.resolve();
        } catch (Exception e) { call.reject("机密没存上：" + e.getMessage()); }
    }

    @PluginMethod
    public void secretGet(PluginCall call) {
        JSObject r = new JSObject();
        String packed = secrets().getString(call.getString("key", ""), null);
        r.put("value", "");
        if (packed != null) {
            try {
                String[] p = packed.split("\\.");
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
                r.put("value", new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
            } catch (Exception e) { r.put("lost", true); } // 换机或系统清了密钥库，需要重新填写
        }
        call.resolve(r);
    }

    /** 状态栏和手势条的底色跟着页面走，不留白条。 */
    private static String[] bars; // 顶、底两色和深浅；切换深色模式等会被框架改回白底，要重新上色

    static void paintBars(android.app.Activity a) {
        if (bars == null || a == null) return;
        try {
            int top = android.graphics.Color.parseColor(bars[0]), bottom = android.graphics.Color.parseColor(bars[1]); boolean light = "1".equals(bars[2]);
            android.view.View v = a.getWindow().getDecorView(); // 状态栏和导航栏处的留白由最外层窗口画
            v.setBackground(new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, new int[] { top, top, bottom, bottom }));
            androidx.core.view.WindowInsetsControllerCompat w = androidx.core.view.WindowCompat.getInsetsController(a.getWindow(), v);
            w.setAppearanceLightStatusBars(light); w.setAppearanceLightNavigationBars(light);
        } catch (RuntimeException ignored) { }
    }
    @PluginMethod
    public void setBars(PluginCall call) {
        bars = new String[] { call.getString("top", "#ffffff"), call.getString("bottom", "#ffffff"), Boolean.TRUE.equals(call.getBoolean("dark", false)) ? "0" : "1" };
        getActivity().runOnUiThread(() -> paintBars(getActivity()));
        call.resolve();
    }
    @Override
    protected void handleOnConfigurationChanged(android.content.res.Configuration c) { super.handleOnConfigurationChanged(c); getActivity().getWindow().getDecorView().post(() -> paintBars(getActivity())); }

    /* ---------- 诊断 ---------- */

    @PluginMethod
    public void diag(PluginCall call) {
        Context c = getContext();
        JSObject r = new JSObject();
        r.put("phone", Build.MANUFACTURER + " " + Build.MODEL);
        r.put("android", Build.VERSION.RELEASE);
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("abi", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "");
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            r.put("shell", pi.versionName);
            r.put("build", pi.versionCode);
        } catch (Exception ignored) { }
        PackageInfo wv = WebView.getCurrentWebViewPackage();
        r.put("webview", wv == null ? "" : wv.versionName);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        ((ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(mi);
        r.put("ramGb", Math.round(mi.totalMem / 1e8) / 10.0);
        r.put("freeGb", Math.round(c.getFilesDir().getUsableSpace() / 1e8) / 10.0);
        r.put("notify", NotificationManagerCompat.from(c).areNotificationsEnabled());
        r.put("exact", Build.VERSION.SDK_INT < Build.VERSION_CODES.S || ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms());
        r.put("mic", c.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        r.put("fullScreen", RemindersPlugin.fullScreen(c));
        r.put("maker", Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT)); r.put("brand", Build.BRAND.toLowerCase(java.util.Locale.ROOT)); r.put("rom", rom());
        r.put("overlay", Settings.canDrawOverlays(c));
        android.media.AudioManager am = (android.media.AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        r.put("alarmVol", am.getStreamVolume(android.media.AudioManager.STREAM_ALARM)); r.put("alarmMax", am.getStreamMaxVolume(android.media.AudioManager.STREAM_ALARM));
        r.put("dnd", ((android.app.NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).getCurrentInterruptionFilter());
        r.put("rings", RingService.log(c));
        try { r.put("channels", Reminders.channelState(c)); } catch (org.json.JSONException ignored) { }
        r.put("anim", Settings.Global.getFloat(c.getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f);
        r.put("battery", ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(c.getPackageName()));
        call.resolve(r);
    }

    /** 厂商系统的名字和版本，例如鸿蒙 4.2。安卓版本相同，各家系统的限制却不同。 */
    private static String rom() {
        for (String[] k : new String[][] { { "hw_sc.build.platform.version", "鸿蒙 " }, { "ro.build.version.magic", "MagicOS " }, { "ro.mi.os.version.name", "HyperOS " }, { "ro.miui.ui.version.name", "MIUI " }, { "ro.build.version.oplusrom", "ColorOS " }, { "ro.vivo.os.version", "OriginOS/Funtouch " }, { "ro.build.version.oneui", "One UI " } }) {
            try { String v = (String) Class.forName("android.os.SystemProperties").getMethod("get", String.class).invoke(null, k[0]); if (v != null && !v.isEmpty()) return k[1] + v; } catch (ReflectiveOperationException | RuntimeException ignored) { }
        }
        return "";
    }

    /** 写进系统剪贴板。网页自己的复制要求紧跟着点按，先查数据再复制时会被拒绝。 */
    @PluginMethod
    public void copy(PluginCall call) {
        ((android.content.ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(android.content.ClipData.newPlainText("Fortis", call.getString("text", ""))); call.resolve();
    }

    /** 各家的自启动、后台管理页。没有公开接口，逐个试，都打不开就去应用信息。 */
    private static final String[][] AUTOSTART = {
        { "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity" }, { "com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity" }, { "com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity" },
        { "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity" }, { "com.oplus.safecenter", "com.oplus.safecenter.startupapp.view.StartupAppListActivity" }, { "com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity" },
        { "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity" }, { "com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager" },
    };

    /** 打开系统设置页：notify 通知，battery 直接询问是否不限电池，auto 自启动管理，overlay 悬浮窗，其余打开应用信息。 */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String page = call.getString("page", "app");
        Intent app = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        Intent i = app;
        if ("notify".equals(page)) i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        else if ("battery".equals(page)) i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getContext().getPackageName()));
        else if ("overlay".equals(page)) i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
        else if ("auto".equals(page)) for (String[] t : AUTOSTART) {
            try { getActivity().startActivity(new Intent().setClassName(t[0], t[1])); call.resolve(); return; } catch (RuntimeException ignored) { }
        }
        try { getActivity().startActivity(i); call.resolve(); }
        catch (Exception e) {
            try { getActivity().startActivity(app); call.resolve(); } catch (Exception e2) { call.reject("系统设置打不开"); }
        }
    }
}
