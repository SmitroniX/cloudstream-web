package android.text;

import java.lang.reflect.Array;

public class SpannableStringBuilder implements CharSequence, Spanned, Appendable {
    private final StringBuilder sb = new StringBuilder();

    public SpannableStringBuilder() {}

    public SpannableStringBuilder(CharSequence text) {
        if (text != null) sb.append(text);
    }

    public SpannableStringBuilder(CharSequence text, int start, int end) {
        if (text != null) sb.append(text, start, end);
    }

    @Override
    public SpannableStringBuilder append(CharSequence text) {
        if (text != null) sb.append(text);
        return this;
    }

    @Override
    public SpannableStringBuilder append(CharSequence text, int start, int end) {
        if (text != null) sb.append(text, start, end);
        return this;
    }

    @Override
    public SpannableStringBuilder append(char text) {
        sb.append(text);
        return this;
    }

    public SpannableStringBuilder append(CharSequence text, Object what, int flags) {
        if (text != null) sb.append(text);
        return this;
    }

    public SpannableStringBuilder replace(int start, int end, CharSequence tb) {
        sb.replace(start, end, tb != null ? tb.toString() : "");
        return this;
    }

    public SpannableStringBuilder insert(int where, CharSequence text) {
        sb.insert(where, text);
        return this;
    }

    public SpannableStringBuilder delete(int start, int end) {
        sb.delete(start, end);
        return this;
    }

    public void clear() {
        sb.setLength(0);
    }

    public void setSpan(Object what, int start, int end, int flags) {}
    public void removeSpan(Object what) {}

    @Override
    public int length() {
        return sb.length();
    }

    @Override
    public char charAt(int index) {
        return sb.charAt(index);
    }

    @Override
    public CharSequence subSequence(int start, int end) {
        return new SpannableStringBuilder(sb.subSequence(start, end));
    }

    @Override
    public String toString() {
        return sb.toString();
    }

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
