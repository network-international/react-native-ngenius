# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.9`

Source tag: `v3.3.0-rc-non-production.9`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

This candidate adds native Add Card notices and includes the AC7 session-error closure fix from `063240b`. It retains the RC8 wallet-button fix and the existing merchant callbacks. MCP fixtures are previews only; live MCP and new Wallet acceptance keep their separate integration dependencies. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.

## Included changes

- Native Add Card HTTP 200 shows **Card already saved**, after clearing Card fields. Acknowledgement reloads the session and continues only when the backend identifies an eligible saved Card; otherwise the chooser requires an explicit selection.
- HTTP 201 continues the new Card flow without the duplicate notice.
- Native Add Card HTTP 409 shows **Card attempt limit reached**. After acknowledgement, Card entry closes and Add Card is unavailable for that backend/outlet/session. Saved payment methods remain selectable. A fresh session permits Card entry again.
- Initialization failures and terminal session errors after initialization close the SDK and return one terminal `onResult`. Expiry maps to 402 after initialization; timeout maps to 408. A later dismissal cannot overwrite the terminal result.

The Add Card 200/201 distinction and 409 limit mapping follow the supplied QA requirements. **The exact limit business code, popup copy and acknowledgement actions remain provisional pending confirmation.** This 409 mapping applies only to native Add Card; conflicts from other operations do not lock Card entry. Backend limits remain authoritative across app restarts.

The Card limit result is nonterminal for the chooser: a 409 can be followed by successful saved-method selection. It does not permit another Add Card attempt in the same session.

- The iOS native wallet button uses React Native's bubbling press-event contract, removing the Debug startup error about re-registering `topPress`.
- Native regression tests check event compatibility and enabled/disabled press delivery.

- Successful Card selections return `card: { scheme, last4 }` through `onResult` and `onSelectionComplete`.
- Successful Card and Wallet selections return `tokenType: 'CARD' | 'WALLET'`, including advised tokens.
- The final screen defaults to off. A session can explicitly enable it through `uiConfig.showFinalScreen`.
- The optional SDK confirmation uses its checkmark and success message. The merchant demo displays the callback values after the SDK closes.
- The two merchant callback payloads are constructed independently to preserve their values when a consumer mutates a result.

Run `pod install` and rebuild the iOS application after updating the SDK. Rebuild Android too. A JavaScript reload does not install the native popup changes.

Use the Customer DOU and the supplied Tokenization for Cards / Wallets architecture v.5 as the agreed design references. Native controlled-response tests do not establish that the live backend uses the provisional 409 mapping. Complete live sandbox and existing-payment/3DS QA against the agreed scope; merchant E2E, new Wallet and live MCP acceptance remain separate checks.
