package io.github.novaatlasli.fortis;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.lang.ref.WeakReference;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONObject;

/** 强提醒：锁屏上全屏显示。铃声由 RingService 放，这里只负责显示和操作；内容从正在响的清单里读。 */
public class AlarmActivity extends Activity {
    private static final int NAVY = 0xff1f3b52;
    private static WeakReference<AlarmActivity> shown = new WeakReference<>(null);
    private boolean front;

    static Intent intent(Context c) { return new Intent(c, AlarmActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION); }
    /** 从通知上停止、或三分钟后转静默时，把全屏页一起关掉，屏幕才能熄灭。 */
    static void close() { AlarmActivity a = shown.get(); if (a != null) a.runOnUiThread(a::finish); }
    static void refresh() { AlarmActivity a = shown.get(); if (a != null) a.runOnUiThread(a::draw); }
    static boolean showing() { AlarmActivity a = shown.get(); return a != null && a.front && !a.isFinishing(); }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        shown = new WeakReference<>(this); draw();
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); draw(); }
    @Override protected void onResume() { super.onResume(); front = true; RingService.shown(this); }
    @Override protected void onPause() { front = false; super.onPause(); }
    @Override protected void onStop() { super.onStop(); RingService.recheck(); }

    /** 音量键：先让它安静，页面留着。 */
    @Override public boolean onKeyDown(int code, KeyEvent e) { if (code == KeyEvent.KEYCODE_VOLUME_DOWN || code == KeyEvent.KEYCODE_VOLUME_UP) { RingService.mute(); return true; } return super.onKeyDown(code, e); }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color); if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD); return t;
    }
    private Button button(String s, int bg, int fg, int h, int sp, View.OnClickListener on) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(sp); b.setTextColor(fg); b.setStateListAnimator(null);
        GradientDrawable d = new GradientDrawable(); d.setColor(bg); d.setCornerRadius(dp(h / 2)); b.setBackground(d); b.setOnClickListener(on);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(h)); p.topMargin = dp(12); b.setLayoutParams(p); return b;
    }
    private void draw() {
        List<JSONObject> l = RingService.items(this); if (l.isEmpty()) { finish(); return; } JSONObject o = l.get(l.size() - 1);
        LinearLayout v = new LinearLayout(this); v.setOrientation(LinearLayout.VERTICAL); v.setBackgroundColor(NAVY); boolean low = getResources().getConfiguration().screenHeightDp < 520; v.setPadding(dp(28), dp(low ? 36 : 88), dp(28), dp(low ? 28 : 52));
        LinearLayout in = new LinearLayout(this); in.setOrientation(LinearLayout.VERTICAL); // 文字太长时在这里滚动，按钮始终留在底部
        in.addView(text("强提醒", 15, 0xffb9ccdb, false));
        TextView t = text(o.optString("title"), 34, Color.WHITE, true); t.setPadding(0, dp(12), 0, 0); t.setMaxLines(4); in.addView(t);
        TextView s = text(o.optString("body"), 18, 0xffc9d7e2, false); s.setPadding(0, dp(12), 0, 0); s.setMaxLines(4); in.addView(s);
        if (l.size() > 1) { TextView m = text("同时提醒：" + RingService.titles(l.subList(0, l.size() - 1)), 16, 0xffc9d7e2, false); m.setPadding(0, dp(12), 0, 0); m.setMaxLines(3); in.addView(m); }
        TextView c = text(new SimpleDateFormat("HH:mm", Locale.US).format(new Date(Reminders.when(o))), 76, Color.WHITE, true); c.setGravity(Gravity.CENTER);
        in.addView(c, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        android.widget.ScrollView sc = new android.widget.ScrollView(this); sc.setFillViewport(true); sc.setVerticalScrollBarEnabled(false); sc.addView(in); v.addView(sc, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        v.addView(button("停止", Color.WHITE, NAVY, 64, 20, x -> { RingService.stop(this); finish(); }));
        v.addView(button("10 分钟后", 0x29ffffff, Color.WHITE, 56, 17, x -> { RingService.snooze(this); finish(); }));
        setContentView(v);
    }
}
