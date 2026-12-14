package android.widget;

import android.content.Context;

public class Toast {
    public static final int LENGTH_SHORT = 0;
    public static final int LENGTH_LONG = 1;

    private final CharSequence text;
    private final int duration;

    private Toast(CharSequence text, int duration) {
        this.text = text;
        this.duration = duration;
    }

    public static Toast makeText(Context context, CharSequence text, int duration) {
        return new Toast(text, duration);
    }

    public static Toast makeText(Context context, int resId, int duration) {
        String s = context != null ? context.getString(resId) : String.valueOf(resId);
        return new Toast(s, duration);
    }

    public void show() {
        System.err.println("[Toast] " + text);
    }

    public void cancel() {}
    public int getDuration() { return duration; }
}
