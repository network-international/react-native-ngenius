package ae.network;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.os.Looper;

import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.JavaOnlyMap;
import com.facebook.react.bridge.ReactApplicationContext;
import com.google.gson.Gson;
import com.google.gson.JsonObject;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import payment.sdk.android.PaymentClient;
import payment.sdk.android.core.PaymentResponse;

/** Calls the bridge as JS does, with the payment SDK's 3DS entry point replaced by a recorder. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 33, shadows = ThreeDSTwoLinksTest.RecordingPaymentClient.class,
        instrumentedPackages = "payment.sdk.android")
public class ThreeDSTwoLinksTest {

    private static final String SELF = "self";
    private static final String PAYMENT = "payment";
    private static final String PAYMENT_AUTHORIZATION = "payment-authorization";
    private static final String AUTHENTICATION = "cnp:3ds2-authentication";
    private static final String CHALLENGE_RESPONSE = "cnp:3ds2-challenge-response";

    @Implements(PaymentClient.class)
    public static class RecordingPaymentClient {
        static final List<PaymentResponse> launched = new ArrayList<>();

        @Implementation
        protected void executeThreeDS(PaymentResponse paymentResponse, int requestCode) {
            launched.add(paymentResponse);
        }
    }

    private final List<List<Object>> results = new ArrayList<>();
    private final Callback callback = args -> results.add(Arrays.asList(args));
    private NiSdkModule module;

    @Before
    public void setUp() {
        RecordingPaymentClient.launched.clear();
        ReactApplicationContext context = new ReactApplicationContext(RuntimeEnvironment.getApplication());
        module = new NiSdkModule(context);
        context.onHostResume(Robolectric.buildActivity(Activity.class).setup().get());
    }

    private static String url(String name) {
        return "https://gateway.example.invalid/" + name;
    }

    private static JavaOnlyMap link(Object href) {
        return JavaOnlyMap.of("href", href);
    }

    /** Links whose URL ends with their relation, so a URL taken from the wrong one is visible. */
    private static JavaOnlyMap links(String... relations) {
        JavaOnlyMap links = new JavaOnlyMap();
        for (String relation : relations) {
            links.putMap(relation, link(url(relation)));
        }
        return links;
    }

    private static JavaOnlyMap allLinks() {
        return links(SELF, PAYMENT, PAYMENT_AUTHORIZATION, AUTHENTICATION, CHALLENGE_RESPONSE);
    }

    private static JavaOnlyMap responseWith(Object links) {
        return JavaOnlyMap.of(
                "orderReference", "order", "authenticationCode", "code",
                "outletId", "outlet", "reference", "payment",
                "_links", links,
                "3ds2", JavaOnlyMap.of(
                        "messageVersion", "2.2.0", "threeDSMethodURL", url("method"),
                        "threeDSServerTransID", "transaction", "directoryServerID", "directory"));
    }

    private PaymentResponse launch(JavaOnlyMap response) {
        module.executeThreeDSTwo(response, callback);
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("callback before the SDK finished", Collections.emptyList(), results);
        assertEquals(1, RecordingPaymentClient.launched.size());
        return RecordingPaymentClient.launched.get(0);
    }

    private void assertRejected(JavaOnlyMap response, String relation) {
        results.clear();
        module.executeThreeDSTwo(response, callback);
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue("SDK must not start", RecordingPaymentClient.launched.isEmpty());
        assertEquals(Collections.singletonList(Arrays.<Object>asList(
                "Failed", "Missing or invalid payment response link: " + relation)), results);
    }

    private static String href(PaymentResponse.Href href) {
        return href == null ? null : href.getHref();
    }

    private static List<String> urls(PaymentResponse response) {
        PaymentResponse.Links links = response.getLinks();
        return Arrays.asList(
                href(links.getPaymentUrl()),
                href(links.getPaymentAuthorizationUrl()),
                href(links.getThreeDSAuthenticationsUrl()),
                href(links.getThreeDSChallengeResponseUrl()));
    }

    @Test
    public void eachUrlComesFromItsOwnRelation() {
        assertEquals(
                Arrays.asList(url(PAYMENT), url(PAYMENT_AUTHORIZATION),
                        url(AUTHENTICATION), url(CHALLENGE_RESPONSE)),
                urls(launch(responseWith(allLinks()))));
    }

    @Test
    public void linksMatchTheSdksOwnParsingOfTheSameResponse() {
        JsonObject links = new JsonObject();
        for (String relation : allLinks().toHashMap().keySet()) {
            JsonObject link = new JsonObject();
            link.addProperty("href", url(relation));
            links.add(relation, link);
        }
        JsonObject response = new JsonObject();
        response.add("_links", links);

        PaymentResponse parsedBySdk = new Gson().fromJson(response, PaymentResponse.class);
        assertEquals(urls(parsedBySdk), urls(launch(responseWith(allLinks()))));
    }

    /** The gateway's 3DS2 payment response has `self` but no payment or authorization link. */
    @Test
    public void absentOptionalLinksStayEmptyInsteadOfUsingSelf() {
        assertEquals(
                Arrays.asList(null, null, url(AUTHENTICATION), url(CHALLENGE_RESPONSE)),
                urls(launch(responseWith(links(SELF, AUTHENTICATION, CHALLENGE_RESPONSE)))));
    }

    @Test
    public void absentOptionalFieldsDoNotBlockTheFlow() {
        JavaOnlyMap response = responseWith(allLinks());
        response.putMap("3ds2", JavaOnlyMap.of("messageVersion", "2.2.0", "directoryServerID", "directory"));

        PaymentResponse launched = launch(response);
        assertNull(launched.getThreeDSTwo().getThreeDSMethodURL());
        assertNull(launched.getThreeDSTwo().getThreeDSServerTransID());
    }

    @Test
    public void missingRequiredLinkIsReportedWithoutStartingTheSdk() {
        assertRejected(
                responseWith(links(SELF, PAYMENT, PAYMENT_AUTHORIZATION, CHALLENGE_RESPONSE)), AUTHENTICATION);
        assertRejected(
                responseWith(links(SELF, PAYMENT, PAYMENT_AUTHORIZATION, AUTHENTICATION)), CHALLENGE_RESPONSE);
    }

    @Test
    public void missingLinksObjectIsReportedWithoutStartingTheSdk() {
        assertRejected(responseWith(null), AUTHENTICATION);
        assertRejected(responseWith("not an object"), AUTHENTICATION);
    }

    @Test
    public void invalidRequiredLinkIsReportedWithoutStartingTheSdk() {
        List<Object> invalid = Arrays.asList(
                null, "not a link", new JavaOnlyMap(), link(null), link(42), link(""), link("/relative"),
                link("https://"), link("https://bad host/"), link("http://gateway.example.invalid/x"));
        for (String relation : Arrays.asList(AUTHENTICATION, CHALLENGE_RESPONSE)) {
            for (Object value : invalid) {
                assertRejected(responseWith(JavaOnlyMap.of(
                        AUTHENTICATION, relation.equals(AUTHENTICATION) ? value : link(url(AUTHENTICATION)),
                        CHALLENGE_RESPONSE, relation.equals(CHALLENGE_RESPONSE) ? value : link(url(CHALLENGE_RESPONSE)))),
                        relation);
            }
        }
    }
}
