package android.view;

import android.content.Context;

public class LayoutInflater {
    private final Context context;

    private LayoutInflater(Context context) {
        this.context = context != null ? context : new Context();
    }

    public static LayoutInflater from(Context context) {
        return new LayoutInflater(context);
    }

    public View inflate(int resource, ViewGroup root) {
        return inflate(resource, root, root != null);
    }

    public View inflate(int resource, ViewGroup root, boolean attachToRoot) {
        View view = new View(context);
        if (root != null && attachToRoot) {
            root.addView(view);
        }
        return view;
    }
}
