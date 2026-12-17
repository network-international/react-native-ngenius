# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.7`

Source tag: `v3.3.0-rc-non-production.7`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

This candidate is prepared from the approved `feat/return-card-to-merchant` commit `b43b877`, based on `tokenization-integration` at `a44e0de`. MCP fixtures are previews only; this release does not establish a live MCP or Add Wallet integration. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.

## Included changes

- Successful Card selections return `card: { scheme, last4 }` through `onResult` and `onSelectionComplete`.
- Successful Card and Wallet selections return `tokenType: 'CARD' | 'WALLET'`, including advised tokens.
- The final screen defaults to off. A session can explicitly enable it through `uiConfig.showFinalScreen`.
- The optional SDK confirmation uses its checkmark and success message. The merchant demo displays the callback values after the SDK closes.
- The two merchant callback payloads are constructed independently to preserve their values when a consumer mutates a result.

InfoSec review of the revised merchant data flow and native security mechanisms remains pending against NINGG-37138 AC2 and AC6. Android runtime, existing-payment device regression, live Wallet and live MCP validation remain pending.
