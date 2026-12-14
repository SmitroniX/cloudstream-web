package android.util;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class Base64 {
    public static final int DEFAULT = 0;
    public static final int NO_PADDING = 1;
    public static final int NO_WRAP = 2;
    public static final int CRLF = 4;
    public static final int URL_SAFE = 8;
    public static final int NO_CLOSE = 16;

    private Base64() {}

    public static byte[] decode(String str, int flags) {
        if (str == null) throw new IllegalArgumentException("bad base-64");
        return decode(str.getBytes(StandardCharsets.UTF_8), flags);
    }

    public static byte[] decode(byte[] input, int flags) {
        if (input == null) throw new IllegalArgumentException("bad base-64");
        return decode(input, 0, input.length, flags);
    }

    public static byte[] decode(byte[] input, int offset, int len, int flags) {
        if (input == null) throw new IllegalArgumentException("bad base-64");
        byte[] slice = Arrays.copyOfRange(input, offset, offset + len);
        // Strip whitespace (Android Base64 ignores whitespace in input)
        String s = new String(slice, StandardCharsets.ISO_8859_1)
                .replaceAll("\\s+", "");
        if ((flags & URL_SAFE) != 0) {
            return java.util.Base64.getUrlDecoder().decode(s);
        }
        // Some plugins pass url-safe chars without URL_SAFE flag or standard chars with URL_SAFE;
        // fallback cleanly if needed.
        try {
            return java.util.Base64.getDecoder().decode(s);
        } catch (IllegalArgumentException e) {
            return java.util.Base64.getUrlDecoder().decode(s);
        }
    }

    public static byte[] encode(byte[] input, int flags) {
        return encode(input, 0, input.length, flags);
    }

    public static byte[] encode(byte[] input, int offset, int len, int flags) {
        return encodeToString(input, offset, len, flags).getBytes(StandardCharsets.US_ASCII);
    }

    public static String encodeToString(byte[] input, int flags) {
        return encodeToString(input, 0, input.length, flags);
    }

    public static String encodeToString(byte[] input, int offset, int len, int flags) {
        byte[] slice = (offset == 0 && len == input.length)
                ? input
                : Arrays.copyOfRange(input, offset, offset + len);

        java.util.Base64.Encoder encoder;
        if ((flags & URL_SAFE) != 0) {
            encoder = java.util.Base64.getUrlEncoder();
        } else if ((flags & NO_WRAP) != 0) {
            encoder = java.util.Base64.getEncoder();
        } else {
            byte[] sep = ((flags & CRLF) != 0)
                    ? new byte[]{'\r', '\n'}
                    : new byte[]{'\n'};
            encoder = java.util.Base64.getMimeEncoder(76, sep);
        }

        if ((flags & NO_PADDING) != 0) {
            encoder = encoder.withoutPadding();
        }

        String encoded = encoder.encodeToString(slice);
        if ((flags & NO_WRAP) == 0 && !encoded.isEmpty() && !encoded.endsWith("\n")) {
            encoded += ((flags & CRLF) != 0) ? "\r\n" : "\n";
        }
        return encoded;
    }
}
