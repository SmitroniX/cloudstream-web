package android.widget;

import android.content.Context;
import android.util.AttributeSet;

public class Button extends TextView {
    private boolean allCaps = true;

    public Button(Context context) {
        super(context);
    }

    public Button(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public Button(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
    }

    public void setAllCaps(boolean allCaps) {
        this.allCaps = allCaps;
    }

    public boolean isAllCaps() {
        return allCaps;
    }
}
