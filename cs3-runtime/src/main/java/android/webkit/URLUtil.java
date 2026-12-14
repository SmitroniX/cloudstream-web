package android.webkit;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public final class URLUtil {
    private URLUtil() {}

    public static boolean isHttpUrl(String url) {
        return url != null && url.length() > 6 && url.substring(0, 7).equalsIgnoreCase("http://");
    }

    public static boolean isHttpsUrl(String url) {
        return url != null && url.length() > 7 && url.substring(0, 8).equalsIgnoreCase("https://");
    }

    public static boolean isNetworkUrl(String url) {
        return isHttpUrl(url) || isHttpsUrl(url);
    }

    public static boolean isFileUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("file://");
    }

    public static boolean isAboutUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("about:");
    }

    public static boolean isDataUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("data:");
    }

    public static boolean isJavaScriptUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("javascript:");
    }

    public static boolean isContentUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("content:");
    }

    public static boolean isAssetUrl(String url) {
        return url != null && url.toLowerCase(Locale.ROOT).startsWith("file:///android_asset/");
    }

    public static boolean isValidUrl(String url) {
        if (url == null || url.isBlank()) return false;
        return isAssetUrl(url) || isFileUrl(url) || isAboutUrl(url)
                || isHttpUrl(url) || isHttpsUrl(url) || isJavaScriptUrl(url) || isContentUrl(url);
    }

    public static String guessUrl(String inUrl) {
        if (inUrl == null || inUrl.isEmpty()) return inUrl;
        String trimmed = inUrl.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")
                || trimmed.startsWith("file://") || trimmed.startsWith("about:")
                || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) {
            return trimmed;
        }
        return "http://" + trimmed;
    }

    public static String guessFileName(String url, String contentDisposition, String mimeType) {
        String filename = null;
        if (contentDisposition != null) {
            int idx = contentDisposition.toLowerCase(Locale.ROOT).indexOf("filename=");
            if (idx >= 0) {
                filename = contentDisposition.substring(idx + 9).replace("\"", "").trim();
                int semi = filename.indexOf(';');
                if (semi >= 0) filename = filename.substring(0, semi).trim();
            }
        }
        if ((filename == null || filename.isEmpty()) && url != null) {
            try {
                String path = URI.create(url).getPath();
                if (path != null) {
                    int slash = path.lastIndexOf('/');
                    if (slash >= 0 && slash < path.length() - 1) {
                        filename = URLDecoder.decode(path.substring(slash + 1), StandardCharsets.UTF_8);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        if (filename == null || filename.isEmpty()) {
            filename = "downloadfile";
        }
        if (!filename.contains(".") && mimeType != null) {
            String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
            if (ext != null && !ext.isEmpty()) {
                filename += "." + ext;
            }
        }
        return filename;
    }
}
