# React Native Tokenization RC9 - QA Testing Guide

Use tag `v3.3.0-rc-non-production.9` and record the build SHA and artifact name. This candidate includes both native Add Card notices and the AC7 session-error closure fix. It is for non-production testing.

Use the Android APK or iOS Simulator ZIP attached to the same GitHub release. These Release builds include the JavaScript bundle and do not need Metro. To test an existing merchant app, install the matching SDK tarball, run `pod install`, then rebuild iOS in Debug and rebuild Android. Reloading JavaScript alone does not update the native popup implementation.

To update an existing source checkout before building:

```sh
git fetch origin
git switch --detach v3.3.0-rc-non-production.9
git rev-parse --short HEAD
```

Follow the developer-build requirements below if building from source.

Record the environment and backend deployment when testing Add Card and selected-payment-data persistence.

## RC9 acceptance checks

- Add an already-tokenized Card with native Add Card HTTP 200. The cleared native form shows **Card already saved** and waits for OK. The SDK reloads Get Session and continues only with a backend-identified eligible Card. If the backend does not identify one, the chooser requires an explicit saved-Card selection.
- Add a new Card with HTTP 201. The existing success flow proceeds without the duplicate notice.
- Exhaust Add Card attempts. The provisional native HTTP 409 mapping shows **Card attempt limit reached**. After OK, Card entry closes and Add Card is disabled for the same backend/outlet/session, including SDK close/reopen. Saved methods remain selectable. A fresh session permits Add Card again. Other-operation 409 and recoverable Add Card 422 do not trigger this lock.
- Expire a session or reject authorization after initialization, including while adding/selecting a Card. The SDK closes and returns its terminal `onResult`; subsequent dismissal does not emit a second terminal result. A request timeout returns 408. Initialization HTTP errors retain their mapped status, and mid-flow expiry returns 402.
- Check native Cancel, repeated taps, saved-method selection, callback `tokenType`, and real scheme/last4 from the selected saved Card. The SDK final screen stays off unless explicitly enabled by the session.

**Confirmation still required:** exact failed-attempt HTTP/business code, popup text/buttons, and acknowledgment behavior. The release's controlled-response native tests prove UI and callback handling for 200/201/409/422; they do not establish the live backend contract. Record live Gateway results separately. The 409 case leaves the chooser open and reports a nonterminal error, so a later saved-method selection may succeed.

**Agreed scope:** standalone demo testing covers NINGG-36955 AC3 through AC7. AC1/AC2 concern merchant Checkout-First screens and need the Al Shaya QA app. Add Card submits a backend VERIFY order; an Add Card 3DS challenge is not required inside this SDK. Subsequent payment/3DS regression remains part of the merchant payment journey. New Wallet acceptance is tracked separately in NINGG-40463. Use the Customer DOU and Tokenization for Cards / Wallets architecture v.5 for the security-design review.

## Demo setup and regression

The SDK opens at **Select payment method**, as a bottom sheet by default. The card list uses masked numbers and shows `MM/YY` when available. An empty saved-method list can still offer **Add new card**. If Get Session omits `paymentMethods` or returns `paymentMethods: {}`, the card form stays available without scheme logos. An explicit empty `paymentMethods.card` list still disables adding a card. Offline screenshots use synthetic cards and fixture responses.

1. Android: install the SHA-named APK with `adb install -r <apk>`, then open SimpleIntegration. It includes the JS bundle; Metro is not needed.
2. iOS Simulator: extract the SHA-named ZIP, run `xcrun simctl install booted <app>`, then `xcrun simctl launch booted org.reactjs.native.example.SimpleIntegration`. This app cannot be installed on a physical iPhone. A device build requires existing signing; no Team/profile/certificates were changed.
3. Create the session from the merchant backend, or use authorized API tooling for UAT QA. Send `POST https://api-gateway-uat.ngenius-payments.com/payment-tokenization/outlets/{outletRef}/sessions` with `Authorization: Bearer {{createSessionAccessToken}}` and `Content-Type` and `Accept` both set to `application/vnd.ni-payment-tokenization.v1+json`. The JSON body follows the Tokenization API Specification v29: `{ "advisedTokens": [], "orderDetails": { "action": "AUTH", "amount": { "currencyCode": "AED", "value": 1500 } } }`, plus an optional `orderSummary` inside `orderDetails`. The response `session_id` is the `sessionRef`. Use the Bearer credential approved for this gateway route; the specification requires role `CREATE_PAYMENT_TOKEN` with outlet access. Confirm which service account type carries it with the backend team and keep this credential outside the app.
4. On the demo **Settings** screen, turn off **Offline UI preview**. The PayPage base URL, outlet reference, SDK Access-Token and session reference fields start empty. Enter the URL for the environment being tested, the configured QA merchant’s outlet, a fresh `TOKENIZATION_SDK` Access-Token scoped to that outlet, and the returned `sessionRef`; do not paste an API key into the Access-Token field. Use the approved QA outlet after its payment configuration is ready. Tap **Open merchant demo** to continue to the separate **Merchant** screen, then open tokenization using its payment button. Use **‹ Settings** on Merchant to return and correct the configuration; the fields remain editable. The demo does not open the older fixed-amount direct-payment sample. Use the credential lifetime supplied by the environment. Consent is controlled by the session configuration, including `uiConfig.showTermsAndConditions`; test both configured consent states. The SDK loads `GET /api/outlets/{outletRef}/payment-tokenization-sessions/{sessionRef}` with the SDK Access-Token. An empty list with no `tncUrl` is valid. If credentials expire, return to Settings and enter a fresh authorized token and a valid session reference.
5. Enable **Offline UI preview** to run without credentials or backend calls. Tap **Scenario** to cycle through saved cards, a new shopper with successful Card verification, Card verification failure, expiry at Pay, invalid Access-Token and missing outlet/session. Pay by card uses a deterministic native bridge fixture in this preview. Use sandbox QA for the actual native form and server requests.

**MCP initialization preview.** Choose **MCP initialization · enabled**, **disabled** or **unavailable**. Open checkout and confirm a saved Card. Verify that the merchant demo shows the fixture result and SDK callback `200` in all three scenarios. The enabled fixture supplies USD and EUR. The disabled and unavailable fixtures exercise ordinary checkout without currency quotes. Quote data here is synthetic and does not use a Gateway endpoint.

**MCP currency preview.** Select **MCP currency selection · offline mock**, open checkout, and choose USD or EUR. Open the native Card form and go Back. The radio choice remains selected in the same checkout. After about two minutes both fixture quotes expire. Their options become disabled and the preview prompts you to reopen for fresh quotes. Close and reopen checkout to see fresh quotes with no selected currency. This preview uses synthetic data and checks local selection only.

**Presentation and branding.** Switch between **Harbour Travel** and **Citrus Market** to compare the PayPage-style `branding` palettes. Check the default bottom sheet, blur opt-in on a platform that supports it, and fullscreen. Dismiss the sheet by tapping outside or swiping down. Fullscreen has a Cancel control. Enable **Pay by card first** to test a custom section order. Enable **Show Continue Shopping** to pass `paymentMethods={['CONTINUE_SHOPPING']}`; the card and saved methods must stay available. The demo passes no `order` or method list, so methods and schemes come only from the session. Enable **Show card security note** to display the card safety line. Cycle EN, FR and AR to check localized labels and RTL.

**Card.** The live demo uses the standard automatic-selection flow (`modeConfig.addCardsBeforePay=false`). **Add new card** opens the native form on both platforms. Check invalid or expired fields and Back, then use approved sandbox test data and a fresh Access-Token. Keep PAN and CVV inside the native form. Tap **Pay** in the native form. After successful verification, the SDK selects only the newly verified card through `PUT selected-payment-data` in the same session, waits for acknowledgment, then closes and shows the merchant's `200` result. There is no additional card-row selection, second Pay tap or separate SDK success screen. A failed Add or selection must not report `200`. The merchant backend completes the actual payment after the SDK returns. The card form shows only the scheme logos listed in Get Session `paymentMethods.card` (top level of the response); `paymentMethods: {}` keeps the form available without logos, while an explicit `card: []` disables adding a card. On failure, the chooser reappears with an actionable message. The optional `addCardsBeforePay=true` multi-card flow remains available to integrations that explicitly need it, but is not the demo flow.

**Token type.** The SDK supports `ONCE_OFF` and `PERMANENT`. Use the session’s `tokenUsageType` and the agreed merchant configuration; do not infer the usage type from a saved token.

**Selection and merchant result.** Choose a saved method and tap **Pay**. Rapid taps should submit only once. After acknowledged selection the SDK reports `200` with the session ID. The merchant backend uses it for payment with a Merchant Service Account. Preview shows the status and message on the host after close. Dismissal reports `499` if no terminal outcome was already reported. Check invalid credentials and missing session on opening, then simulate mid-flow expiry and verify `402` with the SDK expiry message. The host starts a new session after expiry.

**Saved Wallet and empty checkout.** In Offline UI preview, choose **Saved card and wallet · offline**. Select the saved Apple Pay token, tap Pay and check result `200` in the merchant demo. Choose **No eligible methods · offline** for an active session with no saved tokens or enabled methods. The chooser shows the unavailable message without a Pay action. Both scenarios use synthetic data.

**Wallets.** The Add Wallet backend endpoint is pending. A wallet button appears only when Get Session lists the wallet, on its platform (Apple Pay on iOS, Google Pay on Android), with device support and a client that supports Add Wallet. The built-in client does not, so wallet buttons stay hidden. Live wallet E2E requires the deployed endpoint, a physical Android device or iPhone, approved UAT configuration, and Apple Pay merchant entitlements and signing where applicable.

**Consent.** Turn off **Skip consent in preview** to review the consent-enabled actions. Card consent applies to native submission and wallet consent to its Pay action. Opening legal links, selecting a saved method and cancelling leave consent unchanged. Missing or invalid T&C URLs leave plain text. With `skipConsent=true` the notice is hidden and Add uses `NOT_COLLECTED` with `skippedByMerchant: true`.

Optional order display: check absent details (no invented amount/summary), amount only, partial supplied items/fees and a complete summary. It starts collapsed; modeConfig.orderSummaryInitiallyExpanded=true opens it initially. Header total must prefer supplied orderSummary.total, then amount. Money value uses nonnegative integer minor units and accepts digit strings; check AED '3910' as 39.10, a currency with different precision, and invalid/incomplete money omitted. No quantity multiplication, total calculation, guessed currency or FX should occur. Amount and summary come only from Get Session `orderDetails` and methods from its top-level `paymentMethods`, never from init props, and stay hidden while loading or after an error. The offline previews use the specification shape (`advisedTokens`, top-level `paymentMethods`, `orderDetails` with `action`). The **Legacy top-level Get Session fields** scenario checks the fallback for the earlier shape (`tokens`, no `orderDetails`). Check language fallback: supported language prop, orderDetails.language, legacy order.language, then English; region tags resolve to EN/FR/AR.

Configuration: verify `modeConfig.labels.pageTitle` and `pageSubtitle`, optional return-button variants and localized labels. The optional security note reads “Card details are sent securely to Network International.” and requires `modeConfig.showSecurityNote=true`. Confirm the merchant payment result separately after the SDK reports successful selection.

Defects must include build SHA, device/model, OS, language, theme, steps and expected/actual behavior. Never include PAN, CVV, API key, Access-Token or wallet payload in screenshots, logs or tickets.

Developer build: copy `src/config.example.js` to ignored `src/config.js` (public defaults, credentials blank), install the demo dependencies and run `pod install` from `ios`. The legacy Android demo requires JDK 17 and a modern D8 compiler: set `NI_QA_D8_JAR` to an installed Android Build Tools `lib/d8.jar`, then run `./gradlew -Pandroid.aapt2FromMavenOverride=<installed-build-tools>/aapt2 :app:assembleRelease`. No compiler binary is committed.


**Slow selection preview (offline mock).** Enable Offline UI preview, tap Scenario until
**Slow selection · offline mock**, then open the preview, choose a saved card and tap Pay.
The selection fixture waits two seconds: progress must remain visible and repeat Pay/dismissal
must be blocked until acknowledgement. Then the SDK closes with result 200, without a happy screen.
This scenario uses the specification-shaped session fixture and makes no UAT request. Live timing is unchanged.
