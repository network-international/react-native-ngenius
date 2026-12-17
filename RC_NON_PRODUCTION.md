# rc_non_production

This release candidate is for integration testing and demonstrations only. It is not approved for production use.

Package: `@network-international/react-native-ngenius@3.3.0-rc-non-production.4`

Source tag: `v3.3.0-rc-non-production.4`

Install the versioned SDK tarball as a dependency of the merchant app. This package contains the JavaScript SDK and its Android and iOS integration sources. The merchant app must compile the native integration for each platform.

This candidate is prepared from `tokenization-integration` after merging the SDK, checkout lifecycle, selector and offline MCP follow-ups. MCP fixtures are previews only; this release does not establish a live MCP or Add Wallet integration. Use authorized test accounts and sandbox card data.

The SDK adds or selects a payment method. A successful SDK callback does not mean that a payment has been completed. The merchant backend is responsible for the payment and its final status.

## Included work (rc-non-production.4)

Built from `tokenization-integration` at the source commit named by the tag. Changes since rc-non-production.3:

- Confirmation screen shows the selected card scheme and last 4 digits (PR #88).

Jira tickets covered by this candidate:

| Ticket | Summary | Status in this RC |
|---|---|---|
| NINGG-34386 | Tokenization POC | UI, branding and consent implemented; live `tncUrl`, Android runtime and real token creation pending |
| NINGG-36955 | Checkout-first payment experience | Card/session scope; Wallet and live Add Card pending |
| NINGG-36956 | Tokenized payment selection UI | Saved Card/Wallet selection; adding a new Wallet pending the Add Wallet contract (NINGG-34827) |
| NINGG-36968 | SDK states and user experience | Card/session scope |
| NINGG-37138 | Native secure card capture and bridge | Technical; PAN/CVV stay in the native layer; security review pending |
| NINGG-37298 | MCP during SDK initialization | Technical; offline fixtures only, live Gateway contract pending |
| NINGG-37299 | MCP through the payment journey | Technical; offline fixtures only, live Gateway contract pending |
