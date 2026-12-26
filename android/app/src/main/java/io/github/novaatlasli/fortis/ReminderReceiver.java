package io.github.novaatlasli.fortis;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 闹钟到点、通知按钮，以及开机、更新应用、换时区、改时间后的重排。 */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction() == null ? "" : i.getAction();
        int id = i.getIntExtra("id", 0);
        String title = i.getStringExtra("title"), body = i.getStringExtra("body");
        switch (a) {
            case Reminders.FIRE: Reminders.onFire(c, id); break;
            case Reminders.STOP: Reminders.stop(c, id, title, body); break;
            case Reminders.SNOOZE: Reminders.snooze(c, id, title, body); break;
            case Reminders.HUSH: AlarmActivity.close(id); Reminders.post(c, id, title, body, Reminders.STRONG, System.currentTimeMillis(), false); break;
            case Intent.ACTION_BOOT_COMPLETED: case Intent.ACTION_MY_PACKAGE_REPLACED: case Intent.ACTION_TIMEZONE_CHANGED: case Intent.ACTION_TIME_CHANGED:
            case "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED": Reminders.arm(c, true); break;
            default:
        }
    }
}
