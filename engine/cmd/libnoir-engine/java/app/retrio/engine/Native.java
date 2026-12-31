package app.retrio.engine;

/** The engine. Never call it from the main thread: a stop may take five seconds. */
public final class Native {
    private Native() {}

    /** JSON: address, or error. An error that the engine is already running means that its stop isn't done yet. */
    public static native String start(String settings);

    public static native void stop();

    /** Why the engine ended by itself or did not stop in time. Null if nothing is wrong. */
    public static native String failed();
}
