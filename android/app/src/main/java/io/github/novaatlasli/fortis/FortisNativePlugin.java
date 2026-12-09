package io.github.novaatlasli.fortis;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.AlarmClock;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;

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
        if (!new File(path, "index.html").exists()) { call.reject("更新文件不完整"); return; }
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
}
