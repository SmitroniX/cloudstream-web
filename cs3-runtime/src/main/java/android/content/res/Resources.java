package android.content.res;

import android.util.DisplayMetrics;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class Resources {
    private final AssetManager assets;
    private final Map<Integer, String> strings = new HashMap<>();

    public Resources() {
        this(new AssetManager());
    }

    public Resources(AssetManager assets) {
        this.assets = assets != null ? assets : new AssetManager();
    }

    public AssetManager getAssets() {
        return assets;
    }

    public String getString(int id) {
        return strings.getOrDefault(id, "");
    }

    public String getString(int id, Object... formatArgs) {
        String raw = getString(id);
        if (raw.isEmpty() || formatArgs == null || formatArgs.length == 0) return raw;
        return String.format(raw, formatArgs);
    }

    public CharSequence getText(int id) {
        return getString(id);
    }

    public int getIdentifier(String name, String defType, String defPackage) {
        return 0;
    }

    public InputStream openRawResource(int id) {
        return new ByteArrayInputStream(new byte[0]);
    }

    public String getResourceName(int resid) {
        return "resource_" + resid;
    }

    public DisplayMetrics getDisplayMetrics() {
        return new DisplayMetrics();
    }
}
