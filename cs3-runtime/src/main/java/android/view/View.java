package android.view;

import android.content.Context;
import android.content.res.Resources;
import android.graphics.drawable.Drawable;
import android.os.Handler;
import android.os.Looper;
import android.util.AttributeSet;

public class View {
    public static final int VISIBLE = 0;
    public static final int INVISIBLE = 4;
    public static final int GONE = 8;

    public interface OnClickListener {
        void onClick(View v);
    }

    public interface OnLongClickListener {
        boolean onLongClick(View v);
    }

    public interface OnFocusChangeListener {
        void onFocusChange(View v, boolean hasFocus);
    }

    private final Context context;
    private int id = -1;
    private int visibility = VISIBLE;
    private boolean focusable = false;
    private boolean clickable = false;
    private boolean enabled = true;
    private Object tag;
    private ViewGroup.LayoutParams layoutParams = new ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT
    );
    private Drawable background;
    private OnClickListener onClickListener;
    private OnLongClickListener onLongClickListener;
    private OnFocusChangeListener onFocusChangeListener;

    public View(Context context) {
        this.context = context != null ? context : new Context();
    }

    public View(Context context, AttributeSet attrs) {
        this(context);
    }

    public View(Context context, AttributeSet attrs, int defStyleAttr) {
        this(context);
    }

    public Context getContext() { return context; }
    public Resources getResources() { return context.getResources(); }

    public int getId() { return id; }
    public void setId(int id) { this.id = id; }

    public int getVisibility() { return visibility; }
    public void setVisibility(int visibility) { this.visibility = visibility; }

    public boolean isFocusable() { return focusable; }
    public void setFocusable(boolean focusable) { this.focusable = focusable; }

    public boolean isClickable() { return clickable; }
    public void setClickable(boolean clickable) { this.clickable = clickable; }

    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }

    public Object getTag() { return tag; }
    public void setTag(Object tag) { this.tag = tag; }

    public ViewGroup.LayoutParams getLayoutParams() { return layoutParams; }
    public void setLayoutParams(ViewGroup.LayoutParams params) {
        if (params != null) this.layoutParams = params;
    }

    public void setBackgroundColor(int color) {}
    public void setBackground(Drawable background) { this.background = background; }
    public void setBackgroundDrawable(Drawable background) { this.background = background; }
    public Drawable getBackground() { return background; }
    public void setBackgroundResource(int resid) {}

    public void setPadding(int left, int top, int right, int bottom) {}
    public void setPaddingRelative(int start, int top, int end, int bottom) {}
    public void setAlpha(float alpha) {}

    public void setOnClickListener(OnClickListener l) {
        this.onClickListener = l;
        this.clickable = true;
    }

    public void setOnLongClickListener(OnLongClickListener l) {
        this.onLongClickListener = l;
    }

    public void setOnFocusChangeListener(OnFocusChangeListener l) {
        this.onFocusChangeListener = l;
    }

    public boolean performClick() {
        if (onClickListener != null) {
            onClickListener.onClick(this);
            return true;
        }
        return false;
    }

    public <T extends View> T findViewById(int id) {
        return null;
    }

    public boolean post(Runnable action) {
        return new Handler(Looper.getMainLooper()).post(action);
    }

    public boolean postDelayed(Runnable action, long delayMillis) {
        return new Handler(Looper.getMainLooper()).postDelayed(action, delayMillis);
    }

    public boolean requestFocus() { return false; }
}
