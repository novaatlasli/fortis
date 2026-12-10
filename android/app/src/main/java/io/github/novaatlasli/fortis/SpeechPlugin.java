package io.github.novaatlasli.fortis;

import android.Manifest;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig;
import com.k2fsa.sherpa.onnx.OfflineStream;
import java.io.ByteArrayOutputStream;
import java.io.File;

/** 离线语音识别：sherpa-onnx + SenseVoice 模型。模型文件由应用下载到手机里。 */
@CapacitorPlugin(name = "Speech", permissions = { @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }) })
public class SpeechPlugin extends Plugin {
    private static final int RATE = 16000;
    private OfflineRecognizer recognizer;
    private AudioRecord rec;
    private Thread reader;
    private volatile boolean recording = false;
    private final ByteArrayOutputStream pcm = new ByteArrayOutputStream();

    @PluginMethod
    public void load(PluginCall call) {
        String model = strip(call.getString("model")), tokens = strip(call.getString("tokens"));
        if (model == null || tokens == null || !new File(model).exists() || !new File(tokens).exists()) { call.reject("模型文件不存在"); return; }
        new Thread(() -> {
            try {
                if (recognizer != null) { recognizer.release(); recognizer = null; }
                OfflineSenseVoiceModelConfig sv = new OfflineSenseVoiceModelConfig();
                sv.setModel(model);
                sv.setLanguage("zh");
                sv.setUseInverseTextNormalization(true);
                OfflineModelConfig mc = new OfflineModelConfig();
                mc.setSenseVoice(sv);
                mc.setTokens(tokens);
                mc.setNumThreads(Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors() / 2)));
                OfflineRecognizerConfig rc = new OfflineRecognizerConfig();
                rc.setModelConfig(mc);
                recognizer = new OfflineRecognizer(null, rc);
                call.resolve();
            } catch (Throwable t) {
                call.reject("模型加载失败：" + t.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) { requestPermissionForAlias("mic", call, "micGranted"); return; }
        begin(call);
    }

    @PermissionCallback
    private void micGranted(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) begin(call); else call.reject("没有麦克风权限");
    }

    private void begin(PluginCall call) {
        if (recognizer == null) { call.reject("模型还没加载"); return; }
        if (recording) { call.resolve(); return; }
        int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        try {
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE));
            pcm.reset();
            rec.startRecording();
        } catch (SecurityException e) { call.reject("没有麦克风权限"); return; }
        recording = true;
        reader = new Thread(() -> {
            byte[] buf = new byte[3200];
            while (recording) {
                int n = rec.read(buf, 0, buf.length);
                if (n > 0) synchronized (pcm) { pcm.write(buf, 0, n); }
                if (pcm.size() > RATE * 2 * 60) recording = false; // 最长一分钟
            }
        });
        reader.start();
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        recording = false;
        new Thread(() -> {
            try {
                if (reader != null) reader.join(1000);
                if (rec != null) { rec.stop(); rec.release(); rec = null; }
                byte[] b; synchronized (pcm) { b = pcm.toByteArray(); }
                float[] f = new float[b.length / 2];
                for (int i = 0; i < f.length; i++) f[i] = ((short) ((b[2 * i] & 0xff) | (b[2 * i + 1] << 8))) / 32768f;
                String text = "";
                if (f.length > RATE / 4 && recognizer != null) {
                    OfflineStream s = recognizer.createStream();
                    s.acceptWaveform(f, RATE);
                    recognizer.decode(s);
                    text = recognizer.getResult(s).getText();
                    s.release();
                }
                JSObject r = new JSObject();
                r.put("text", text == null ? "" : text.trim());
                r.put("seconds", f.length / (double) RATE);
                call.resolve(r);
            } catch (Throwable t) {
                call.reject("识别失败：" + t.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("loaded", recognizer != null);
        r.put("recording", recording);
        call.resolve(r);
    }

    private static String strip(String p) { return p == null ? null : (p.startsWith("file://") ? p.substring(7) : p); }
}
