package android.os;

public final class Looper {
    private static final Looper MAIN_LOOPER = new Looper();
    private static final ThreadLocal<Looper> THREAD_LOOPER = ThreadLocal.withInitial(() -> MAIN_LOOPER);

    private Looper() {}

    public static Looper getMainLooper() {
        return MAIN_LOOPER;
    }

    public static Looper myLooper() {
        return THREAD_LOOPER.get();
    }

    public static void prepare() {}
    public static void loop() {}

    public Thread getThread() {
        return Thread.currentThread();
    }
}
