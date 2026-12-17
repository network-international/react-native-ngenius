# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.5`

Source tag: `v3.3.0-rc-non-production.5`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

This candidate is prepared from `tokenization-integration` after merging the SDK, checkout lifecycle, selector and offline MCP follow-ups. MCP fixtures are previews only; this release does not establish a live MCP or Add Wallet integration. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.

## Merchant callback update

This candidate includes the implementation from `feat/return-card-to-merchant` at `d9c5b2c`, based on `tokenization-integration` at `a44e0de`.

Successful Card selection returns `card: { scheme, last4 }` in `onResult` and `onSelectionComplete` when both values are valid. The merchant demo displays these returned values after the SDK closes. The callback result explicitly selects those two card fields.

The revised merchant data flow and native security mechanisms require InfoSec review against NINGG-37138 AC2 and AC6. Android runtime validation and existing-payment device regression remain pending.
