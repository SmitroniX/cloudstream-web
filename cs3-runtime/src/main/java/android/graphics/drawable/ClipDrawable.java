package android.graphics.drawable;

public class ClipDrawable extends Drawable {
    public static final int HORIZONTAL = 1;
    public static final int VERTICAL = 2;

    private final Drawable drawable;
    private final int gravity;
    private final int orientation;

    public ClipDrawable(Drawable drawable, int gravity, int orientation) {
        this.drawable = drawable;
        this.gravity = gravity;
        this.orientation = orientation;
    }

    public Drawable getDrawable() {
        return drawable;
    }

    public int getGravity() {
        return gravity;
    }

    public int getOrientation() {
        return orientation;
    }
}
