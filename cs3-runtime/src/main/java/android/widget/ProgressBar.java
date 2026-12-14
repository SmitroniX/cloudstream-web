package android.widget;

import android.content.Context;
import android.graphics.drawable.Drawable;
import android.util.AttributeSet;
import android.view.View;

public class ProgressBar extends View {
    private int max = 100;
    private int progress = 0;
    private boolean indeterminate = false;
    private Drawable progressDrawable;

    public ProgressBar(Context context) {
        super(context);
    }

    public ProgressBar(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public ProgressBar(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
    }

    public ProgressBar(Context context, AttributeSet attrs, int defStyleAttr, int defStyleRes) {
        super(context, attrs, defStyleAttr);
    }

    public void setMax(int max) { this.max = max; }
    public int getMax() { return max; }

    public void setProgress(int progress) { this.progress = progress; }
    public int getProgress() { return progress; }

    public void setIndeterminate(boolean indeterminate) { this.indeterminate = indeterminate; }
    public boolean isIndeterminate() { return indeterminate; }

    public void setProgressDrawable(Drawable d) { this.progressDrawable = d; }
    public Drawable getProgressDrawable() { return progressDrawable; }
}
