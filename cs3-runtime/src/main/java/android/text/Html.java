package android.text;

import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;

import java.lang.reflect.Array;

public final class Html {
    public static final int FROM_HTML_MODE_LEGACY = 0;
    public static final int FROM_HTML_MODE_COMPACT = 63;

    private Html() {}

    public static Spanned fromHtml(String source) {
        return fromHtml(source, FROM_HTML_MODE_LEGACY);
    }

    public static Spanned fromHtml(String source, int flags) {
        if (source == null || source.isEmpty()) {
            return new SimpleSpanned("");
        }
        Document doc = Jsoup.parseBodyFragment(source);
        doc.select("br").append("\\n");
        doc.select("p").prepend("\\n");
        String text = doc.text().replace("\\n", "\n").trim();
        return new SimpleSpanned(text);
    }

    public static String escapeHtml(CharSequence text) {
        if (text == null) return "";
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '<' -> out.append("&lt;");
                case '>' -> out.append("&gt;");
                case '&' -> out.append("&amp;");
                case '"' -> out.append("&quot;");
                case '\'' -> out.append("&#39;");
                default -> out.append(c);
            }
        }
        return out.toString();
    }

    private static final class SimpleSpanned implements Spanned {
        private final String text;

        SimpleSpanned(String text) {
            this.text = text;
        }

        @Override
        public int length() { return text.length(); }

        @Override
        public char charAt(int index) { return text.charAt(index); }

        @Override
        public CharSequence subSequence(int start, int end) {
            return new SimpleSpanned(text.substring(start, end));
        }

        @Override
        public String toString() { return text; }

        @Override
        @SuppressWarnings("unchecked")
        public <T> T[] getSpans(int start, int end, Class<T> type) {
            return (T[]) Array.newInstance(type, 0);
        }

        @Override
        public int getSpanStart(Object tag) { return -1; }

        @Override
        public int getSpanEnd(Object tag) { return -1; }

        @Override
        public int getSpanFlags(Object tag) { return 0; }

        @Override
        public int nextSpanTransition(int start, int limit, Class<?> type) { return limit; }
    }
}
