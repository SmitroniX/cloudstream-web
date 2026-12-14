package android.content;

import android.content.res.AssetManager;
import android.content.res.Resources;
import android.os.Looper;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final int MODE_WORLD_READABLE = 1;
    public static final int MODE_WORLD_WRITEABLE = 2;
    public static final int MODE_MULTI_PROCESS = 4;

    private final File filesDir;
    private final File cacheDir;
    private final File prefsDir;
    private final AssetManager assetManager;
    private final Resources resources;
    private final ClassLoader classLoader;
    private final String packageName;
    private final Map<String, SharedPreferences> prefsCache = new ConcurrentHashMap<>();

    public Context() {
        this(
            new File(System.getProperty("java.io.tmpdir"), "cs3-files"),
            new File(System.getProperty("java.io.tmpdir"), "cs3-cache"),
            null,
            Context.class.getClassLoader(),
            "dev.cloudstream.desktop"
        );
    }

    public Context(File filesDir, File cacheDir, File assetsDir, ClassLoader classLoader, String packageName) {
        this.filesDir = filesDir;
        this.cacheDir = cacheDir;
        this.prefsDir = new File(filesDir, "shared_prefs");
        this.filesDir.mkdirs();
        this.cacheDir.mkdirs();
        this.prefsDir.mkdirs();
        this.classLoader = classLoader != null ? classLoader : Context.class.getClassLoader();
        this.assetManager = new AssetManager(assetsDir, this.classLoader);
        this.resources = new Resources(this.assetManager);
        this.packageName = packageName != null ? packageName : "dev.cloudstream.desktop";
    }

    public Context getApplicationContext() {
        return this;
    }

    public File getFilesDir() {
        return filesDir;
    }

    public File getCacheDir() {
        return cacheDir;
    }

    public File getExternalFilesDir(String type) {
        if (type == null || type.isEmpty()) return filesDir;
        File dir = new File(filesDir, type);
        dir.mkdirs();
        return dir;
    }

    public File getExternalCacheDir() {
        return cacheDir;
    }

    public String getPackageName() {
        return packageName;
    }

    public Resources getResources() {
        return resources;
    }

    public AssetManager getAssets() {
        return assetManager;
    }

    public ClassLoader getClassLoader() {
        return classLoader;
    }

    public Looper getMainLooper() {
        return Looper.getMainLooper();
    }

    public Object getSystemService(String name) {
        return null;
    }

    public void startActivity(Intent intent) {
        if (intent != null) {
            System.err.println("[Context.startActivity] action=" + intent.getAction() + " data=" + intent.getData());
        }
    }

    public int checkSelfPermission(String permission) {
        return 0;
    }

    public String getString(int resId) {
        return resources.getString(resId);
    }

    public String getString(int resId, Object... formatArgs) {
        return resources.getString(resId, formatArgs);
    }

    public SharedPreferences getSharedPreferences(String name, int mode) {
        String safeName = (name == null || name.isEmpty()) ? "default" : name.replaceAll("[^a-zA-Z0-9._-]", "_");
        return prefsCache.computeIfAbsent(safeName, k -> new FileSharedPreferences(new File(prefsDir, k + ".json")));
    }

    private static final class FileSharedPreferences implements SharedPreferences {
        private final File file;
        private final Map<String, Object> data = new ConcurrentHashMap<>();
        private final CopyOnWriteArrayList<OnSharedPreferenceChangeListener> listeners = new CopyOnWriteArrayList<>();

        FileSharedPreferences(File file) {
            this.file = file;
            loadFromDisk();
        }

        private synchronized void loadFromDisk() {
            if (!file.isFile()) return;
            try {
                String raw = Files.readString(file.toPath(), StandardCharsets.UTF_8);
                if (raw.isBlank()) return;
                JSONObject obj = new JSONObject(raw);
                for (String key : obj.keySet()) {
                    Object val = obj.get(key);
                    if (val instanceof JSONArray arr) {
                        Set<String> set = new HashSet<>();
                        for (int i = 0; i < arr.length(); i++) {
                            set.add(arr.optString(i, ""));
                        }
                        data.put(key, set);
                    } else if (val != JSONObject.NULL) {
                        data.put(key, val);
                    }
                }
            } catch (Exception e) {
                System.err.println("[SharedPreferences] Failed to load " + file + ": " + e.getMessage());
            }
        }

        private synchronized boolean saveToDisk() {
            try {
                if (file.getParentFile() != null) file.getParentFile().mkdirs();
                JSONObject obj = new JSONObject();
                for (Map.Entry<String, Object> entry : data.entrySet()) {
                    Object v = entry.getValue();
                    if (v instanceof Set<?> set) {
                        obj.put(entry.getKey(), new JSONArray(set));
                    } else {
                        obj.put(entry.getKey(), v);
                    }
                }
                Files.writeString(file.toPath(), obj.toString(2), StandardCharsets.UTF_8);
                return true;
            } catch (Exception e) {
                System.err.println("[SharedPreferences] Failed to save " + file + ": " + e.getMessage());
                return false;
            }
        }

        @Override
        public Map<String, ?> getAll() {
            return Collections.unmodifiableMap(new HashMap<>(data));
        }

        @Override
        public String getString(String key, String defValue) {
            Object v = data.get(key);
            return v instanceof String ? (String) v : defValue;
        }

        @Override
        @SuppressWarnings("unchecked")
        public Set<String> getStringSet(String key, Set<String> defValues) {
            Object v = data.get(key);
            return v instanceof Set<?> ? new HashSet<>((Set<String>) v) : defValues;
        }

        @Override
        public int getInt(String key, int defValue) {
            Object v = data.get(key);
            return v instanceof Number ? ((Number) v).intValue() : defValue;
        }

        @Override
        public long getLong(String key, long defValue) {
            Object v = data.get(key);
            return v instanceof Number ? ((Number) v).longValue() : defValue;
        }

        @Override
        public float getFloat(String key, float defValue) {
            Object v = data.get(key);
            return v instanceof Number ? ((Number) v).floatValue() : defValue;
        }

        @Override
        public boolean getBoolean(String key, boolean defValue) {
            Object v = data.get(key);
            return v instanceof Boolean ? (Boolean) v : defValue;
        }

        @Override
        public boolean contains(String key) {
            return data.containsKey(key);
        }

        @Override
        public Editor edit() {
            return new EditorImpl();
        }

        @Override
        public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) {
            if (listener != null) listeners.addIfAbsent(listener);
        }

        @Override
        public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) {
            listeners.remove(listener);
        }

        private final class EditorImpl implements Editor {
            private final Map<String, Object> pending = new HashMap<>();
            private final Set<String> removals = new HashSet<>();
            private boolean clearAll = false;

            @Override
            public synchronized Editor putString(String key, String value) {
                if (value == null) removals.add(key); else pending.put(key, value);
                return this;
            }

            @Override
            public synchronized Editor putStringSet(String key, Set<String> values) {
                if (values == null) removals.add(key); else pending.put(key, new HashSet<>(values));
                return this;
            }

            @Override
            public synchronized Editor putInt(String key, int value) {
                pending.put(key, value);
                return this;
            }

            @Override
            public synchronized Editor putLong(String key, long value) {
                pending.put(key, value);
                return this;
            }

            @Override
            public synchronized Editor putFloat(String key, float value) {
                pending.put(key, value);
                return this;
            }

            @Override
            public synchronized Editor putBoolean(String key, boolean value) {
                pending.put(key, value);
                return this;
            }

            @Override
            public synchronized Editor remove(String key) {
                pending.remove(key);
                removals.add(key);
                return this;
            }

            @Override
            public synchronized Editor clear() {
                clearAll = true;
                pending.clear();
                removals.clear();
                return this;
            }

            @Override
            public boolean commit() {
                Set<String> changed = new HashSet<>();
                synchronized (FileSharedPreferences.this) {
                    if (clearAll) {
                        changed.addAll(data.keySet());
                        data.clear();
                    }
                    for (String k : removals) {
                        if (data.remove(k) != null) changed.add(k);
                    }
                    for (Map.Entry<String, Object> entry : pending.entrySet()) {
                        data.put(entry.getKey(), entry.getValue());
                        changed.add(entry.getKey());
                    }
                    boolean ok = saveToDisk();
                    for (String k : changed) {
                        for (OnSharedPreferenceChangeListener l : listeners) {
                            l.onSharedPreferenceChanged(FileSharedPreferences.this, k);
                        }
                    }
                    return ok;
                }
            }

            @Override
            public void apply() {
                commit();
            }
        }
    }
}
