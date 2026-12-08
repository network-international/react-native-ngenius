# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.1`

Source tag: `v3.3.0-rc-non-production.1`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

Only changes in the tagged source are included. Open pull requests for wallets and MCP are not included merely because they target the same integration branch. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.
