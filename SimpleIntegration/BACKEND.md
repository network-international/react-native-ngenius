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

The backend checks that the order belongs to this shopper, then submits the token to the order's `payment:google_pay` link. It must not submit twice for the same order. Any 2xx response, such as `200` or `202`, means the gateway accepted the request, not that the payment is complete. The app then shows "Payment submitted" / "Awaiting confirmation".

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
| DC-3997 | Payment status | See [Payment status](#payment-status). |

## Payment status

**Status: proposed. The app does not call this yet.** Until it is agreed and implemented, the app never shows a payment as paid.

| Result in the app | Message |
| --- | --- |
| The SDK reports `Success` (including after 3DS), or `/google-pay` returns 2xx | "Payment submitted" / "Awaiting confirmation" |
| The shopper closes the payment (`Aborted`) | "Payment cancelled" |
| The SDK reports `Failed` | "Payment failed". The SDK uses the same status for a decline and for a lost response, so the message asks to check the order first. |
| Nothing was sent to the gateway | "Payment not started" |
| Timeout after sending, or an unknown result | "Payment not confirmed" |

### `GET /checkout/{orderReference}/payments/{paymentReference}`

Reads the result of one payment attempt. It never creates, submits or repeats a payment, so it is safe to call again. `paymentReference` identifies the attempt in `order._embedded.payment[]`: its `reference`, or the last part of its `_id` (`urn:payment:...`). `/checkout` will need to return that entry for every order.

The backend:

1. Checks that the order belongs to this shopper and that the attempt belongs to the order.
2. [Reads the order from the gateway](https://docs.ngenius-payments.com/reference/retrieve-order-status), or uses a verified [webhook](https://docs.ngenius-payments.com/reference/consuming-web-hooks).
3. Compares the outlet, references, `action`, amount and currency with its own record of the order.
4. Returns `orderReference`, `paymentReference`, `action`, `amount`, `capturedAmount`, `currencyCode` and one `outcome`. Amounts are in minor units.

| `outcome` | When | What the app may show |
| --- | --- | --- |
| `PAID` | The full order amount is captured: `PURCHASED` for a `PURCHASE` order, `CAPTURED` for a `SALE` order or an `AUTH` order captured later | Paid |
| `AUTHORISED` | An `AUTH` order is `AUTHORISED` and not captured yet | Authorised, not paid |
| `PARTIALLY_CAPTURED` | Less than the order amount is captured | Partly paid, with the captured amount |
| `PENDING` | The attempt is still in progress: `STARTED`, `AWAIT_3DS`, under review, or a `SALE` order that is `AUTHORISED` but not captured | Awaiting confirmation |
| `FAILED` | The gateway reports the attempt as `FAILED` | Payment failed |
| `UNKNOWN` | Any other state, or any mismatch in step 3 | Payment not confirmed |

The app must treat a timeout, an `outcome` it does not know, or a response for another order or attempt as not confirmed. It may repeat this request a limited number of times, but must not submit the payment again to find out its result.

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
