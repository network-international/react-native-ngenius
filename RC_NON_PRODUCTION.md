# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.2`

Source tag: `v3.3.0-rc-non-production.2`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

This candidate is prepared from `tokenization-integration` after merging the SDK, checkout lifecycle, selector and offline MCP follow-ups. MCP fixtures are previews only; this release does not establish a live MCP or Add Wallet integration. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.
