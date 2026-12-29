package ae.network;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.content.Intent;
import android.os.Looper;

import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.JavaOnlyArray;
import com.facebook.react.bridge.JavaOnlyMap;
import com.facebook.react.bridge.ReactApplicationContext;
import com.google.android.gms.wallet.PaymentData;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowActivity;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import kotlin.Unit;
import kotlin.jvm.functions.Function1;
import kotlin.jvm.functions.Function2;
import payment.sdk.android.cardpayment.CardPaymentData;
import payment.sdk.android.core.TransactionServiceHttpAdapter;

/**
 * Runs the bridge against the real payment SDK. Android records the pages it opens instead of
 * showing them, and the tests deliver their results.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 33)
public class NiSdkModuleTest {

    // Refuses connections, so gateway calls fail without leaving the machine.
    private static final String GATEWAY = "https://127.0.0.1:1";

    private static final List<Object> SUCCESS = Collections.singletonList("Success");
    private static final List<Object> FAILED = Collections.singletonList("Failed");
    private static final List<Object> ABORTED = Collections.singletonList("Aborted");
    private static final List<Object> BUSY =
            Arrays.asList("Busy", "Another payment is already in progress");

    private ActivityController<Activity> host;
    private ReactApplicationContext context;
    private NiSdkModule module;

    @Before
    public void setUp() {
        host = Robolectric.buildActivity(Activity.class).setup();
        context = new ReactApplicationContext(RuntimeEnvironment.getApplication());
        module = new NiSdkModule(context);
        context.onHostResume(host.get());
    }

    /** Records every call, so a callback invoked twice is visible. */
    private static final class Result implements Callback {
        final List<List<Object>> calls = Collections.synchronizedList(new ArrayList<>());

        @Override
        public void invoke(Object... args) {
            calls.add(Arrays.asList(args));
        }

        void assertPending() {
            assertEquals(Collections.emptyList(), calls);
        }

        void assertSettledOnceWith(List<Object> expected) {
            assertEquals(Collections.singletonList(expected), calls);
        }
    }

    private static JavaOnlyMap link(String url) {
        return JavaOnlyMap.of("href", url);
    }

    private static JavaOnlyMap order() {
        return JavaOnlyMap.of(
                "outletId", "outlet", "reference", "order",
                "amount", JavaOnlyMap.of("currencyCode", "AED", "value", 100),
                "_links", JavaOnlyMap.of(
                        "payment", link(GATEWAY + "/?code=auth-code"),
                        "payment-authorization", link(GATEWAY + "/authorize")),
                "paymentMethods", JavaOnlyMap.of(
                        "card", JavaOnlyArray.of("VISA"), "wallet", JavaOnlyArray.of("SAMSUNG_PAY")),
                "_embedded", JavaOnlyMap.of("payment", JavaOnlyArray.of(JavaOnlyMap.of(
                        "_links", JavaOnlyMap.of("payment:samsung_pay", link(GATEWAY + "/samsung"))))));
    }

    private static JavaOnlyMap threeDSResponse() {
        return JavaOnlyMap.of(
                "orderReference", "order", "authenticationCode", "auth-code",
                "outletId", "outlet", "reference", "payment",
                "_links", JavaOnlyMap.of(
                        "self", link(GATEWAY + "/self"),
                        "cnp:3ds2-authentication", link(GATEWAY + "/authentication"),
                        "cnp:3ds2-challenge-response", link(GATEWAY + "/challenge")));
    }

    private static JavaOnlyMap threeDSTwoResponse() {
        JavaOnlyMap response = threeDSResponse();
        response.putMap("3ds2", JavaOnlyMap.of(
                "messageVersion", "2.2.0", "threeDSMethodURL", GATEWAY + "/method",
                "threeDSServerTransID", "transaction", "directoryServerID", "directory"));
        return response;
    }

    private static JavaOnlyMap googlePayConfig() {
        return JavaOnlyMap.of("merchantName", "Merchant", "gateway", "gateway", "gatewayMerchantId", "id");
    }

    private static JavaOnlyMap googlePayOrder() {
        return JavaOnlyMap.of("amount", "1.00", "currencyCode", "AED");
    }

    private static Intent cardResult(int status) {
        return new Intent().putExtra("data", new CardPaymentData(status, null));
    }

    private static void runMainLooper() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    private static void waitFor(Result result) throws InterruptedException {
        for (int i = 0; i < 500 && result.calls.isEmpty(); i++) {
            Thread.sleep(10);
            runMainLooper();
        }
    }

    /** The request code of the page the SDK just opened. */
    private int openedPage() {
        runMainLooper();
        ShadowActivity.IntentForResult page = shadowOf(host.get()).getNextStartedActivityForResult();
        assertNotNull("no payment page was opened", page);
        return page.requestCode;
    }

    private void assertNoPageOpened() {
        runMainLooper();
        assertNull(shadowOf(host.get()).getNextStartedActivityForResult());
    }

    private void deliver(int requestCode, int resultCode, Intent data) {
        context.onActivityResult(host.get(), requestCode, resultCode, data);
    }

    private Result payByCard() {
        Result result = new Result();
        module.initiateCardPaymentUI(order(), result);
        return result;
    }

    private void assertNextPaymentSucceeds() {
        Result next = payByCard();
        deliver(openedPage(), Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_PURCHASED));
        next.assertSettledOnceWith(SUCCESS);
    }

    @Test
    public void overlappingRequestsAreBusyForEveryMethodAndLeaveTheActivePaymentAlone() {
        Result active = payByCard();
        int page = openedPage();

        Result card = payByCard();
        Result threeDS = new Result();
        module.executeThreeDSTwo(threeDSResponse(), threeDS);
        Result googlePay = new Result();
        module.initiateGooglePay(googlePayConfig(), googlePayOrder(), googlePay);
        Result samsungPay = new Result();
        module.initiateSamsungPay(order(), "Merchant", "service", samsungPay);

        for (Result refused : Arrays.asList(card, threeDS, googlePay, samsungPay)) {
            refused.assertSettledOnceWith(BUSY);
        }
        assertNoPageOpened();
        active.assertPending();

        deliver(page, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        active.assertSettledOnceWith(SUCCESS);
        card.assertSettledOnceWith(BUSY);
        assertNextPaymentSucceeds();
    }

    @Test
    public void lateAndDuplicateResultsNeverSettleALaterAttempt() {
        Result first = payByCard();
        int firstPage = openedPage();
        deliver(firstPage, Activity.RESULT_CANCELED, null);
        first.assertSettledOnceWith(ABORTED);

        Result second = payByCard();
        int secondPage = openedPage();
        assertNotEquals(firstPage, secondPage);
        deliver(firstPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        second.assertPending();

        deliver(secondPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_FAILED));
        deliver(secondPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        second.assertSettledOnceWith(FAILED);
        first.assertSettledOnceWith(ABORTED);
    }

    @Test
    public void aResultFromBeforeAJsReloadDoesNotMatchTheNewModule() {
        payByCard();
        int oldPage = openedPage();

        context = new ReactApplicationContext(RuntimeEnvironment.getApplication());
        module = new NiSdkModule(context);
        context.onHostResume(host.get());
        Result current = payByCard();
        openedPage();

        deliver(oldPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        current.assertPending();
    }

    @Test
    public void unrecognisedPageResultsFailAndReleaseTheSlot() {
        Result unknownCode = payByCard();
        deliver(openedPage(), 42, null);
        unknownCode.assertSettledOnceWith(FAILED);

        Result noData = payByCard();
        deliver(openedPage(), Activity.RESULT_OK, null);
        noData.assertSettledOnceWith(FAILED);
        assertNextPaymentSucceeds();
    }

    @Test
    public void launchFailuresFailAndReleaseTheSlot() {
        Result badOrder = new Result();
        module.initiateCardPaymentUI(new JavaOnlyMap(), badOrder);
        runMainLooper();
        badOrder.assertSettledOnceWith(FAILED);

        Result badGooglePay = new Result();
        module.initiateGooglePay(null, googlePayOrder(), badGooglePay);
        runMainLooper();
        badGooglePay.assertSettledOnceWith(
                Arrays.asList("Failed", "Configuration or order details are missing"));

        context.onHostPause();
        context.onHostDestroy();
        Result noActivity = payByCard();
        runMainLooper();
        noActivity.assertSettledOnceWith(FAILED);

        context.onHostResume(host.get());
        assertNextPaymentSucceeds();
    }

    @Test
    public void threeDSResultSettlesItsOwnAttempt() {
        Result result = new Result();
        module.executeThreeDSTwo(threeDSResponse(), result);
        deliver(openedPage(), Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_AUTHORIZED));
        result.assertSettledOnceWith(SUCCESS);
        assertNextPaymentSucceeds();
    }

    @Test
    public void threeDSThatNeverOpensIsReleasedAfterTheLaunchTimeout() {
        Result result = new Result();
        module.executeThreeDSTwo(threeDSTwoResponse(), result);
        assertNoPageOpened();
        shadowOf(Looper.getMainLooper()).idleFor(
                Duration.ofMillis(NiSdkModule.THREE_DS_LAUNCH_TIMEOUT_MS - 1000));
        result.assertPending();

        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2));
        result.assertSettledOnceWith(FAILED);
        assertNextPaymentSucceeds();
    }

    /** Holds the SDK's request for a payment token until the test answers it. */
    @Implements(TransactionServiceHttpAdapter.class)
    public static class SlowGateway {
        static Function2<? super List<String>, ? super String, Unit> answer;

        @Implementation
        protected void getAuthTokenFromCode(String url, String code,
                Function2<? super List<String>, ? super String, Unit> success,
                Function1<? super Exception, Unit> error) {
            answer = success;
        }

        static void answerNow() {
            answer.invoke(Collections.singletonList("payment-token=dummy"), GATEWAY + "/order");
        }
    }

    @Test
    @Config(shadows = SlowGateway.class, instrumentedPackages = "payment.sdk.android")
    public void threeDSOpensItsPageOnceTheGatewayAnswers() {
        Result result = new Result();
        module.executeThreeDSTwo(threeDSTwoResponse(), result);
        assertNoPageOpened();
        SlowGateway.answerNow();
        deliver(openedPage(), Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        result.assertSettledOnceWith(SUCCESS);
    }

    @Test
    @Config(shadows = SlowGateway.class, instrumentedPackages = "payment.sdk.android")
    public void aTimedOutThreeDSPageNeverOpensOverALaterPayment() {
        Result timedOut = new Result();
        module.executeThreeDSTwo(threeDSTwoResponse(), timedOut);
        shadowOf(Looper.getMainLooper()).idleFor(
                Duration.ofMillis(NiSdkModule.THREE_DS_LAUNCH_TIMEOUT_MS + 1000));
        timedOut.assertSettledOnceWith(FAILED);

        Result next = payByCard();
        int nextPage = openedPage();
        SlowGateway.answerNow();
        assertNoPageOpened();
        next.assertPending();

        deliver(nextPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_PURCHASED));
        next.assertSettledOnceWith(SUCCESS);
        timedOut.assertSettledOnceWith(FAILED);
    }

    private static JavaOnlyMap invalidThreeDSTwoResponse() {
        JavaOnlyMap response = threeDSTwoResponse();
        response.putMap("_links", JavaOnlyMap.of(
                "cnp:3ds2-authentication", link("http://127.0.0.1/authentication"),
                "cnp:3ds2-challenge-response", link(GATEWAY + "/challenge")));
        return response;
    }

    private static final List<Object> INVALID_LINK = Arrays.asList(
            "Failed", "Missing or invalid payment response link: cnp:3ds2-authentication");

    @Test
    public void anInvalidLinkSettlesOnlyItsOwnAttemptAndReleasesTheSlot() {
        Result invalid = new Result();
        module.executeThreeDSTwo(invalidThreeDSTwoResponse(), invalid);
        int invalidRequestCode = module.paymentSlot.getActive().requestCode;
        runMainLooper();
        invalid.assertSettledOnceWith(INVALID_LINK);
        assertNull(module.paymentSlot.getActive());
        assertNoPageOpened();

        Result next = payByCard();
        int nextPage = openedPage();
        deliver(invalidRequestCode, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        shadowOf(Looper.getMainLooper()).idleFor(
                Duration.ofMillis(NiSdkModule.THREE_DS_LAUNCH_TIMEOUT_MS * 2));
        next.assertPending();

        deliver(nextPage, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_PURCHASED));
        next.assertSettledOnceWith(SUCCESS);
        invalid.assertSettledOnceWith(INVALID_LINK);
    }

    @Test
    public void anInvalidLinkDuringAnotherPaymentIsBusyAndLeavesThatPaymentAlone() {
        Result active = payByCard();
        int page = openedPage();
        Result invalid = new Result();
        module.executeThreeDSTwo(invalidThreeDSTwoResponse(), invalid);
        runMainLooper();
        invalid.assertSettledOnceWith(BUSY);
        active.assertPending();
        deliver(page, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        active.assertSettledOnceWith(SUCCESS);
    }

    @Test
    public void anOpenThreeDSPageIsNotTimedOut() {
        Result result = new Result();
        module.executeThreeDSTwo(threeDSResponse(), result);
        int page = openedPage();
        context.onHostPause();
        shadowOf(Looper.getMainLooper()).idleFor(
                Duration.ofMillis(NiSdkModule.THREE_DS_LAUNCH_TIMEOUT_MS * 2));
        result.assertPending();

        deliver(page, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_CAPTURED));
        context.onHostResume(host.get());
        result.assertSettledOnceWith(SUCCESS);
    }

    @Test
    public void googlePayReportsItsTokenAndCancellation() {
        Result paid = new Result();
        module.initiateGooglePay(googlePayConfig(), googlePayOrder(), paid);
        runMainLooper();
        Intent data = new Intent();
        PaymentData.fromJson("{\"paymentMethodData\":{\"tokenizationData\":{\"token\":\"dummy\"}}}")
                .putIntoIntent(data);
        int requestCode = module.paymentSlot.getActive().requestCode;
        deliver(requestCode, Activity.RESULT_OK, data);
        deliver(requestCode, Activity.RESULT_OK, data);
        paid.assertSettledOnceWith(Arrays.asList("Success", "dummy"));

        Result cancelled = new Result();
        module.initiateGooglePay(googlePayConfig(), googlePayOrder(), cancelled);
        runMainLooper();
        deliver(module.paymentSlot.getActive().requestCode, Activity.RESULT_CANCELED, null);
        cancelled.assertSettledOnceWith(Arrays.asList("Aborted", "User cancelled"));
    }

    @Test
    public void samsungPayFailureSettlesItsOwnAttempt() throws InterruptedException {
        Result result = new Result();
        module.initiateSamsungPay(order(), "Merchant", "service", result);
        payByCard().assertSettledOnceWith(BUSY);
        waitFor(result);
        result.assertSettledOnceWith(Arrays.asList("Failed", "Could not authorize payment"));
        assertNextPaymentSucceeds();
    }

    @Test
    public void aFinishedHostReleasesTheSlotButARecreatedOneStillGetsItsResult() {
        Result recreated = payByCard();
        int page = openedPage();
        context.onHostPause();
        context.onHostDestroy();
        recreated.assertPending();
        context.onHostResume(host.get());
        deliver(page, Activity.RESULT_OK, cardResult(CardPaymentData.STATUS_PAYMENT_PURCHASED));
        recreated.assertSettledOnceWith(SUCCESS);

        Result finished = payByCard();
        openedPage();
        host.get().finish();
        context.onHostPause();
        context.onHostDestroy();
        finished.assertSettledOnceWith(FAILED);
    }

    @Test
    public void concurrentRequestsReserveTheSlotOnceAndConcurrentResultsSettleOnce() throws Exception {
        int threads = 16;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            for (int round = 0; round < 200; round++) {
                PaymentSlot slot = new PaymentSlot();
                Result result = new Result();
                List<PaymentSlot.Attempt> reserved = Collections.synchronizedList(new ArrayList<>());
                CountDownLatch start = new CountDownLatch(1);
                CountDownLatch requested = new CountDownLatch(threads);
                CountDownLatch done = new CountDownLatch(threads);
                for (int i = 0; i < threads; i++) {
                    pool.execute(() -> {
                        try {
                            start.await();
                            PaymentSlot.Attempt attempt = slot.reserve(PaymentSlot.Type.CARD, result);
                            if (attempt != null) {
                                reserved.add(attempt);
                            }
                            requested.countDown();
                            requested.await();
                            reserved.get(0).settle("Success");
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        } finally {
                            done.countDown();
                        }
                    });
                }
                start.countDown();
                assertEquals(true, done.await(10, TimeUnit.SECONDS));
                assertEquals(1, reserved.size());
                assertEquals(threads - 1, Collections.frequency(result.calls, BUSY));
                assertEquals(1, Collections.frequency(result.calls, SUCCESS));
            }
        } finally {
            pool.shutdownNow();
        }
    }
}
