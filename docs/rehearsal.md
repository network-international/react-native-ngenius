# Tokenization SDK dress rehearsal

Target package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.2`.

The demo has five parts: a short introduction, a continuous live checkout, an integration recording, a merchant API specification walkthrough, and questions.

## Prepare the package and test environment

1. Pull the reviewed branch before preparing the demo. Use one source commit for the RC package and both demo builds.
2. Download the versioned RC tarball and checksum manifest from the [rc_non_production release](https://github.com/network-international/react-native-ngenius/releases/tag/v3.3.0-rc-non-production.2). Follow [SDK release candidate](releasing-rc.md) to install that artifact. Creating a local tarball is a maintainer preparation step, not the presenter's download path.
3. Verify and build from the repository root:

   ```sh
   npm run rc:verify-demo
   npm run rc:build-android
   npm run rc:build-ios
   ```

   Use the installation steps in the release guide instead of repacking the released tarball. `rc:verify-demo` must identify `3.3.0-rc-non-production.2`, report `sourceLinked: false`, and match the artifact checksum.
4. Install and launch the compiled Android and iOS demo builds. Check that the versioned SDK package supplies the JavaScript and native sources. Do not demonstrate a source-linked SDK as the RC.
5. Prepare Postman with the presenter's authorized UAT account, outlet and API credentials. Keep API keys on the merchant backend or in the local Postman environment. Create a fresh session and obtain a fresh short-lived SDK access token.
6. On the demo Settings screen, turn off **Offline UI preview**. Enter the environment base URL, outlet ID, SDK Access-Token and session reference from the prepared UAT requests. Tap **Open merchant demo**. Use **Settings** to return and correct a value if needed.
7. Use a session with `uiConfig.showFinalScreen` omitted or `false` for the main flow. To demonstrate clickable terms, enable `uiConfig.showTermsAndConditions` and verify that Get Session supplies a valid `tncUrl`. Keep the separate confirmation-screen scenario for questions.
8. Prepare a tested UAT case without 3DS for the rapid live checkout and a separate tested case that requires 3DS for the recording. Do not claim a 3DS scenario is ready until its continuation and final Get Order result have been checked.

The [QA guide](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5713658046) contains the UAT setup and checks. The [RN Implementation Notes](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5451218947) describe SDK initialization and results. The [Tokenization API Specification](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5230821378) is the backend contract reference.

## 1. Introduction

Keep this to about one minute:

> The merchant backend creates a checkout session. The app opens the SDK with that session and a short-lived access token. The SDK securely adds or selects a payment method, then returns the result to the app. The merchant backend completes payment and checks the order.

Show the RC version and its checksum verification once, then continue to the live flow.

## 2. Continuous live checkout

1. Start on the Merchant screen with the session already prepared.
2. Tap **Choose payment method**. Let the loading state finish.
3. Tap **Add new card**, enter the approved UAT test card, and show that **Terms and Conditions** looks like a link when terms are enabled.
4. Tap **Pay** once. Leave the filled card form visible while the request is pending.
5. The SDK adds the card and selects the new token in the same session. It waits for the backend acknowledgement, closes directly, and returns `200` to the merchant app. There is no **Payment method selected** screen in this default flow.
6. Continue payment through the merchant backend and confirm its final result with Get Order.

Do not stop this run to explain individual requests. Explain them in the recording that follows. **SDK result `200` means payment-method selection succeeded. It does not mean the order was paid.**

The opt-in confirmation setting is `uiConfig.showFinalScreen: true` in the session returned by Get Session. It is not an SDK initialization prop. Do not introduce a separate `confirmationScreen: SHOW` field.

## 3. Merchant integration recording

Use a split view: Postman on one side, the compiled demo app and the returned Paypage/3DS continuation on the other. Show only merchant-facing requests in Postman. Do not expand the SDK's Get Session, Add Card or selected-payment-data calls as merchant integration steps.

Record these steps in order, with a short spoken explanation. Pause for two or three seconds after each response or screen change:

1. **Merchant authentication:** obtain the credentials needed by the merchant backend calls. Keep API-key and Authorization fields off screen.
2. **Create Session:** show the order context and session settings, send the request, and identify the returned `session_id`. Explain that the app uses it as `sessionRef` together with the short-lived SDK access token.
3. **SDK checkout:** enter the connection values in Settings, open checkout, add the approved test card and submit once. Show the return to the Merchant screen without a confirmation screen.
4. **Merchant Pay:** submit the selected session through the merchant payment API. Explain that this is the separate payment operation after SDK `200`.
5. **3DS continuation:** when Pay requires authentication, open the continuation URL returned for that order. Complete the approved UAT challenge and follow its return flow. Use the response's URL rather than constructing a fixed Paypage address.
6. **Get Order:** retrieve the same order and show its final payment status and returned token details. Match the order reference with the Portal record where available.

Keep full PAN, CVV, API keys, access tokens and one-time authentication URLs out of the shared recording. Show the request body and useful redacted response fields rather than the Authorization tab. Label offline footage as preview; use live UAT evidence for payment and 3DS claims.

## 4. Open the merchant API specification live

1. Open [Swagger Editor](https://editor.swagger.io/).
2. Import the reviewed OpenAPI file from [the merchant API files](merchant-api/).
3. Show the external integration sequence: authentication, Create Session, Pay with Session, and Get Order. Check the relevant request and response schemas together.
4. Explain how a payment response with a 3DS continuation differs from a final payment response. Point out the final order status and token data in Get Order.

Use the merchant-only file. Do not upload a collection of internal SDK APIs, real credentials or live payment payloads to the editor.

## 5. Questions and release checks

Keep these ready for questions: default and opt-in confirmation behaviour, clickable terms, SDK `200` versus payment success, cancellation `499`, loading and input validation, and payment with or without 3DS.

Before calling the rehearsal ready, record the reviewed source commit, published RC download location, package checksum, installed Android/iOS builds, live checkout result, recording location and merchant OpenAPI file. Check that all links are accessible to Roshan and the reviewers. Leave any unverified item open instead of presenting it as passed.
