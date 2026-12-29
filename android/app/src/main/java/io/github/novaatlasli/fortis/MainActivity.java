package io.github.novaatlasli.fortis;

import android.content.SharedPreferences;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 内容更新的回滚保护：新内容启动后没能确认正常，就退回安装包自带的内容
        SharedPreferences p = getSharedPreferences(FortisNativePlugin.PREFS, MODE_PRIVATE);
        if (p.getBoolean("attempting", false)) {
            getSharedPreferences("CapWebViewSettings", MODE_PRIVATE).edit().remove("serverBasePath").apply();
            p.edit().putBoolean("attempting", false).putBoolean("rolledBack", true).apply();
        }
        if (p.getBoolean("trial", false)) {
            p.edit().putBoolean("trial", false).putBoolean("attempting", true).apply();
        }
        registerPlugin(FortisNativePlugin.class);
        registerPlugin(SpeechPlugin.class);
        registerPlugin(FortisDbPlugin.class);
        registerPlugin(RemindersPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getBridge().getWebView().setVerticalScrollBarEnabled(false); getBridge().getWebView().setHorizontalScrollBarEnabled(false); // 系统画的灰白滚动条
    }
}
