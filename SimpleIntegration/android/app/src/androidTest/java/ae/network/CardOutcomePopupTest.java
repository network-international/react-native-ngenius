package ae.network;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.app.Instrumentation;
import android.content.ComponentName;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.WritableMap;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public final class CardOutcomePopupTest {
    private static volatile int fixtureStatus;
    private Instrumentation instrumentation;
    private Activity activity;
    private Object card;
    private final List<Object[]> results = new CopyOnWriteArrayList<>();

    @BeforeClass public static void localNativeTransport() {
        // Only this instrumentation process replaces transport. Production code
        // still constructs the HTTPS request and never receives a test hook.
        URL.setURLStreamHandlerFactory(protocol -> !"https".equals(protocol) ? null : new URLStreamHandler() {
            @Override protected URLConnection openConnection(URL url) throws IOException {
                if (!"popup.test".equals(url.getHost())) throw new IOException("Fixture host required");
                return new HttpURLConnection(url) {
                    private final ByteArrayOutputStream body = new ByteArrayOutputStream();
                    @Override public void connect() {}
                    @Override public void disconnect() { body.reset(); }
                    @Override public boolean usingProxy() { return false; }
                    @Override public OutputStream getOutputStream() { return body; }
                    @Override public int getResponseCode() { return fixtureStatus; }
                    @Override public InputStream getInputStream() {
                        String json = "{\"advisedTokens\":[{\"tokenRef\":\"fixture-card\",\"type\":\"CARD\",\"status\":\"VERIFIED\","
                            + "\"cardDetails\":{\"scheme\":\"VISA\",\"last4\":\"1111\",\"pan\":\"private\"},\"cvv\":\"private\"}]}";
                        return new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8));
                    }
                };
            }
        });
    }

    @Before public void start() {
        instrumentation = InstrumentationRegistry.getInstrumentation();
        Intent intent = new Intent().setComponent(new ComponentName(instrumentation.getTargetContext(), "com.simpleintegration.NativeCardCheckActivity"));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity = instrumentation.startActivitySync(intent);
        instrumentation.waitForIdleSync();
    }
    @After public void stop() {
        onMain(() -> { if (card != null) invoke("cancel"); activity.finish(); });
    }
    private interface Checked { void run() throws Exception; }
    private void onMain(Checked action) {
        instrumentation.runOnMainSync(() -> {
            try { action.run(); } catch (Exception error) { throw new RuntimeException(error); }
        });
    }
    private Object field(String name) throws Exception {
        Field field = card.getClass().getDeclaredField(name); field.setAccessible(true); return field.get(card);
    }
    private void invoke(String name) throws Exception {
        Method method = card.getClass().getDeclaredMethod(name); method.setAccessible(true); method.invoke(card);
    }
    private AlertDialog popup() throws Exception {
        try { return (AlertDialog) field("outcomePopup"); } catch (NoSuchFieldException missing) { return null; }
    }
    private void startCard(int status) {
        fixtureStatus = status;
        onMain(() -> {
            JSONObject labels = new JSONObject()
                .put("cardAlreadySavedTitle", "Card already saved")
                .put("cardAlreadySavedMessage", "This card is already saved. Continue with this card.")
                .put("cardAttemptsExhaustedTitle", "Card attempt limit reached")
                .put("cardAttemptsExhaustedMessage", "You cannot add another card in this session. Choose a saved payment method or restart checkout.")
                .put("acknowledge", "OK");
            JSONObject config = new JSONObject().put("requestId", "popup-check").put("labels", labels).put("maskPaymentInfo", true);
            Constructor<?> constructor = Class.forName("ae.network.TokenizationCard").getDeclaredConstructor(Activity.class, JSONObject.class, Callback.class, Callback.class);
            constructor.setAccessible(true);
            card = constructor.newInstance(activity, config, (Callback) ready -> {
                try {
                    assertEquals(1, ready.length);
                    assertEquals("popup-check", ready[0]);
                    Method submit = card.getClass().getDeclaredMethod("submit", JSONObject.class); submit.setAccessible(true);
                    submit.invoke(card, new JSONObject().put("url", "https://popup.test/api/outlets/outlet/payment-tokenization-sessions/session-1/cards")
                        .put("sessionRef", "session-1").put("accessToken", "fixture-access").put("consentData", new JSONObject().put("status", "NOT_COLLECTED")));
                } catch (Exception error) { throw new RuntimeException(error); }
            }, (Callback) args -> results.add(args.clone()));
            invoke("show");
            ((EditText) field("pan")).setText("4111111111111111");
            ((EditText) field("expiry")).setText("1299");
            ((EditText) field("cvv")).setText("123");
            ((EditText) field("name")).setText("QA Test");
            ((Button) field("submit")).performClick();
        });
    }
    private void waitForPopup() throws Exception {
        long deadline = System.currentTimeMillis() + 8000;
        while (System.currentTimeMillis() < deadline) {
            final boolean[] ready = {false};
            onMain(() -> { AlertDialog current = popup(); ready[0] = current != null && current.isShowing(); });
            if (ready[0]) return;
            Thread.sleep(50);
        }
        fail("The native outcome popup was not shown");
    }
    private void waitForResult() throws Exception {
        long deadline = System.currentTimeMillis() + 8000;
        while (results.isEmpty() && System.currentTimeMillis() < deadline) Thread.sleep(50);
        assertEquals(1, results.size());
    }
    private void assertCleared() throws Exception {
        for (String name : new String[]{"pan", "cvv", "expiry", "name"}) assertEquals(0, ((EditText) field(name)).length());
        assertNull(field("card"));
    }
    private boolean hasText(View view, String text) {
        if (view instanceof TextView && text.contentEquals(((TextView) view).getText())) return true;
        if (view instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) view).getChildCount(); i++) if (hasText(((ViewGroup) view).getChildAt(i), text)) return true;
        return false;
    }
    private void savePopup(String name) throws Exception {
        View view = popup().getWindow().getDecorView();
        Bitmap image = Bitmap.createBitmap(view.getWidth(), view.getHeight(), Bitmap.Config.ARGB_8888);
        view.draw(new Canvas(image));
        File directory = new File(instrumentation.getTargetContext().getFilesDir(), "popup-evidence"); directory.mkdirs();
        try (FileOutputStream output = new FileOutputStream(new File(directory, name))) { image.compress(Bitmap.CompressFormat.PNG, 100, output); }
        image.recycle();
    }

    @Test public void existing200WaitsForAcknowledgementAndFiltersBridgeData() throws Exception {
        startCard(200); waitForPopup();
        onMain(() -> {
            assertTrue(results.isEmpty()); assertCleared();
            assertTrue(hasText(popup().getWindow().getDecorView(), "Card already saved"));
            savePopup("android-card-already-saved.png");
            popup().getButton(DialogInterface.BUTTON_POSITIVE).performClick();
        });
        waitForResult();
        assertEquals("Response", results.get(0)[0]);
        Map<String, Object> response = ((WritableMap) results.get(0)[1]).toHashMap();
        assertEquals(true, response.get("alreadyTokenized"));
        assertFalse(response.toString().contains("private"));
        onMain(() -> { assertFalse(((Dialog) field("dialog")).isShowing()); });
    }
    @Test public void new201CompletesWithoutDuplicatePopup() throws Exception {
        startCard(201); waitForResult();
        assertEquals("Response", results.get(0)[0]);
        onMain(() -> { assertNull(popup()); assertCleared(); });
        assertFalse(((WritableMap) results.get(0)[1]).toHashMap().containsKey("alreadyTokenized"));
    }
    @Test public void exhausted409WaitsThenReturnsSafeLimitDetails() throws Exception {
        startCard(409); waitForPopup();
        onMain(() -> {
            assertTrue(results.isEmpty()); assertCleared();
            assertTrue(hasText(popup().getWindow().getDecorView(), "Card attempt limit reached"));
            savePopup("android-card-attempt-limit.png");
            popup().getButton(DialogInterface.BUTTON_POSITIVE).performClick();
        });
        waitForResult();
        assertEquals("Failed", results.get(0)[0]);
        Map<String, Object> response = ((WritableMap) results.get(0)[1]).toHashMap();
        assertEquals(2, response.size()); assertEquals(409.0, response.get("httpStatus"));
        assertEquals("CARD_ATTEMPTS_EXHAUSTED", response.get("code"));
    }
    @Test public void recoverable422DoesNotShowTheLimitPopup() throws Exception {
        startCard(422); waitForResult();
        assertEquals("Failed", results.get(0)[0]);
        onMain(() -> { assertNull(popup()); assertCleared(); });
    }
    @Test public void cancellingDuringTheNoticeEmitsOnlyOneResult() throws Exception {
        startCard(200); waitForPopup();
        onMain(() -> { invoke("cancel"); invoke("cancel"); });
        waitForResult();
        assertEquals("Aborted", results.get(0)[0]);
        onMain(() -> { assertNull(popup()); assertCleared(); });
    }
}
