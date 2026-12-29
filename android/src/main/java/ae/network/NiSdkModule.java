package ae.network;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.BaseActivityEventListener;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.common.LifecycleState;

import org.jetbrains.annotations.NotNull;

import java.util.List;
import java.util.Objects;

import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.wallet.AutoResolveHelper;
import com.google.android.gms.wallet.IsReadyToPayRequest;
import com.google.android.gms.wallet.PaymentData;
import com.google.android.gms.wallet.PaymentDataRequest;
import com.google.android.gms.wallet.PaymentsClient;
import com.google.android.gms.wallet.Wallet;
import com.google.android.gms.wallet.WalletConstants;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import payment.sdk.android.PaymentClient;
import payment.sdk.android.SDKConfig;
import payment.sdk.android.core.Order;
import payment.sdk.android.cardpayment.CardPaymentData;
import payment.sdk.android.cardpayment.CardPaymentRequest;
import payment.sdk.android.core.PaymentResponse;
import payment.sdk.android.samsungpay.SamsungPayResponse;

public class NiSdkModule extends ReactContextBaseJavaModule {

    private static final String TAG = "NiSdk";

    // PaymentClient.executeThreeDS exchanges an auth code before it opens the 3DS page and only
    // prints an error if that fails, so nothing is ever reported back. Its HTTP client normally
    // gives up after 30s to connect and 30s to read, but has no overall limit, so an answer can
    // still arrive after this delay. ThreeDSHost keeps the page of such an attempt closed.
    static final long THREE_DS_LAUNCH_TIMEOUT_MS = 90_000;

    private final ReactApplicationContext reactContext;
    final PaymentSlot paymentSlot = new PaymentSlot();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private PaymentsClient paymentsClient;

    private final ActivityEventListener cardActivityEventListener = new BaseActivityEventListener() {

        @Override
        public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
            PaymentSlot.Attempt attempt = paymentSlot.findByRequestCode(requestCode);
            if (attempt == null) {
                return;
            }
            if (attempt.type == PaymentSlot.Type.CARD || attempt.type == PaymentSlot.Type.THREE_DS_TWO) {
                // This is the card payment intent
                if (resultCode == Activity.RESULT_OK && data != null) {
                    CardPaymentData cardPaymentData = CardPaymentData.getFromIntent(data);
                    switch (cardPaymentData.getCode()) {
                        case CardPaymentData.STATUS_PAYMENT_AUTHORIZED:
                        case CardPaymentData.STATUS_PAYMENT_PURCHASED:
                        case CardPaymentData.STATUS_PAYMENT_CAPTURED:
                            // Payment succeeded
                            attempt.settle("Success");
                            break;
                        case CardPaymentData.STATUS_PAYMENT_FAILED:
                        case CardPaymentData.STATUS_GENERIC_ERROR:
                        default:
                            // Unknown error
                            attempt.settle("Failed");
                            break;
                    }
                } else if (resultCode == Activity.RESULT_CANCELED) {
                    // User aborted
                    attempt.settle("Aborted");
                } else {
                    // The page closed without a recognised result
                    attempt.settle("Failed");
                }
            } else if (attempt.type == PaymentSlot.Type.GOOGLE_PAY) {
                switch (resultCode) {
                    case Activity.RESULT_OK:
                        if (data != null) {
                            PaymentData paymentData = PaymentData.getFromIntent(data);
                            if (paymentData != null) {
                                try {
                                    String paymentInfo = paymentData.toJson();
                                    if (paymentInfo != null) {
                                        JSONObject paymentJson = new JSONObject(paymentInfo);
                                        JSONObject paymentMethodData = paymentJson.getJSONObject("paymentMethodData");
                                        JSONObject tokenizationData = paymentMethodData.getJSONObject("tokenizationData");
                                        String token = tokenizationData.getString("token");
                                        attempt.settle("Success", token);
                                    } else {
                                        attempt.settle("Failed", "Empty payment data");
                                    }
                                } catch (JSONException e) {
                                    attempt.settle("Failed", "Failed to parse payment data: " + e.getMessage());
                                }
                            } else {
                                attempt.settle("Failed", "Payment data is null");
                            }
                        } else {
                            attempt.settle("Failed", "Intent data is null");
                        }
                        break;
                    case Activity.RESULT_CANCELED:
                        attempt.settle("Aborted", "User cancelled");
                        break;
                    case AutoResolveHelper.RESULT_ERROR:
                        if (data != null) {
                            com.google.android.gms.common.api.Status status = AutoResolveHelper.getStatusFromIntent(data);
                            attempt.settle("Failed", status != null ? status.getStatusMessage() : "Unknown error");
                        } else {
                            attempt.settle("Failed", "Error occurred");
                        }
                        break;
                    default:
                        attempt.settle("Failed", "Unknown result code: " + resultCode);
                        break;
                }
            }
        }
    };

    private final LifecycleEventListener hostLifecycleListener = new LifecycleEventListener() {

        @Override
        public void onHostResume() {
            // A result is delivered before the host resumes, so this only finds unopened pages.
            releaseIfThreeDSNeverOpened(paymentSlot.getActive());
        }

        @Override
        public void onHostPause() {
        }

        @Override
        public void onHostDestroy() {
            // A host that is being recreated still receives its result; a finished one never does.
            Activity host = getCurrentActivity();
            PaymentSlot.Attempt attempt = paymentSlot.getActive();
            if (attempt != null && host != null && host.isFinishing()) {
                attempt.settle("Failed");
            }
        }
    };

    public NiSdkModule(ReactApplicationContext reactContext) {
        super(reactContext);
        this.reactContext = reactContext;
        reactContext.addActivityEventListener(cardActivityEventListener);
        reactContext.addLifecycleEventListener(hostLifecycleListener);
    }

    private interface Launcher {
        void launch(Activity activity);
    }

    /** Launches a reserved attempt on the UI thread, settling it if the SDK cannot be started. */
    private void launch(PaymentSlot.Attempt attempt, Launcher launcher) {
        UiThreadUtil.runOnUiThread(() -> {
            try {
                launcher.launch(Objects.requireNonNull(getCurrentActivity(), "Activity is null"));
            } catch (RuntimeException e) {
                Log.e(TAG, "Could not start " + attempt.type + ": " + e.getClass().getSimpleName());
                attempt.settle("Failed");
            }
        });
    }

    /**
     * The activity given to the SDK for a 3DS attempt. It opens the 3DS page over the real host only
     * while the attempt is active: a page opened later would let the shopper complete a payment that
     * was already reported as failed. The SDK uses only the members overridden here.
     */
    private static final class ThreeDSHost extends Activity {
        private final Activity host;
        private final PaymentSlot.Attempt attempt;

        ThreeDSHost(Activity host, PaymentSlot.Attempt attempt) {
            this.host = host;
            this.attempt = attempt;
        }

        @Override
        public Context getApplicationContext() {
            return host.getApplicationContext();
        }

        @Override
        public String getPackageName() {
            return host.getPackageName();
        }

        @Override
        public void startActivityForResult(Intent intent, int requestCode) {
            if (attempt.isActive()) {
                host.startActivityForResult(intent, requestCode);
            }
        }
    }

    /**
     * While the 3DS page is open the host is not resumed. A resumed host with no result after the
     * launch timeout therefore means the page never opened.
     */
    private void releaseIfThreeDSNeverOpened(PaymentSlot.Attempt attempt) {
        if (attempt != null && attempt.type == PaymentSlot.Type.THREE_DS_TWO
                && SystemClock.uptimeMillis() - attempt.startedAt >= THREE_DS_LAUNCH_TIMEOUT_MS
                && reactContext.getLifecycleState() == LifecycleState.RESUMED) {
            attempt.settle("Failed");
        }
    }

    @Override
    public String getName() {
        return "NiSdk";
    }

    @ReactMethod
    public void getDeviceInfo(Callback callback) {
        try {
            String manufacturer = Build.MANUFACTURER;
            String model = Build.MODEL;
            int osVersion = Build.VERSION.SDK_INT;
            
            WritableMap deviceInfo = Arguments.createMap();
            deviceInfo.putString("manufacturer", manufacturer);
            deviceInfo.putString("model", model);
            deviceInfo.putInt("osVersion", osVersion);
            deviceInfo.putString("platform", "android");
            
            callback.invoke(deviceInfo);
        } catch (Exception e) {
            WritableMap error = Arguments.createMap();
            error.putString("error", e.getMessage());
            callback.invoke(error);
        }
    }

    @ReactMethod
    public void initiateCardPaymentUI(ReadableMap orderResponse, Callback cardPayResponseCallback) {
        PaymentSlot.Attempt attempt = paymentSlot.reserve(PaymentSlot.Type.CARD, cardPayResponseCallback);
        if (attempt == null) {
            return;
        }
        launch(attempt, activity -> {
            PaymentClient paymentClient = new PaymentClient(activity, "");
            ReadableMap links = orderResponse.getMap("_links");
            String paymentAuthorizationLink = links.getMap("payment-authorization").getString("href");
            String paymentLink = links.getMap("payment").getString("href");
            Uri uri = Uri.parse(paymentLink);
            String authCode = uri.getQueryParameter("code");

            CardPaymentRequest cardPaymentRequest = new CardPaymentRequest
                    .Builder()
                    .gatewayUrl(paymentAuthorizationLink)
                    .code(authCode)
                    .build();
            paymentClient.launchCardPayment(cardPaymentRequest, attempt.requestCode);
        });
    }

    @ReactMethod
    public void configureSDK(ReadableMap config) {
        if (config.hasKey("shouldShowOrderAmount")) {
            SDKConfig.INSTANCE.shouldShowOrderAmount(config.getBoolean("shouldShowOrderAmount"));
        }
        if (config.hasKey("shouldShowCancelAlert")) {
            SDKConfig.INSTANCE.shouldShowCancelAlert(config.getBoolean("shouldShowCancelAlert"));
        }
        if (config.hasKey("language")) {
            SDKConfig.INSTANCE.setLanguage(config.getString("language"));
        }
    }

    @ReactMethod
    public void executeThreeDSTwo(ReadableMap paymentResponseMap, Callback executeThreeDSTwoCallback) {
        PaymentSlot.Attempt attempt =
                paymentSlot.reserve(PaymentSlot.Type.THREE_DS_TWO, executeThreeDSTwoCallback);
        if (attempt == null) {
            return;
        }
        launch(attempt, activity -> {
            PaymentResponse paymentResponse;
            try {
                paymentResponse = Utils.buildPaymentResponseFromReadableMap(paymentResponseMap);
            } catch (IllegalArgumentException e) {
                attempt.settle("Failed", e.getMessage());
                return;
            }
            PaymentClient paymentClient = new PaymentClient(new ThreeDSHost(activity, attempt), "");
            paymentClient.executeThreeDS(paymentResponse, attempt.requestCode);
            mainHandler.postDelayed(() -> releaseIfThreeDSNeverOpened(attempt), THREE_DS_LAUNCH_TIMEOUT_MS);
        });
    }

    @ReactMethod
    public void initiateSamsungPay(ReadableMap orderResponse, String merchantName, String serviceId, Callback samsungPayResponseCallback) {
        PaymentSlot.Attempt attempt =
                paymentSlot.reserve(PaymentSlot.Type.SAMSUNG_PAY, samsungPayResponseCallback);
        if (attempt == null) {
            return;
        }
        launch(attempt, activity -> {
            PaymentClient paymentClient = new PaymentClient(activity, serviceId);
            Order order = Utils.constructOrderFromReadableMap(orderResponse);
            // Samsung Pay reports to the listener it was launched with, so each attempt gets its own.
            paymentClient.launchSamsungPay(order, merchantName, new SamsungPayResponse() {
                @Override
                public void onSuccess() {
                    attempt.settle("Success");
                }

                @Override
                public void onFailure(@NotNull String error) {
                    attempt.settle("Failed", error);
                }
            });
        });
    }

    @ReactMethod
    public void isSamsungPayEnabled(String serviceId, Callback isSamsungPayEnabledCallback) {
        PaymentClient paymentClient = new PaymentClient(Objects.requireNonNull(this.getCurrentActivity()), serviceId);
        paymentClient.getSupportedPaymentMethods(new PaymentClient.SupportedPaymentTypesListener() {
            @Override
            public void onReady(@NotNull List<? extends PaymentClient.PaymentType> list) {
                isSamsungPayEnabledCallback.invoke(list.contains(PaymentClient.PaymentType.SAMSUNG_PAY));
            }
        });
    }

    private PaymentsClient createPaymentsClient(int environment) {
        Wallet.WalletOptions walletOptions = new Wallet.WalletOptions.Builder()
                .setEnvironment(environment)
                .build();
        return Wallet.getPaymentsClient(this.reactContext, walletOptions);
    }

    @ReactMethod
    public void isGooglePaySupported(ReadableMap googlePayConfig, Callback callback) {
        try {
            if (googlePayConfig == null) {
                callback.invoke(false);
                return;
            }

            String environment = googlePayConfig.hasKey("environment") ? 
                    googlePayConfig.getString("environment") : "TEST";
            int walletEnvironment = "PRODUCTION".equals(environment) ? 
                    WalletConstants.ENVIRONMENT_PRODUCTION : WalletConstants.ENVIRONMENT_TEST;

            PaymentsClient paymentsClient = createPaymentsClient(walletEnvironment);

            JSONObject isReadyToPayRequestJson = new JSONObject();
            isReadyToPayRequestJson.put("apiVersion", 2);
            isReadyToPayRequestJson.put("apiVersionMinor", 0);

            JSONArray allowedPaymentMethods = new JSONArray();
            JSONObject cardPaymentMethod = new JSONObject();
            cardPaymentMethod.put("type", "CARD");
            
            JSONObject parameters = new JSONObject();
            parameters.put("allowedAuthMethods", new JSONArray().put("PAN_ONLY").put("CRYPTOGRAM_3DS"));
            parameters.put("allowedCardNetworks", new JSONArray().put("VISA").put("MASTERCARD"));
            
            cardPaymentMethod.put("parameters", parameters);
            allowedPaymentMethods.put(cardPaymentMethod);
            
            isReadyToPayRequestJson.put("allowedPaymentMethods", allowedPaymentMethods);

            IsReadyToPayRequest request = IsReadyToPayRequest.fromJson(isReadyToPayRequestJson.toString());
            
            Task<Boolean> task = paymentsClient.isReadyToPay(request);
            task.addOnCompleteListener(completedTask -> {
                try {
                    boolean result = completedTask.getResult(ApiException.class);
                    callback.invoke(result);
                } catch (ApiException exception) {
                    callback.invoke(false);
                }
            });
        } catch (Exception e) {
            callback.invoke(false);
        }
    }

    @ReactMethod
    public void initiateGooglePay(ReadableMap googlePayConfig, ReadableMap orderDetails, Callback googlePayCallback) {
        PaymentSlot.Attempt attempt = paymentSlot.reserve(PaymentSlot.Type.GOOGLE_PAY, googlePayCallback);
        if (attempt == null) {
            return;
        }
        UiThreadUtil.runOnUiThread(() -> launchGooglePay(attempt, googlePayConfig, orderDetails));
    }

    private void launchGooglePay(PaymentSlot.Attempt attempt, ReadableMap googlePayConfig, ReadableMap orderDetails) {
        try {
            if (googlePayConfig == null || orderDetails == null) {
                attempt.settle("Failed", "Configuration or order details are missing");
                return;
            }

            Activity currentActivity = this.getCurrentActivity();
            if (currentActivity == null) {
                attempt.settle("Failed", "Activity is null");
                return;
            }

            String environment = googlePayConfig.hasKey("environment") ? 
                    googlePayConfig.getString("environment") : "TEST";
            int walletEnvironment = "PRODUCTION".equals(environment) ? 
                    WalletConstants.ENVIRONMENT_PRODUCTION : WalletConstants.ENVIRONMENT_TEST;

            this.paymentsClient = createPaymentsClient(walletEnvironment);

            JSONObject paymentDataRequestJson = new JSONObject();
            paymentDataRequestJson.put("apiVersion", 2);
            paymentDataRequestJson.put("apiVersionMinor", 0);

            JSONObject transactionInfo = new JSONObject();
            transactionInfo.put("totalPriceStatus", "FINAL");
            transactionInfo.put("totalPrice", orderDetails.getString("amount"));
            transactionInfo.put("currencyCode", orderDetails.getString("currencyCode"));
            paymentDataRequestJson.put("transactionInfo", transactionInfo);

            JSONObject merchantInfo = new JSONObject();
            merchantInfo.put("merchantName", googlePayConfig.getString("merchantName"));
            if (googlePayConfig.hasKey("merchantId")) {
                merchantInfo.put("merchantId", googlePayConfig.getString("merchantId"));
            }
            if (googlePayConfig.hasKey("merchantOrigin")) {
                merchantInfo.put("merchantOrigin", googlePayConfig.getString("merchantOrigin"));
            }
            paymentDataRequestJson.put("merchantInfo", merchantInfo);

            JSONArray allowedPaymentMethods = new JSONArray();
            JSONObject cardPaymentMethod = new JSONObject();
            cardPaymentMethod.put("type", "CARD");
            
            JSONObject parameters = new JSONObject();
            JSONArray allowedAuthMethods = new JSONArray();
            allowedAuthMethods.put("PAN_ONLY");
            allowedAuthMethods.put("CRYPTOGRAM_3DS");
            parameters.put("allowedAuthMethods", allowedAuthMethods);
            
            JSONArray allowedCardNetworks = new JSONArray();
            allowedCardNetworks.put("VISA");
            allowedCardNetworks.put("MASTERCARD");
            parameters.put("allowedCardNetworks", allowedCardNetworks);
            cardPaymentMethod.put("parameters", parameters);

            JSONObject tokenizationSpecification = new JSONObject();
            tokenizationSpecification.put("type", "PAYMENT_GATEWAY");
            JSONObject tokenizationParameters = new JSONObject();
            tokenizationParameters.put("gateway", googlePayConfig.getString("gateway"));
            tokenizationParameters.put("gatewayMerchantId", googlePayConfig.getString("gatewayMerchantId"));
            tokenizationSpecification.put("parameters", tokenizationParameters);
            cardPaymentMethod.put("tokenizationSpecification", tokenizationSpecification);
            
            allowedPaymentMethods.put(cardPaymentMethod);
            paymentDataRequestJson.put("allowedPaymentMethods", allowedPaymentMethods);

            PaymentDataRequest request = PaymentDataRequest.fromJson(paymentDataRequestJson.toString());
            
            if (request != null) {
                AutoResolveHelper.resolveTask(
                    paymentsClient.loadPaymentData(request),
                    currentActivity,
                    attempt.requestCode
                );
            } else {
                attempt.settle("Failed", "Failed to create payment request");
            }
        } catch (JSONException e) {
            attempt.settle("Failed", "JSON error: " + e.getMessage());
        } catch (Exception e) {
            attempt.settle("Failed", "Error: " + e.getMessage());
        }
    }
}
