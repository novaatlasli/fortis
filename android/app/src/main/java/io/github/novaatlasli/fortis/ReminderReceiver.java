package io.github.novaatlasli.fortis;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 闹钟到点、通知按钮，以及开机、更新应用、换时区、改时间后的重排。 */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction() == null ? "" : i.getAction();
        switch (a) {
            case Reminders.FIRE: Reminders.onFire(c, i.getIntExtra("id", 0)); break;
            case Reminders.STOP: RingService.stop(c); break;
            case Reminders.SNOOZE: RingService.snooze(c); break;
            case Reminders.HUSH: RingService.hush(c); break;
            case Reminders.OLD_STOP: case Reminders.OLD_SNOOZE: Reminders.answer(c, i, a.equals(Reminders.OLD_SNOOZE)); break;
            case Intent.ACTION_BOOT_COMPLETED: case Intent.ACTION_MY_PACKAGE_REPLACED: case Intent.ACTION_TIMEZONE_CHANGED: case Intent.ACTION_TIME_CHANGED:
            case "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED": Reminders.arm(c, true); break;
            default:
        }
    }
}
