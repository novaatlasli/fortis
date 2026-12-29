package io.github.novaatlasli.fortis;

import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.List;
import org.json.JSONObject;

/** 正在用手机时，强提醒显示在屏幕上方的横幅。用悬浮窗画，不受各家系统横幅通知开关的影响。 */
final class AlarmBanner {
    private static final int NAVY = 0xff1f3b52;
    private final Context c;
    private final WindowManager wm;
    private LinearLayout view;

    AlarmBanner(Context c) { this.c = c; wm = (WindowManager) c.getSystemService(Context.WINDOW_SERVICE); }
    private int dp(float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }
    private TextView text(String s, int sp, int color, boolean bold, int lines) {
        TextView t = new TextView(c); t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setMaxLines(lines); t.setEllipsize(android.text.TextUtils.TruncateAt.END); if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD); return t;
    }
    private TextView button(String s, int bg, int fg, View.OnClickListener on) {
        TextView b = text(s, 16, fg, true, 1); b.setGravity(Gravity.CENTER); GradientDrawable d = new GradientDrawable(); d.setColor(bg); d.setCornerRadius(dp(23)); b.setBackground(d); b.setOnClickListener(on); b.setContentDescription(s);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(46), 1); b.setLayoutParams(p); return b;
    }

    void show(List<JSONObject> l) {
        JSONObject o = l.get(l.size() - 1); LinearLayout v = new LinearLayout(c); v.setOrientation(LinearLayout.VERTICAL); v.setPadding(dp(18), dp(16), dp(18), dp(16)); v.setElevation(dp(12));
        GradientDrawable bg = new GradientDrawable(); bg.setColor(NAVY); bg.setCornerRadius(dp(26)); bg.setStroke(dp(1), 0x33ffffff); v.setBackground(bg);
        v.addView(text("Fortis · 强提醒", 13, 0xffb9ccdb, false, 1));
        TextView t = text(RingService.titles(l), 20, Color.WHITE, true, 2); t.setPadding(0, dp(4), 0, 0); v.addView(t);
        if (!o.optString("body").isEmpty()) v.addView(text(o.optString("body"), 15, 0xffc9d7e2, false, 2));
        LinearLayout r = new LinearLayout(c); r.setPadding(0, dp(14), 0, 0);
        r.addView(button("10 分钟后", 0x29ffffff, Color.WHITE, x -> RingService.snooze(c))); View gap = new View(c); gap.setLayoutParams(new LinearLayout.LayoutParams(dp(10), 1)); r.addView(gap);
        r.addView(button("停止", Color.WHITE, NAVY, x -> RingService.stop(c))); v.addView(r);
        hide();
        int w = Math.min(c.getResources().getDisplayMetrics().widthPixels - dp(20), dp(460));
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL; p.y = dp(10); p.setTitle("Fortis 强提醒"); p.windowAnimations = android.R.style.Animation_Toast;
        wm.addView(v, p); view = v;
    }
    void hide() { if (view != null) { try { wm.removeView(view); } catch (IllegalArgumentException ignored) { } view = null; } }
}
