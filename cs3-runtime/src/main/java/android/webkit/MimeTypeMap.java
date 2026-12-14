package android.webkit;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public final class MimeTypeMap {
    private static final MimeTypeMap INSTANCE = new MimeTypeMap();
    private static final Map<String, String> EXT_TO_MIME = new HashMap<>();
    private static final Map<String, String> MIME_TO_EXT = new HashMap<>();

    static {
        add("mp4", "video/mp4");
        add("m4v", "video/x-m4v");
        add("mkv", "video/x-matroska");
        add("webm", "video/webm");
        add("m3u8", "application/vnd.apple.mpegurl");
        add("mpd", "application/dash+xml");
        add("ts", "video/mp2t");
        add("mp3", "audio/mpeg");
        add("aac", "audio/aac");
        add("m4a", "audio/mp4");
        add("ogg", "audio/ogg");
        add("srt", "application/x-subrip");
        add("vtt", "text/vtt");
        add("ass", "text/x-ssa");
        add("ssa", "text/x-ssa");
        add("json", "application/json");
        add("html", "text/html");
        add("htm", "text/html");
        add("txt", "text/plain");
        add("jpg", "image/jpeg");
        add("jpeg", "image/jpeg");
        add("png", "image/png");
        add("webp", "image/webp");
        add("gif", "image/gif");
        add("torrent", "application/x-bittorrent");
    }

    private static void add(String ext, String mime) {
        EXT_TO_MIME.put(ext, mime);
        MIME_TO_EXT.putIfAbsent(mime, ext);
    }

    private MimeTypeMap() {}

    public static MimeTypeMap getSingleton() {
        return INSTANCE;
    }

    public static String getFileExtensionFromUrl(String url) {
        if (url == null || url.isEmpty()) return "";
        String clean = url;
        int fragment = clean.lastIndexOf('#');
        if (fragment > 0) clean = clean.substring(0, fragment);
        int query = clean.lastIndexOf('?');
        if (query > 0) clean = clean.substring(0, query);
        int slash = clean.lastIndexOf('/');
        String filename = slash >= 0 ? clean.substring(slash + 1) : clean;
        int dot = filename.lastIndexOf('.');
        if (dot >= 0 && dot < filename.length() - 1) {
            return filename.substring(dot + 1).toLowerCase(Locale.ROOT);
        }
        return "";
    }

    public boolean hasExtension(String extension) {
        return extension != null && EXT_TO_MIME.containsKey(extension.toLowerCase(Locale.ROOT));
    }

    public String getMimeTypeFromExtension(String extension) {
        if (extension == null) return null;
        return EXT_TO_MIME.get(extension.toLowerCase(Locale.ROOT));
    }

    public boolean hasMimeType(String mimeType) {
        return mimeType != null && MIME_TO_EXT.containsKey(mimeType.toLowerCase(Locale.ROOT));
    }

    public String getExtensionFromMimeType(String mimeType) {
        if (mimeType == null) return null;
        return MIME_TO_EXT.get(mimeType.toLowerCase(Locale.ROOT));
    }
}
