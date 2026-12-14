package android.net;

import java.io.File;
import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public class Uri implements Comparable<Uri> {
    public static final Uri EMPTY = new Uri("");

    private final String uriString;
    private String scheme;
    private String authority;
    private String host;
    private int port = -1;
    private String path;
    private String query;
    private String fragment;

    private Uri(String uriString) {
        this.uriString = uriString == null ? "" : uriString;
        parseComponents(this.uriString);
    }

    private void parseComponents(String raw) {
        if (raw.isEmpty()) return;
        try {
            URI u = URI.create(raw);
            this.scheme = u.getScheme();
            this.authority = u.getRawAuthority();
            this.host = u.getHost();
            this.port = u.getPort();
            this.path = u.getPath();
            this.query = u.getRawQuery();
            this.fragment = u.getRawFragment();
            if (this.host == null && this.authority != null) {
                int colon = this.authority.lastIndexOf(':');
                if (colon > 0 && !this.authority.endsWith("]")) {
                    this.host = this.authority.substring(0, colon);
                } else {
                    this.host = this.authority;
                }
            }
            return;
        } catch (Exception ignored) {
        }

        // Lenient fallback parser for unencoded characters in URLs
        String rest = raw;
        int hashIdx = rest.indexOf('#');
        if (hashIdx >= 0) {
            this.fragment = rest.substring(hashIdx + 1);
            rest = rest.substring(0, hashIdx);
        }
        int qIdx = rest.indexOf('?');
        if (qIdx >= 0) {
            this.query = rest.substring(qIdx + 1);
            rest = rest.substring(0, qIdx);
        }
        int schemeIdx = rest.indexOf(':');
        if (schemeIdx > 0 && !rest.substring(0, schemeIdx).contains("/")) {
            this.scheme = rest.substring(0, schemeIdx);
            rest = rest.substring(schemeIdx + 1);
        }
        if (rest.startsWith("//")) {
            rest = rest.substring(2);
            int slashIdx = rest.indexOf('/');
            if (slashIdx >= 0) {
                this.authority = rest.substring(0, slashIdx);
                this.path = rest.substring(slashIdx);
            } else {
                this.authority = rest;
                this.path = "";
            }
            if (this.authority != null) {
                String authNoUser = this.authority.contains("@")
                        ? this.authority.substring(this.authority.indexOf('@') + 1)
                        : this.authority;
                int colonIdx = authNoUser.lastIndexOf(':');
                if (colonIdx > 0) {
                    this.host = authNoUser.substring(0, colonIdx);
                    try {
                        this.port = Integer.parseInt(authNoUser.substring(colonIdx + 1));
                    } catch (NumberFormatException ignored) {
                    }
                } else {
                    this.host = authNoUser;
                }
            }
        } else {
            this.path = rest;
        }
    }

    public static Uri parse(String uriString) {
        if (uriString == null) throw new NullPointerException("uriString");
        return new Uri(uriString);
    }

    public static Uri fromFile(File file) {
        if (file == null) throw new NullPointerException("file");
        return new Uri(file.toURI().toString());
    }

    public static Uri withAppendedPath(Uri baseUri, String pathSegment) {
        return baseUri.buildUpon().appendEncodedPath(pathSegment).build();
    }

    public static String encode(String s) {
        return encode(s, null);
    }

    public static String encode(String s, String allow) {
        if (s == null) return null;
        if (allow == null || allow.isEmpty()) {
            return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
        }
        StringBuilder out = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                    || c == '_' || c == '-' || c == '!' || c == '.' || c == '~' || c == '\''
                    || c == '(' || c == ')' || c == '*' || allow.indexOf(c) >= 0) {
                out.append(c);
            } else {
                out.append(URLEncoder.encode(String.valueOf(c), StandardCharsets.UTF_8).replace("+", "%20"));
            }
        }
        return out.toString();
    }

    public static String decode(String s) {
        if (s == null) return null;
        try {
            return URLDecoder.decode(s.replace("+", "%2B"), StandardCharsets.UTF_8.name());
        } catch (UnsupportedEncodingException e) {
            return s;
        }
    }

    public String getScheme() { return scheme; }
    public String getAuthority() { return authority != null ? decode(authority) : null; }
    public String getEncodedAuthority() { return authority; }
    public String getHost() { return host; }
    public int getPort() { return port; }
    public String getPath() { return path != null ? decode(path) : null; }
    public String getEncodedPath() { return path; }
    public String getQuery() { return query != null ? decode(query) : null; }
    public String getEncodedQuery() { return query; }
    public String getFragment() { return fragment != null ? decode(fragment) : null; }
    public String getEncodedFragment() { return fragment; }

    public String getSchemeSpecificPart() {
        int idx = uriString.indexOf(':');
        if (idx < 0) return uriString;
        String after = uriString.substring(idx + 1);
        int hash = after.indexOf('#');
        return hash >= 0 ? after.substring(0, hash) : after;
    }

    public List<String> getPathSegments() {
        String p = getPath();
        if (p == null || p.isEmpty()) return Collections.emptyList();
        List<String> segments = new ArrayList<>();
        for (String part : p.split("/")) {
            if (!part.isEmpty()) segments.add(part);
        }
        return Collections.unmodifiableList(segments);
    }

    public String getLastPathSegment() {
        List<String> segs = getPathSegments();
        return segs.isEmpty() ? null : segs.get(segs.size() - 1);
    }

    private Map<String, List<String>> parseQueryMap() {
        Map<String, List<String>> map = new LinkedHashMap<>();
        if (query == null || query.isEmpty()) return map;
        for (String pair : query.split("&")) {
            if (pair.isEmpty()) continue;
            int eq = pair.indexOf('=');
            String key = eq >= 0 ? decodeQuery(pair.substring(0, eq)) : decodeQuery(pair);
            String val = eq >= 0 ? decodeQuery(pair.substring(eq + 1)) : "";
            map.computeIfAbsent(key, k -> new ArrayList<>()).add(val);
        }
        return map;
    }

    private static String decodeQuery(String s) {
        return URLDecoder.decode(s, StandardCharsets.UTF_8);
    }

    public Set<String> getQueryParameterNames() {
        return Collections.unmodifiableSet(new LinkedHashSet<>(parseQueryMap().keySet()));
    }

    public List<String> getQueryParameters(String key) {
        List<String> vals = parseQueryMap().get(key);
        return vals == null ? Collections.emptyList() : Collections.unmodifiableList(vals);
    }

    public String getQueryParameter(String key) {
        List<String> vals = parseQueryMap().get(key);
        return (vals == null || vals.isEmpty()) ? null : vals.get(0);
    }

    public boolean getBooleanQueryParameter(String key, boolean defaultValue) {
        String flag = getQueryParameter(key);
        if (flag == null) return defaultValue;
        String lower = flag.toLowerCase();
        return !"false".equals(lower) && !"0".equals(lower);
    }

    public Builder buildUpon() {
        return new Builder(this);
    }

    @Override
    public String toString() {
        return uriString;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof Uri)) return false;
        return uriString.equals(((Uri) o).uriString);
    }

    @Override
    public int hashCode() {
        return uriString.hashCode();
    }

    @Override
    public int compareTo(Uri other) {
        return uriString.compareTo(other.uriString);
    }

    public static final class Builder {
        private String scheme;
        private String authority;
        private String path;
        private String query;
        private String fragment;

        public Builder() {}

        Builder(Uri uri) {
            this.scheme = uri.scheme;
            this.authority = uri.authority;
            this.path = uri.path;
            this.query = uri.query;
            this.fragment = uri.fragment;
        }

        public Builder scheme(String scheme) {
            this.scheme = scheme;
            return this;
        }

        public Builder authority(String authority) {
            this.authority = authority != null ? encode(authority, ":@[]") : null;
            return this;
        }

        public Builder encodedAuthority(String authority) {
            this.authority = authority;
            return this;
        }

        public Builder path(String path) {
            this.path = path != null ? encode(path, "/") : null;
            return this;
        }

        public Builder encodedPath(String path) {
            this.path = path;
            return this;
        }

        public Builder appendPath(String newSegment) {
            return appendEncodedPath(encode(newSegment, ""));
        }

        public Builder appendEncodedPath(String newSegment) {
            if (newSegment == null) return this;
            String seg = newSegment.startsWith("/") ? newSegment.substring(1) : newSegment;
            if (this.path == null || this.path.isEmpty()) {
                this.path = "/" + seg;
            } else if (this.path.endsWith("/")) {
                this.path = this.path + seg;
            } else {
                this.path = this.path + "/" + seg;
            }
            return this;
        }

        public Builder query(String query) {
            this.query = query != null ? encode(query, "=&") : null;
            return this;
        }

        public Builder encodedQuery(String query) {
            this.query = query;
            return this;
        }

        public Builder clearQuery() {
            this.query = null;
            return this;
        }

        public Builder appendQueryParameter(String key, String value) {
            String ek = URLEncoder.encode(key == null ? "" : key, StandardCharsets.UTF_8);
            String ev = URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8);
            String pair = ek + "=" + ev;
            if (this.query == null || this.query.isEmpty()) {
                this.query = pair;
            } else {
                this.query = this.query + "&" + pair;
            }
            return this;
        }

        public Builder fragment(String fragment) {
            this.fragment = fragment != null ? encode(fragment) : null;
            return this;
        }

        public Builder encodedFragment(String fragment) {
            this.fragment = fragment;
            return this;
        }

        public Uri build() {
            StringBuilder sb = new StringBuilder();
            if (scheme != null) sb.append(scheme).append(':');
            if (authority != null) sb.append("//").append(authority);
            if (path != null) {
                if (authority != null && !path.isEmpty() && !path.startsWith("/")) {
                    sb.append('/');
                }
                sb.append(path);
            }
            if (query != null) sb.append('?').append(query);
            if (fragment != null) sb.append('#').append(fragment);
            return new Uri(sb.toString());
        }

        @Override
        public String toString() {
            return build().toString();
        }
    }
}
