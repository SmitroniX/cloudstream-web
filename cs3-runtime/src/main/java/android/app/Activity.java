package android.app;

import android.content.Context;
import android.content.Intent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;

public class Activity extends Context {
    private final Window window = new Window();
    private Intent intent = new Intent();

    public Activity() {
        super();
    }

    public Window getWindow() {
        return window;
    }

    public Intent getIntent() {
        return intent;
    }

    public void setIntent(Intent newIntent) {
        this.intent = newIntent;
    }

    public LayoutInflater getLayoutInflater() {
        return LayoutInflater.from(this);
    }

    public void setContentView(int layoutResID) {}
    public void setContentView(View view) {}
    public void setContentView(View view, ViewGroup.LayoutParams params) {}

    public <T extends View> T findViewById(int id) {
        return null;
    }

    public void runOnUiThread(Runnable action) {
        if (action != null) {
            try {
                action.run();
            } catch (Throwable t) {
                t.printStackTrace(System.err);
            }
        }
    }

    public void finish() {}
    public boolean isFinishing() { return false; }
    public boolean isDestroyed() { return false; }
}
