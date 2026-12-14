package android.graphics.drawable;

public abstract class Drawable {
    private int alpha = 255;

    public void setAlpha(int alpha) {
        this.alpha = alpha;
    }

    public int getAlpha() {
        return alpha;
    }

    public void setBounds(int left, int top, int right, int bottom) {}
    public void invalidateSelf() {}
    public Drawable mutate() { return this; }
    public ConstantState getConstantState() { return null; }

    public static abstract class ConstantState {
        public abstract Drawable newDrawable();
        public int getChangingConfigurations() { return 0; }
    }
}
