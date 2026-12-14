package android.graphics.drawable;

public class GradientDrawable extends Drawable {
    public static final int RECTANGLE = 0;
    public static final int OVAL = 1;
    public static final int LINE = 2;
    public static final int RING = 3;

    public static final int LINEAR_GRADIENT = 0;
    public static final int RADIAL_GRADIENT = 1;
    public static final int SWEEP_GRADIENT = 2;

    public enum Orientation {
        TOP_BOTTOM,
        TR_BL,
        RIGHT_LEFT,
        BR_TL,
        BOTTOM_TOP,
        BL_TR,
        LEFT_RIGHT,
        TL_BR
    }

    private Orientation orientation = Orientation.TOP_BOTTOM;
    private int[] colors;
    private int color;
    private int shape = RECTANGLE;
    private float cornerRadius;
    private float[] cornerRadii;

    public GradientDrawable() {}

    public GradientDrawable(Orientation orientation, int[] colors) {
        this.orientation = orientation;
        this.colors = colors;
    }

    public void setColor(int argb) {
        this.color = argb;
    }

    public void setColors(int[] colors) {
        this.colors = colors;
    }

    public int[] getColors() {
        return colors;
    }

    public void setOrientation(Orientation orientation) {
        this.orientation = orientation;
    }

    public Orientation getOrientation() {
        return orientation;
    }

    public void setShape(int shape) {
        this.shape = shape;
    }

    public int getShape() {
        return shape;
    }

    public void setCornerRadius(float radius) {
        this.cornerRadius = radius;
    }

    public float getCornerRadius() {
        return cornerRadius;
    }

    public void setCornerRadii(float[] radii) {
        this.cornerRadii = radii;
    }

    public float[] getCornerRadii() {
        return cornerRadii;
    }

    public void setStroke(int width, int color) {}
    public void setStroke(int width, int color, float dashWidth, float dashGap) {}
    public void setGradientType(int gradient) {}
    public void setGradientRadius(float gradientRadius) {}
    public void setGradientCenter(float x, float y) {}
    public void setSize(int width, int height) {}
}
