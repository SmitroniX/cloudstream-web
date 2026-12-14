package android.app;

import android.content.Context;
import android.content.DialogInterface;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;

public class Dialog implements DialogInterface {
    private final Context context;
    private final Window window = new Window();
    private boolean showing = false;
    private boolean cancelable = true;
    private OnDismissListener dismissListener;
    private OnCancelListener cancelListener;

    public Dialog(Context context) {
        this(context, 0);
    }

    public Dialog(Context context, int themeResId) {
        this.context = context != null ? context : new Context();
    }

    public Context getContext() {
        return context;
    }

    public Window getWindow() {
        return window;
    }

    public boolean requestWindowFeature(int featureId) {
        return true;
    }

    public void setContentView(int layoutResID) {}
    public void setContentView(View view) {}
    public void setContentView(View view, ViewGroup.LayoutParams params) {}

    public void setTitle(CharSequence title) {}
    public void setTitle(int titleId) {}

    public void setCancelable(boolean flag) {
        this.cancelable = flag;
    }

    public void setCanceledOnTouchOutside(boolean cancel) {}

    public boolean isShowing() {
        return showing;
    }

    public void show() {
        showing = true;
    }

    @Override
    public void dismiss() {
        showing = false;
        if (dismissListener != null) {
            dismissListener.onDismiss(this);
        }
    }

    @Override
    public void cancel() {
        showing = false;
        if (cancelListener != null) {
            cancelListener.onCancel(this);
        }
        dismiss();
    }

    public void setOnDismissListener(OnDismissListener listener) {
        this.dismissListener = listener;
    }

    public void setOnCancelListener(OnCancelListener listener) {
        this.cancelListener = listener;
    }

    public <T extends View> T findViewById(int id) {
        return null;
    }
}
