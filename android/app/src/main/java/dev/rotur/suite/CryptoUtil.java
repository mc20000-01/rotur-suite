package dev.rotur.suite;

import android.util.Base64;

import org.json.JSONObject;

import java.security.SecureRandom;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** scrypt key derivation + AES-256-GCM helpers shared by Notes and Drive. */
public class CryptoUtil {
    private static final SecureRandom RANDOM = new SecureRandom();

    public static byte[] randomBytes(int count) {
        byte[] out = new byte[count];
        RANDOM.nextBytes(out);
        return out;
    }

    public static String base64(byte[] data) {
        return Base64.encodeToString(data, Base64.NO_WRAP);
    }

    public static byte[] fromBase64(String text) {
        return Base64.decode(text == null ? "" : text, Base64.DEFAULT);
    }

    public static String hex(byte[] data) {
        StringBuilder sb = new StringBuilder(data.length * 2);
        for (byte b : data) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }

    public static byte[] scrypt(byte[] password, byte[] salt, int N, int r, int p, int dkLen) throws Exception {
        byte[] B = pbkdf2(password, salt, 1, p * 128 * r);
        int blockWords = 32 * r;
        int[] V = new int[N * blockWords];
        int[] X = new int[blockWords];
        int[] Y = new int[blockWords];
        for (int i = 0; i < p; i++) {
            int offset = i * 128 * r;
            for (int k = 0; k < blockWords; k++) {
                X[k] = (B[offset + k * 4] & 0xff)
                    | ((B[offset + k * 4 + 1] & 0xff) << 8)
                    | ((B[offset + k * 4 + 2] & 0xff) << 16)
                    | ((B[offset + k * 4 + 3] & 0xff) << 24);
            }
            for (int n = 0; n < N; n++) {
                System.arraycopy(X, 0, V, n * blockWords, blockWords);
                blockMix(X, Y, r);
                System.arraycopy(Y, 0, X, 0, blockWords);
            }
            for (int n = 0; n < N; n++) {
                int j = X[(2 * r - 1) * 16] & (N - 1);
                int voff = j * blockWords;
                for (int k = 0; k < blockWords; k++) X[k] ^= V[voff + k];
                blockMix(X, Y, r);
                System.arraycopy(Y, 0, X, 0, blockWords);
            }
            for (int k = 0; k < blockWords; k++) {
                B[offset + k * 4] = (byte) (X[k] & 0xff);
                B[offset + k * 4 + 1] = (byte) ((X[k] >>> 8) & 0xff);
                B[offset + k * 4 + 2] = (byte) ((X[k] >>> 16) & 0xff);
                B[offset + k * 4 + 3] = (byte) ((X[k] >>> 24) & 0xff);
            }
        }
        return pbkdf2(password, B, 1, dkLen);
    }

    private static byte[] pbkdf2(byte[] password, byte[] salt, int iterations, int dkLen) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(password, "HmacSHA256"));
        int hLen = 32;
        int blocks = (dkLen + hLen - 1) / hLen;
        byte[] out = new byte[blocks * hLen];
        for (int i = 1; i <= blocks; i++) {
            byte[] saltBlock = new byte[salt.length + 4];
            System.arraycopy(salt, 0, saltBlock, 0, salt.length);
            saltBlock[salt.length] = (byte) (i >>> 24);
            saltBlock[salt.length + 1] = (byte) (i >>> 16);
            saltBlock[salt.length + 2] = (byte) (i >>> 8);
            saltBlock[salt.length + 3] = (byte) i;
            byte[] u = mac.doFinal(saltBlock);
            byte[] t = u.clone();
            for (int j = 1; j < iterations; j++) {
                u = mac.doFinal(u);
                for (int k = 0; k < t.length; k++) t[k] ^= u[k];
            }
            System.arraycopy(t, 0, out, (i - 1) * hLen, hLen);
        }
        return Arrays.copyOf(out, dkLen);
    }

    private static void blockMix(int[] B, int[] Y, int r) {
        int[] x = new int[16];
        int lastBlock = (2 * r - 1) * 16;
        System.arraycopy(B, lastBlock, x, 0, 16);
        for (int i = 0; i < 2 * r; i++) {
            int off = i * 16;
            for (int k = 0; k < 16; k++) x[k] ^= B[off + k];
            salsa20_8(x);
            int dest = (i % 2 == 0) ? (i / 2) : (r + (i - 1) / 2);
            System.arraycopy(x, 0, Y, dest * 16, 16);
        }
    }

    private static int rotl(int value, int shift) {
        return (value << shift) | (value >>> (32 - shift));
    }

    private static void salsa20_8(int[] b) {
        int x0 = b[0], x1 = b[1], x2 = b[2], x3 = b[3];
        int x4 = b[4], x5 = b[5], x6 = b[6], x7 = b[7];
        int x8 = b[8], x9 = b[9], x10 = b[10], x11 = b[11];
        int x12 = b[12], x13 = b[13], x14 = b[14], x15 = b[15];
        for (int i = 0; i < 8; i += 2) {
            x4 ^= rotl(x0 + x12, 7);
            x8 ^= rotl(x4 + x0, 9);
            x12 ^= rotl(x8 + x4, 13);
            x0 ^= rotl(x12 + x8, 18);
            x9 ^= rotl(x5 + x1, 7);
            x13 ^= rotl(x9 + x5, 9);
            x1 ^= rotl(x13 + x9, 13);
            x5 ^= rotl(x1 + x13, 18);
            x14 ^= rotl(x10 + x6, 7);
            x2 ^= rotl(x14 + x10, 9);
            x6 ^= rotl(x2 + x14, 13);
            x10 ^= rotl(x6 + x2, 18);
            x3 ^= rotl(x15 + x11, 7);
            x7 ^= rotl(x3 + x15, 9);
            x11 ^= rotl(x7 + x3, 13);
            x15 ^= rotl(x11 + x7, 18);

            x1 ^= rotl(x0 + x3, 7);
            x2 ^= rotl(x1 + x0, 9);
            x3 ^= rotl(x2 + x1, 13);
            x0 ^= rotl(x3 + x2, 18);
            x6 ^= rotl(x5 + x4, 7);
            x7 ^= rotl(x6 + x5, 9);
            x4 ^= rotl(x7 + x6, 13);
            x5 ^= rotl(x4 + x7, 18);
            x11 ^= rotl(x10 + x9, 7);
            x8 ^= rotl(x11 + x10, 9);
            x9 ^= rotl(x8 + x11, 13);
            x10 ^= rotl(x9 + x8, 18);
            x12 ^= rotl(x15 + x14, 7);
            x13 ^= rotl(x12 + x15, 9);
            x14 ^= rotl(x13 + x12, 13);
            x15 ^= rotl(x14 + x13, 18);
        }
        b[0] += x0; b[1] += x1; b[2] += x2; b[3] += x3;
        b[4] += x4; b[5] += x5; b[6] += x6; b[7] += x7;
        b[8] += x8; b[9] += x9; b[10] += x10; b[11] += x11;
        b[12] += x12; b[13] += x13; b[14] += x14; b[15] += x15;
    }

    public static JSONObject encryptBytes(byte[] key, byte[] iv, byte[] plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        byte[] combined = cipher.doFinal(plaintext);
        byte[] data = Arrays.copyOf(combined, combined.length - 16);
        byte[] tag = Arrays.copyOfRange(combined, combined.length - 16, combined.length);
        JSONObject out = new JSONObject();
        out.put("iv", base64(iv));
        out.put("tag", base64(tag));
        out.put("data", base64(data));
        return out;
    }

    public static byte[] decryptBytes(byte[] key, String ivB64, String dataB64, String tagB64) throws Exception {
        byte[] iv = fromBase64(ivB64);
        byte[] data = fromBase64(dataB64);
        byte[] tag = fromBase64(tagB64);
        byte[] combined = new byte[data.length + tag.length];
        System.arraycopy(data, 0, combined, 0, data.length);
        System.arraycopy(tag, 0, combined, data.length, tag.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        return cipher.doFinal(combined);
    }

    public static JSONObject encryptText(byte[] key, byte[] iv, String text) throws Exception {
        return encryptBytes(key, iv, text.getBytes("UTF-8"));
    }

    public static String decryptText(byte[] key, String ivB64, String dataB64, String tagB64) throws Exception {
        return new String(decryptBytes(key, ivB64, dataB64, tagB64), "UTF-8");
    }
}
