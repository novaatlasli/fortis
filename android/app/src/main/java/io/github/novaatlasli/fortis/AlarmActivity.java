package io.github.novaatlasli.fortis;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 强提醒：锁屏上全屏显示。铃声由通知发出，这里只负责显示和操作。 */
public class AlarmActivity extends Activity {
    private static final int NAVY = 0xff1f3b52;
    private static java.lang.ref.WeakReference<AlarmActivity> shown = new java.lang.ref.WeakReference<>(null);
    private int id;

    /** 从通知上停止、或三分钟后转静默时，把全屏页一起关掉，屏幕才能熄灭。 */
    static void close(int id) { AlarmActivity a = shown.get(); if (a != null && a.id == id) a.runOnUiThread(a::finish); }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        draw(getIntent());
    }
    @Override
    protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); draw(i); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD); return t;
    }
    private Button button(String s, int bg, int fg, int h, int sp, View.OnClickListener on) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(sp); b.setTextColor(fg); b.setStateListAnimator(null);
        GradientDrawable d = new GradientDrawable(); d.setColor(bg); d.setCornerRadius(dp(h / 2)); b.setBackground(d); b.setOnClickListener(on);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(h)); p.topMargin = dp(12); b.setLayoutParams(p); return b;
    }
    private void draw(Intent i) {
        id = i.getIntExtra("id", 0); shown = new java.lang.ref.WeakReference<>(this); String title = i.getStringExtra("title"), body = i.getStringExtra("body");
        LinearLayout v = new LinearLayout(this); v.setOrientation(LinearLayout.VERTICAL); v.setBackgroundColor(NAVY); v.setPadding(dp(28), dp(88), dp(28), dp(52));
        v.addView(text("强提醒", 15, 0xffb9ccdb, false));
        TextView t = text(title, 34, Color.WHITE, true); t.setPadding(0, dp(12), 0, 0); t.setMaxLines(4); v.addView(t);
        TextView s = text(body, 18, 0xffc9d7e2, false); s.setPadding(0, dp(12), 0, 0); s.setMaxLines(4); v.addView(s);
        TextView c = text(new SimpleDateFormat("HH:mm", Locale.US).format(new Date(i.getLongExtra("at", System.currentTimeMillis()))), 76, Color.WHITE, true); c.setGravity(Gravity.CENTER);
        v.addView(c, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        v.addView(button("停止", Color.WHITE, NAVY, 64, 20, x -> { Reminders.stop(this, id, title, body); finish(); }));
        v.addView(button("10 分钟后", 0x29ffffff, Color.WHITE, 56, 17, x -> { Reminders.snooze(this, id, title, body); finish(); }));
        setContentView(v);
    }
}
