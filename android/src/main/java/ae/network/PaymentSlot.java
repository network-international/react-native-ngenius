package ae.network;

import android.os.SystemClock;

import com.facebook.react.bridge.Callback;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * The one payment this bridge can have in progress. Every payment method takes over the host
 * activity, so they all share this slot: a request made while it is taken is reported to JS as
 * busy and never reaches the native SDK.
 *
 * Attempts are reserved on the native modules thread and settled on the UI thread or on a wallet
 * SDK thread, so all access to the active attempt is synchronized.
 */
final class PaymentSlot {

    enum Type { CARD, THREE_DS_TWO, GOOGLE_PAY, SAMSUNG_PAY }

    static final String STATUS_BUSY = "Busy";
    static final String BUSY_MESSAGE = "Another payment is already in progress";

    // Activity request codes must fit in 16 bits. The range is only there to tell attempts apart.
    private static final int FIRST_REQUEST_CODE = 0x6E00;
    private static final int REQUEST_CODE_MASK = 0x1FF;

    // Shared by the whole process: a payment page can outlive a JS reload, and its result must not
    // match an attempt started by the module instance that replaced this one.
    private static final AtomicInteger attemptCount = new AtomicInteger();

    private Attempt active;

    /** Reserves the slot, or reports busy to {@code callback} and returns null if it is taken. */
    Attempt reserve(Type type, Callback callback) {
        synchronized (this) {
            if (active == null) {
                active = new Attempt(type, callback);
                return active;
            }
        }
        callback.invoke(STATUS_BUSY, BUSY_MESSAGE);
        return null;
    }

    synchronized Attempt getActive() {
        return active;
    }

    /** The active attempt if it launched with this request code; null for a stale or foreign one. */
    synchronized Attempt findByRequestCode(int requestCode) {
        return active != null && active.requestCode == requestCode ? active : null;
    }

    final class Attempt {
        final Type type;
        /** Unique to this attempt, so an activity result identifies the attempt, not just its type. */
        final int requestCode;
        final long startedAt = SystemClock.uptimeMillis();
        private final Callback callback;

        private Attempt(Type type, Callback callback) {
            this.type = type;
            this.callback = callback;
            this.requestCode = FIRST_REQUEST_CODE + (attemptCount.getAndIncrement() & REQUEST_CODE_MASK);
        }

        boolean isActive() {
            return getActive() == this;
        }

        /** Releases the slot and reports the result to JS. Does nothing after the first call. */
        void settle(Object... result) {
            synchronized (PaymentSlot.this) {
                if (active != this) {
                    return;
                }
                active = null;
            }
            callback.invoke(result);
        }
    }
}
