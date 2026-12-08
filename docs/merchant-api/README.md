# Merchant integration reference

This folder contains the external integration subset of [Tokenization API Specification v32](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5230821378), checked on 7 December 2026.

- [openapi.json](./openapi.json): a self-contained OpenAPI 3.0.3 document
- [merchant.postman_collection.json](./merchant.postman_collection.json): six merchant-backend requests, with no credentials

The scope is token issuance, Create Session, Pay with Session and Get Order. Portal onboarding and SDK-internal checkout operations are outside this reference. The merchant does not need to implement those SDK operations.

## Review the API in an editor

1. Open [Swagger Editor](https://editor.swagger.io/).
2. Choose **File > Import file** and select `openapi.json`.
3. Review the four operations and their request/response examples.

The file has no remote schema references or private identifiers. Importing it is enough for the review demo; no authorization or live API request is needed in the online editor. Use your local Postman environment for authenticated requests.

## What the merchant builds

```text
Merchant backend                         Merchant app + SDK
1. Issue Create Session access token
2. Create Session
3. Issue a short-lived SDK token    --->  Open SDK with sessionRef, outletRef
                                         and the SDK token provider
                                         Shopper adds/selects a card
                                   <---  SDK result 200: method selected
4. Issue Merchant Service Account token
5. Pay with Session
   AUTHORISED / CAPTURED             --->  Show the merchant payment result
   AWAIT_3DS                        --->  Open returned payment link
                                         Shopper completes authentication
6. Get Order                        --->  Show the final payment result
```

SDK result `200` confirms selection of a payment method. It does not confirm that a payment was made. The merchant backend pays afterwards using the same session reference. For cancellation or selection failure, do not call Pay.

Sessions expire after ten minutes and are consumed by Pay. If a Pay response is lost, inspect the resulting order before deciding what to do next. Repeating Pay automatically is not a safe retry strategy for this single-use session.

## Credentials and setup

Merchant onboarding must enable `pay-by-token` and `card-wallet-tokenization` and grant access to the target outlet.

| Purpose | Credential used by merchant backend | Token used for |
| --- | --- | --- |
| Create Session | Service account with `CREATE_PAYMENT_TOKEN` and outlet access | Create Session on the gateway |
| SDK checkout | Tokenization SDK Service Account | SDK checkout on the configured PayPage host |
| Pay and Get Order | Merchant Service Account, including `CREATE_ONE_STAGE_SALE` and outlet access for Pay | Merchant payment operations on the gateway |

API keys stay on the merchant backend. The app receives the session reference and a short-lived SDK token through its backend integration. It does not receive Merchant Service Account or Create Session API keys.

Identity requests use `Authorization: Basic <API key>` with the key supplied by the Portal. Authenticated gateway requests use `Authorization: Bearer <access_token>`. Obtain the SDK token from the PayPage identity host configured for the merchant. A gateway bearer and a PayPage SDK token are not interchangeable.

## Postman run, one request at a time

1. Import `merchant.postman_collection.json` and select a private local environment.
2. Set `uatGatewayBaseUrl`, `paypageBaseUrl`, `merchantRealmName`, `outletRef` and the three service-account API keys in that environment. Keep the collection export unchanged and credential-free.
3. Check `orderDetailsJson` and `payOrderJson`. Both examples use an `AUTH` of AED 15.00 (`1500` minor units). Change the examples together for your test case.
4. Send requests **1-3**. They save `createSessionAccessToken`, `sessionRef` and `tokenizationAccessToken` to the selected environment.
5. In the demo app, enter the matching PayPage base URL, outlet reference, `tokenizationAccessToken` and `sessionRef`. Open the merchant screen, launch checkout and finish card selection.
6. Continue only after the SDK returns `200`. Send request **4** to issue the Merchant Service Account token, then request **5** to pay.
7. Inspect the Pay response `state`. For `AWAIT_3DS`, use the returned `_links.payment.href` in the merchant browser/WebView continuation. The collection saves this URL locally as `paymentContinuationUrl`; it is not shown in the recording view.
8. Send request **6** with the saved `orderReference`. Check the embedded payment state and `selectedToken` before showing the final merchant result.

Send these requests individually. The SDK handoff between requests 3 and 5 means this collection is not an unattended end-to-end Collection Runner scenario.

For the educational recording, select Postman's **Visualize** response tab. It shows only the request name, HTTP status, session/order references, payment state and correlation ID. It does not render access tokens, API keys, card data, raw response bodies or one-time payment links. Keep request Authorization fields and private environment values outside the recording.

## Session UI and confirmation

The demo Create Session example enables clickable terms and visible card-number input:

```json
{
  "uiConfig": {
    "showTermsAndConditions": true,
    "showCardNumber": true
  }
}
```

`showFinalScreen` is omitted, so the SDK skips **Payment method selected** after successful selection. To show that confirmation intentionally, set the existing contract field to `true` on Create Session:

```json
{
  "uiConfig": {
    "showTermsAndConditions": true,
    "showCardNumber": true,
    "showFinalScreen": true
  }
}
```

`confirmationScreen: "SHOW"` is illustrative wording from the demo discussion, not the current API field. All `uiConfig` flags default to `false` in v32.

The v32 Create Session field table uses `orderDetails.offerOnly` and `isMcpEnabled`. Its earlier request example still contains `selectedPaymentMethod` and `isMcpSelected`. This reference uses the field-table names, matching the verified integration collection, rather than copying those stale example aliases.

## 3DS and evidence

There is no static merchant 3DS endpoint to construct. Follow the returned payment link and retrieve the order after the shopper returns. An `AWAIT_3DS` response proves that a continuation was issued; it does not prove that authentication or payment completed.

This file defines the integration contract and includes synthetic examples. Import validation, a recorded SDK selection and an HTTP `201` Pay response are separate checks. For release sign-off, record the final Get Order state and the matching Portal order for both the non-3DS and 3DS cases.

## Validate locally

```sh
python3 -m venv /tmp/merchant-api-validation
/tmp/merchant-api-validation/bin/python -m pip install -r docs/merchant-api/requirements-validation.txt
/tmp/merchant-api-validation/bin/python docs/merchant-api/verify.py
```

The check validates the OpenAPI document, request/response examples, payment amount rules, the merchant-only boundary and the credential-free Postman export. It sends no network or payment requests.
