package io.github.novaatlasli.fortis;

import android.util.Base64;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;

/**
 * 应用内更新的签名核对。私钥只在作者电脑上（D:\ivy\Fortis\签名），仓库和 GitHub 上都没有，
 * 所以就算仓库被人改了，改过的内容也进不了手机。两把公钥，主的丢了用备的。
 */
final class UpdateCheck {
    private static final String[] KEYS = {
        "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEHcgCO+5buFMbc7DpSREYmppkp+ndSj0yGL9da5UyTgPYj/5GNT3dbmsizwnp5BFxwIT81qT+2Zq0xsrDlDWs0g==",
        "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEqwKdvEzhtJ2/5rBLjnj99wEoLK57vqyHaVoA4xtWjciyMKoZgdEEh1I6huGsvLIPxLvXW2kZ/p8FEwOjJrJoHQ==",
    };

    private UpdateCheck() { }

    /** 签的是“版本、最低外壳版本、文件的 SHA-256”三行，换掉任何一样都通不过。 */
    static boolean ok(File html, String version, String minShell, String sig) throws Exception {
        if (sig.isEmpty() || version.isEmpty()) return false;
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[1 << 16];
        try (InputStream in = new FileInputStream(html)) { for (int n; (n = in.read(buf)) > 0; ) md.update(buf, 0, n); }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format("%02x", b));
        byte[] msg = (version + "\n" + minShell + "\n" + hex).getBytes(StandardCharsets.UTF_8), s = Base64.decode(sig, Base64.DEFAULT);
        for (String k : KEYS) {
            PublicKey pub = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(k, Base64.DEFAULT)));
            Signature v = Signature.getInstance("SHA256withECDSA");
            v.initVerify(pub); v.update(msg);
            try { if (v.verify(s)) return true; } catch (java.security.SignatureException ignored) { }
        }
        return false;
    }
}
