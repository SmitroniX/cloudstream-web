package android.text;

public class TextUtils {
    public enum TruncateAt {
        START,
        MIDDLE,
        END,
        MARQUEE
    }

    private TextUtils() {}

    public static boolean isEmpty(CharSequence str) {
        return str == null || str.length() == 0;
    }

    public static boolean equals(CharSequence a, CharSequence b) {
        if (a == b) return true;
        if (a != null && b != null && a.length() == b.length()) {
            return a.toString().equals(b.toString());
        }
        return false;
    }

    public static String join(CharSequence delimiter, Iterable<?> tokens) {
        if (tokens == null) return "";
        StringBuilder sb = new StringBuilder();
        String sep = delimiter != null ? delimiter.toString() : "";
        boolean first = true;
        for (Object token : tokens) {
            if (!first) sb.append(sep);
            sb.append(token);
            first = false;
        }
        return sb.toString();
    }
}
