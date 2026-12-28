# Merchant backend for the sample app

**Status: proposed contract, not yet implemented by any backend.** The app side is tested against mocked responses only. Until a backend provides these operations, every pay button shows "Checkout is not set up".

The merchant API key and the gateway access token stay on the backend. The app only sends the shopper's own session and a product ID.

## App setup

In `src/backend-config.js`:

1. Set `MERCHANT_BACKEND_URL` to the HTTPS address of the backend. HTTP is refused in every build.
2. Connect `getShopperSession` to your app's sign-in. The sample has none.

Everything in that file ships inside the app. If you still have an old `src/config.js`, delete it: it held the API key.

## Operations the app calls

Both requests carry `Authorization: Bearer <shopper session>`. The backend must verify it on every call.

### `POST /checkout`

Request: `{ "productId": "sample-1-aed" }`

The backend takes the merchant, outlet, amount and currency from its own data, never from the request. It gets a gateway token with its API key, [creates the order](https://docs.ngenius-payments.com/reference/creating-orders), and records which shopper owns it.

Response:

| Field | Required | Notes |
| --- | --- | --- |
| `order.reference`, `order.type`, `order.action` | Yes | The iOS SDK cannot read an order without `type` and `action`. |
| `order.amount.value`, `order.amount.currencyCode` | Yes | Minor units. |
| `order._links.payment.href` | Yes | HTTPS, with the one-time `code`. The native SDK exchanges the code for a token that works for this order. |
| `order._links.payment-authorization.href` | Yes | HTTPS. |
| `order._embedded.payment[]` | For wallets | The gateway's payment links, such as `payment:apple_pay`. |
| `order.paymentMethods` | For card | As returned by the gateway. |
| `googlePay` | For Google Pay | `merchantName`, `gateway`, `gatewayMerchantId`, `environment`, and optionally `merchantId` and `merchantOrigin`. |

Return the gateway's order fields unchanged, but leave out any `savedCard.cardToken`. Never return the gateway access token.

### `POST /checkout/{orderReference}/google-pay`

Request: `{ "token": "<Google Pay token>" }`

The backend checks that the order belongs to this shopper, then submits the token to the order's `payment:google_pay` link. It must not submit twice for the same order. Any 2xx response means the gateway accepted the request.

### Errors

| Status | Meaning in the app |
| --- | --- |
| `401`, `403` | The session is missing, expired, or does not own the order. |
| Any other failure, or no response | `/checkout`: checkout unavailable. `/google-pay`: payment not confirmed, check the order before retrying. |

Do not put gateway responses or credentials in error bodies or server logs.

## Operations still to be defined

| Ticket | Operation | Why |
| --- | --- | --- |
| DC-3996 | Saved cards | See [Saved cards](#saved-cards). |
| DC-3997 | Get the verified payment status of an order | Read-only. Order and payment references, state, amount, captured amount and currency. |

Until then the sample's success messages still rely on the SDK result.

## Saved cards

**Status: proposed, like the rest of this contract.** The sample does not save cards or pay with a saved card. Bringing that back needs an approved backend and shopper sign-in.

Earlier versions kept the card and its reusable payment token in the app's AsyncStorage. The app now deletes that entry at every start and never reads it. It is not sent to the backend: a stored entry does not prove who owns the card, so the shopper adds the card again.

The backend stores the payment token. The app only gets a payment method ID, plus the masked number, scheme and expiry date to show.

| Operation | What the backend does |
| --- | --- |
| List saved cards | Returns only this shopper's cards, without tokens. |
| Remove a saved card | Checks that the card belongs to this shopper, then deletes its token. |
| Pay for an order with a payment method ID | Checks that both the order and the card belong to this shopper. Returns the payment response, including `3ds2` data for `executeThreeDSTwo` when needed. |
| Save the card used for a paid order | Stores the token for this shopper, with the shopper's consent. |

## The public sample merchant servers

[sample-merchant-server-javascript](https://github.com/network-international/sample-merchant-server-javascript) and [sample-merchant-server-php](https://github.com/network-international/sample-merchant-server-php) show how to create an order, but do not meet this contract: `POST /api/createOrder` has no shopper authentication and takes the amount and currency from the client.
