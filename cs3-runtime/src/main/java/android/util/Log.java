package android.util;

import java.io.PrintWriter;
import java.io.StringWriter;

public final class Log {
    public static final int VERBOSE = 2;
    public static final int DEBUG = 3;
    public static final int INFO = 4;
    public static final int WARN = 5;
    public static final int ERROR = 6;
    public static final int ASSERT = 7;

    private Log() {}

    public static int v(String tag, String msg) { return println("V", tag, msg, null); }
    public static int v(String tag, String msg, Throwable tr) { return println("V", tag, msg, tr); }

    public static int d(String tag, String msg) { return println("D", tag, msg, null); }
    public static int d(String tag, String msg, Throwable tr) { return println("D", tag, msg, tr); }

    public static int i(String tag, String msg) { return println("I", tag, msg, null); }
    public static int i(String tag, String msg, Throwable tr) { return println("I", tag, msg, tr); }

    public static int w(String tag, String msg) { return println("W", tag, msg, null); }
    public static int w(String tag, String msg, Throwable tr) { return println("W", tag, msg, tr); }
    public static int w(String tag, Throwable tr) { return println("W", tag, "", tr); }

    public static int e(String tag, String msg) { return println("E", tag, msg, null); }
    public static int e(String tag, String msg, Throwable tr) { return println("E", tag, msg, tr); }

    public static int wtf(String tag, String msg) { return println("WTF", tag, msg, null); }
    public static int wtf(String tag, Throwable tr) { return println("WTF", tag, "", tr); }
    public static int wtf(String tag, String msg, Throwable tr) { return println("WTF", tag, msg, tr); }

    public static boolean isLoggable(String tag, int level) {
        return level >= DEBUG;
    }

    public static String getStackTraceString(Throwable tr) {
        if (tr == null) return "";
        StringWriter sw = new StringWriter();
        PrintWriter pw = new PrintWriter(sw);
        tr.printStackTrace(pw);
        pw.flush();
        return sw.toString();
    }

    private static int println(String level, String tag, String msg, Throwable tr) {
        StringBuilder sb = new StringBuilder();
        sb.append('[').append(level).append('/').append(tag == null ? "" : tag).append("] ");
        if (msg != null) sb.append(msg);
        if (tr != null) {
            sb.append('\n').append(getStackTraceString(tr));
        }
        String line = sb.toString();
        System.err.println(line);
        return line.length();
    }
}
