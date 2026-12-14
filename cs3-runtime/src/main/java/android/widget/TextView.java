package android.widget;

import android.content.Context;
import android.graphics.Typeface;
import android.text.TextUtils;
import android.util.AttributeSet;
import android.view.View;

public class TextView extends View {
    private CharSequence text = "";
    private CharSequence hint = "";
    private int textColor = 0xFFFFFFFF;
    private float textSize = 14.0f;
    private Typeface typeface = Typeface.DEFAULT;
    private int gravity = 0;
    private int maxLines = Integer.MAX_VALUE;
    private TextUtils.TruncateAt ellipsize;

    public TextView(Context context) {
        super(context);
    }

    public TextView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public TextView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
    }

    public CharSequence getText() { return text; }
    public void setText(CharSequence text) { this.text = text != null ? text : ""; }
    public void setText(int resid) { this.text = getContext().getString(resid); }

    public CharSequence getHint() { return hint; }
    public void setHint(CharSequence hint) { this.hint = hint != null ? hint : ""; }

    public void setTextColor(int color) { this.textColor = color; }
    public void setHintTextColor(int color) {}

    public float getTextSize() { return textSize; }
    public void setTextSize(float size) { this.textSize = size; }
    public void setTextSize(int unit, float size) { this.textSize = size; }

    public Typeface getTypeface() { return typeface; }
    public void setTypeface(Typeface tf) { this.typeface = tf != null ? tf : Typeface.DEFAULT; }
    public void setTypeface(Typeface tf, int style) {
        this.typeface = Typeface.create(tf, style);
    }

    public void setGravity(int gravity) { this.gravity = gravity; }
    public int getGravity() { return gravity; }

    public void setEllipsize(TextUtils.TruncateAt where) { this.ellipsize = where; }
    public TextUtils.TruncateAt getEllipsize() { return ellipsize; }

    public void setMaxLines(int maxLines) { this.maxLines = maxLines; }
    public int getMaxLines() { return maxLines; }

    public void setSingleLine() { this.maxLines = 1; }
    public void setSingleLine(boolean singleLine) { this.maxLines = singleLine ? 1 : Integer.MAX_VALUE; }
    public void setLineSpacing(float add, float mult) {}
    public void setMovementMethod(Object movement) {}
}
