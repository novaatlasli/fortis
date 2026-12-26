package io.github.novaatlasli.fortis;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

@CapacitorPlugin(name = "Reminders")
public class RemindersPlugin extends Plugin {
    @PluginMethod
    public void setAll(PluginCall call) {
        try { Reminders.setAll(getContext(), call.getArray("list", new JSArray())); JSObject r = new JSObject(); r.put("armed", Reminders.armed(getContext())); call.resolve(r); }
        catch (Exception e) { call.reject("提醒没有排上：" + e.getMessage()); }
    }
    @PluginMethod
    public void put(PluginCall call) {
        try { Reminders.put(getContext(), call.getData()); call.resolve(); } catch (JSONException | RuntimeException e) { call.reject("提醒没有排上：" + e.getMessage()); }
    }
    @PluginMethod
    public void cancel(PluginCall call) { Integer id = call.getInt("id"); if (id != null) Reminders.remove(getContext(), id); call.resolve(); }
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
