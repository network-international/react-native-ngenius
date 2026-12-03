# SDK appearance and session settings

This integration follows [Tokenization API Specification v32](https://networkinternational.atlassian.net/wiki/spaces/NING/pages/5230821378), published on 3 December 2026. The examples describe the documented contract. They are not captured UAT responses or QA sign-off.

## SDK initialization

The app supplies the connection, outlet, session reference and callbacks. `modeConfig` contains only two local appearance settings:

```jsx
modeConfig={{ screenLayout: 'full', blur: 'on' }}
```

`screenLayout` accepts `full` (default) or `half`. `blur` accepts `on` (default) or `off`. Blur applies behind the half-screen sheet; unsupported devices use the dim backdrop. The runtime accepts the earlier `bluer` spelling, but new integrations should use `blur`.

## Session settings

The merchant backend supplies behaviour settings during Create Session. Get Session returns the display policy alongside saved tokens, effective payment methods and order data:

```json
{
  "advisedTokens": [],
  "paymentMethods": { "card": ["VISA", "MASTERCARD"] },
  "orderDetails": {
    "action": "AUTH",
    "amount": { "currencyCode": "AED", "value": 1500 },
    "offerOnly": []
  },
  "isMcpEnabled": false,
  "uiConfig": {
    "showTermsAndConditions": false,
    "showFinalScreen": false,
    "showCardNumber": false
  }
}
```

| Field | Default | SDK behaviour |
| --- | --- | --- |
| `uiConfig.showTermsAndConditions` | `false` | `true` shows the terms notice and collects acceptance on native Card Pay. `false` hides it and records `NOT_COLLECTED`. |
| `uiConfig.showFinalScreen` | `false` | `true` shows Payment method selected for 1.5 seconds after selection acknowledgement. `false` closes immediately after acknowledgement. Both return SDK `200`. |
| `uiConfig.showCardNumber` | `false` | `true` shows grouped input digits. `false` masks native PAN entry. CVV and saved-card details stay masked. |
| `isMcpEnabled` | `false` | Merchant MCP enablement. Normalized to `mcpEnabled`; this is not a shopper selection, currency, quote or transaction eligibility result. |
| `orderDetails.offerOnly` | Empty array | The backend resolves outlet configuration and restrictions into Get Session `paymentMethods`. The SDK uses that effective list and device support. |

Create Session also accepts `tokenUsageType`: `PERMANENT` by default, or `ONCE_OFF`. The session owns this policy. Add Card sends `{ card, consentData }` with no `usageType` override, and does not require Get Session to repeat the session type. Token entries can still contain their own `usageType` metadata. The existing optional wallet adapter is separate from this Card contract; its backend transport remains pending.

The v32 Create Session example still contains the earlier `isMcpSelected` and `selectedPaymentMethod` spellings. Its field table and Get Session example use `isMcpEnabled` and `orderDetails.offerOnly`; those are the canonical names used here.

## Compatibility

Canonical `uiConfig` wins as a complete display policy. Missing or malformed booleans inside it default to `false` and cannot fall through to older flags. If `uiConfig` is absent, explicit earlier root flags, then the selected legacy container (`sessionParams` before `additionalParams`), remain readable. Earlier enum names are migration fallbacks. An explicit legacy `maskPaymentInfo` is read only without a canonical visibility policy or earlier card-number flag.

`isMcpEnabled` wins over `isMcpSelected`, including an explicit `false`. Malformed MCP values do not enable MCP. Optional `tokenUsageType` wins over earlier `usageType`/`tokenType` names when the server supplies it. The parsed response exposes normalized `sessionParams` and `mcpEnabled` for existing integrations.

SDK initialization cannot override these settings through `skipConsent` or former `modeConfig` behaviour options. Get Session has no client-controlled `consentOff` query. Change behaviour by creating a new session on the backend.

## Card flow and demo

Native Pay -> Add Card -> select the newly verified token -> backend acknowledgement -> optional final confirmation -> merchant result. A failed Add or selection cannot report `200`. SDK success confirms method selection; the merchant backend performs payment separately. Closing or replacing a session during confirmation cannot duplicate or lose an acknowledged result.

After native Pay, filled fields remain visible and disabled while the request is pending. PAN follows the session visibility setting and CVV remains masked. Fields clear when the attempt finishes or the form closes.

SimpleIntegration Settings contains connection, language, layout and blur inputs. It has no Skip consent switch or hardcoded live token type. Offline fixtures explicitly supply `uiConfig`, `isMcpEnabled` and, where useful, session type metadata. They make no UAT requests.
