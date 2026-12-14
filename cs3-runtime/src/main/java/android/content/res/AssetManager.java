package android.content.res;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

public class AssetManager {
    private final File assetsDir;
    private final ClassLoader classLoader;

    public AssetManager() {
        this(null, AssetManager.class.getClassLoader());
    }

    public AssetManager(File assetsDir, ClassLoader classLoader) {
        this.assetsDir = assetsDir;
        this.classLoader = classLoader != null ? classLoader : AssetManager.class.getClassLoader();
    }

    public InputStream open(String fileName) throws IOException {
        return open(fileName, 0);
    }

    public InputStream open(String fileName, int accessMode) throws IOException {
        if (fileName == null) throw new FileNotFoundException("null");
        if (assetsDir != null) {
            File f = new File(assetsDir, fileName);
            if (f.isFile()) {
                return new FileInputStream(f);
            }
        }
        String normalized = fileName.startsWith("/") ? fileName.substring(1) : fileName;
        InputStream stream = classLoader.getResourceAsStream("assets/" + normalized);
        if (stream == null) {
            stream = classLoader.getResourceAsStream(normalized);
        }
        if (stream == null) {
            throw new FileNotFoundException("Asset not found: " + fileName);
        }
        return stream;
    }

    public String[] list(String path) throws IOException {
        if (assetsDir != null) {
            File dir = (path == null || path.isEmpty()) ? assetsDir : new File(assetsDir, path);
            if (dir.isDirectory()) {
                String[] names = dir.list();
                if (names != null) return names;
            }
        }
        List<String> empty = new ArrayList<>();
        return empty.toArray(new String[0]);
    }

    public void close() {}
}
