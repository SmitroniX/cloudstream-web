package android.view;

import android.content.Context;
import android.graphics.drawable.Drawable;

public class Window {
    public static final int FEATURE_NO_TITLE = 1;

    private Drawable backgroundDrawable;
    private float dimAmount = 0.5f;
    private int gravity = 0;
    private final View decorView = new View(new Context());

    public void setBackgroundDrawable(Drawable drawable) {
        this.backgroundDrawable = drawable;
    }

    public void setDimAmount(float amount) {
        this.dimAmount = amount;
    }

    public void setGravity(int gravity) {
        this.gravity = gravity;
    }

    public void setLayout(int width, int height) {}
    public void addFlags(int flags) {}
    public void clearFlags(int flags) {}
    public void setFlags(int flags, int mask) {}
    public View getDecorView() { return decorView; }
}
