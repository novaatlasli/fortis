package io.github.novaatlasli.fortis;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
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
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;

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
        // 弹授权框时手指已经松开，这里不能直接开始录，让人重新按住
        if (getPermissionState("mic") == PermissionState.GRANTED) { JSObject r = new JSObject(); r.put("granted", true); call.resolve(r); } else call.reject("没有麦克风权限");
    }

    private void begin(PluginCall call) {
        if (recognizer == null) { call.reject("模型还没加载"); return; }
        if (recording) { call.resolve(); return; }
        int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        try {
            rec = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE));
            pcm.reset();
            rec.startRecording();
        } catch (RuntimeException e) {
            if (rec != null) { rec.release(); rec = null; }
            call.reject(e instanceof SecurityException ? "没有麦克风权限" : "麦克风正被其他应用占用");
            return;
        }
        recording = true;
        final AudioRecord r = rec;
        reader = new Thread(() -> {
            byte[] buf = new byte[3200];
            while (recording) {
                int n = r.read(buf, 0, buf.length);
                if (n < 0) recording = false;
                if (n > 0) synchronized (pcm) { pcm.write(buf, 0, n); }
                if (pcm.size() > RATE * 2 * 60) recording = false; // 最长一分钟
            }
            try { r.stop(); } catch (IllegalStateException ignored) { }
            r.release(); // 到时、松手、切到后台都在这里放开麦克风
        });
        reader.start();
        call.resolve();
    }

    @Override
    protected void handleOnPause() { recording = false; }

    /** 不要这段录音：停下并丢掉，不识别。 */
    @PluginMethod
    public void cancel(PluginCall call) { recording = false; synchronized (pcm) { pcm.reset(); } call.resolve(); }

    @PluginMethod
    public void stop(PluginCall call) {
        recording = false;
        new Thread(() -> {
            try {
                if (reader != null) reader.join(1000);
                rec = null;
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
                r.put("path", wav(b));
                r.put("seconds", f.length / (double) RATE);
                call.resolve(r);
            } catch (Throwable t) {
                call.reject("识别失败：" + t.getMessage());
            }
        }).start();
    }

    /** 最近一段录音留在缓存里，只供当场回放，下一段会覆盖它。 */
    private String wav(byte[] b) {
        File f = new File(getContext().getCacheDir(), "last.wav");
        java.nio.ByteBuffer h = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        h.put("RIFF".getBytes()).putInt(36 + b.length).put("WAVEfmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16).put("data".getBytes()).putInt(b.length);
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(h.array()); o.write(b); return f.getPath(); } catch (IOException e) { return ""; }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        r.put("loaded", recognizer != null);
        r.put("recording", recording);
        call.resolve(r);
    }

    /* ---------- 模型文件：校验、从手机文件导入 ---------- */

    // 文件名可能被聊天软件改过，所以按内容（大小和 SHA-256）认文件，不按名字
    private static final String[][] FILES = {
        { "model.int8.onnx", "239233841", "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51" },
        { "tokens.txt", "315894", "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc" },
    };

    private File dir() { File d = new File(getContext().getFilesDir(), "asr"); d.mkdirs(); return d; }

    /** 校验已有文件，不完整的删掉。 */
    @PluginMethod
    public void verify(PluginCall call) {
        new Thread(() -> {
            JSObject r = new JSObject();
            boolean all = true;
            for (String[] f : FILES) {
                File x = new File(dir(), f[0]);
                boolean ok = false;
                try (InputStream in = new FileInputStream(x)) { ok = x.length() == Long.parseLong(f[1]) && f[2].equals(pump(in, null, 0)); } catch (Exception ignored) { }
                if (!ok) { x.delete(); all = false; }
                r.put(f[0], ok);
            }
            r.put("ok", all);
            call.resolve(r);
        }).start();
    }

    /** 打开系统的文件选择器，可以多选。 */
    @PluginMethod
    public void importFiles(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try { startActivityForResult(call, i, "filesPicked"); } catch (Exception e) { call.reject("这台手机没有文件选择器"); }
    }

    @ActivityCallback
    private void filesPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        ArrayList<Uri> uris = new ArrayList<>();
        Intent d = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && d != null) {
            ClipData cd = d.getClipData();
            if (cd != null) for (int i = 0; i < cd.getItemCount(); i++) uris.add(cd.getItemAt(i).getUri());
            else if (d.getData() != null) uris.add(d.getData());
        }
        new Thread(() -> {
            JSArray saved = new JSArray(), bad = new JSArray();
            for (Uri u : uris) {
                String name = "文件";
                long size = -1;
                try (Cursor c = getContext().getContentResolver().query(u, null, null, null, null)) {
                    if (c != null && c.moveToFirst()) {
                        int n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME), z = c.getColumnIndex(OpenableColumns.SIZE);
                        if (n >= 0 && !c.isNull(n)) name = c.getString(n);
                        if (z >= 0 && !c.isNull(z)) size = c.getLong(z);
                    }
                } catch (Exception ignored) { }
                String[] hit = null;
                for (String[] f : FILES) if (size < 0 || size == Long.parseLong(f[1])) hit = f;
                if (hit == null) { bad.put(name); continue; }
                File tmp = new File(dir(), "import.tmp");
                String hash = null;
                try (InputStream in = getContext().getContentResolver().openInputStream(u); FileOutputStream out = new FileOutputStream(tmp)) {
                    hash = pump(in, out, size);
                    out.getFD().sync();
                } catch (Exception ignored) { }
                String[] ok = null;
                for (String[] f : FILES) if (f[2].equals(hash)) ok = f;
                if (ok != null && tmp.renameTo(new File(dir(), ok[0]))) saved.put(ok[0]); else { tmp.delete(); bad.put(name); }
            }
            JSArray missing = new JSArray();
            for (String[] f : FILES) if (new File(dir(), f[0]).length() != Long.parseLong(f[1])) missing.put(f[0]);
            JSObject r = new JSObject();
            r.put("picked", uris.size());
            r.put("saved", saved);
            r.put("bad", bad);
            r.put("missing", missing);
            call.resolve(r);
        }).start();
    }

    private String pump(InputStream in, OutputStream out, long total) throws Exception {
        if (in == null) throw new IOException();
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[1 << 16];
        long done = 0;
        int last = -1;
        for (int n; (n = in.read(buf)) > 0; ) {
            md.update(buf, 0, n);
            if (out == null) continue;
            out.write(buf, 0, n);
            done += n;
            int pct = total > 0 ? (int) (done * 100 / total) : 0;
            if (total > 10_000_000 && pct != last) { last = pct; JSObject p = new JSObject(); p.put("pct", pct); notifyListeners("import", p); }
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static String strip(String p) { return p == null ? null : (p.startsWith("file://") ? p.substring(7) : p); }
}
