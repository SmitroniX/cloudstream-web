package android.graphics.drawable;

import java.util.HashMap;
import java.util.Map;

public class LayerDrawable extends Drawable {
    private final Drawable[] layers;
    private final Map<Integer, Integer> ids = new HashMap<>();

    public LayerDrawable(Drawable[] layers) {
        this.layers = layers != null ? layers : new Drawable[0];
    }

    public int getNumberOfLayers() {
        return layers.length;
    }

    public Drawable getDrawable(int index) {
        return (index >= 0 && index < layers.length) ? layers[index] : null;
    }

    public void setId(int index, int id) {
        ids.put(index, id);
    }

    public int getId(int index) {
        return ids.getOrDefault(index, -1);
    }

    public Drawable findDrawableByLayerId(int id) {
        for (Map.Entry<Integer, Integer> entry : ids.entrySet()) {
            if (entry.getValue() == id) {
                return getDrawable(entry.getKey());
            }
        }
        return null;
    }
}
