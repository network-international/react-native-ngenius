# SDK appearance and session settings

The backend team confirmed these field names and the meaning of `isMcpSelected` on
30 November 2026. API Specification v30 has the MCP boolean but does not yet document
the new `show*` fields. The examples below describe the integration agreement, not a
captured UAT response or confirmation that the new fields are deployed.

The app supplies its connection, outlet, session reference and callbacks as before.
`modeConfig` contains only two local settings:

```jsx
modeConfig={{ screenLayout: 'full', blur: 'on' }}
```

`screenLayout` accepts `full` (default) or `half`. `blur` accepts `on` (default) or `off`.
Blur applies behind the half-screen sheet; unsupported devices use the dim backdrop.
The runtime also accepts the `bluer` spelling from the earlier team example. `blur`
takes precedence, and new integrations should use `blur`.

The merchant backend sends behaviour settings during Create Session and Get Session
returns them with the existing order and method data:

```json
{
  "advisedTokens": [],
  "orderDetails": {
    "action": "AUTH",
    "amount": { "currencyCode": "AED", "value": 1500 }
  },
  "showTermsAndConditions": true,
  "showFinalScreen": true,
  "showCardNumber": true,
  "usageType": "PERMANENT",
  "isMcpSelected": false,
  "offerOnly": []
}
```

The settings above show the agreed defaults. The SDK accepts them at the response root,
or within the earlier `sessionParams` and `additionalParams` containers. It does not
create sessions from the mobile app.

| Get Session field | Default | SDK behaviour |
| --- | --- | --- |
| `showTermsAndConditions` | `true` | Shows the notice; native Card Pay or the wallet action collects acceptance. `false` hides it and records `NOT_COLLECTED`. |
| `showFinalScreen` | `true` | After selection acknowledgement, shows “Payment method selected” for 1.5 seconds, then closes with `200`. `false` closes immediately after acknowledgement. |
| `showCardNumber` | `true` | Shows grouped input digits. `false` masks the native PAN field. CVV and saved card details stay masked. |
| `usageType` | `PERMANENT` | Used on native Add Card or Add Wallet. `ONCE_OFF` requests a one-time token. An invalid explicit type blocks Add. |
| `isMcpSelected` | `false` | Means MCP enabled by the merchant. The client normalizes this to `mcpEnabled`; this is not a shopper selection or a selected currency. |
| `offerOnly` | Empty array | The backend resolves restrictions into Get Session `paymentMethods`. The SDK uses that effective list and device support. |

The parsed client response includes normalized `sessionParams` with the three `show*`
booleans, `usageType`, `mcpEnabled` and `offerOnly`. It also exposes `mcpEnabled` at the top
level. An explicit top-level wire `isMcpSelected` boolean is retained as an alias for
compatibility, with the same merchant enablement meaning. Currency options, transaction
eligibility and quotes require separate backend data; this flag alone does not enable
the unfinished currency selection flow.

Precedence during migration:

1. A confirmed wire field at the response root wins over the containers.
2. `sessionParams` wins over `additionalParams`; their policies are not merged.
3. A new field wins over its earlier alias, including an explicit `false` or empty array.
4. Earlier `termsAndConditions`, `finalScreen`, `cardNumber`, `tokenType` and `mcp` enum
   names remain compatibility fallbacks. New integrations use the confirmed names.
5. An explicit legacy `maskPaymentInfo` is used only when `showCardNumber` and the earlier
   `cardNumber` field are absent.

New visibility and MCP flags are JSON booleans. Missing or malformed visibility flags
use the agreed defaults. Malformed MCP values do not enable MCP. Invalid explicit
`usageType` values are preserved for validation and cannot silently become permanent tokens.

SDK initialization cannot override these settings through `skipConsent` or former
`modeConfig` behaviour/label options. Get Session has no client-controlled `consentOff`
query. Change behaviour by creating the session on the backend.

For a new card: native Pay → Add Card → select only the newly verified token → backend
acknowledgement → optional final confirmation → merchant result. A failed Add or selection
cannot show confirmation or report `200`. The result confirms method selection; payment
is performed separately by the merchant backend. Closing or replacing a session during
the confirmation cannot duplicate or lose an already acknowledged result.

SimpleIntegration Settings has layout and blur controls, plus connection and language
inputs. It has no Skip consent switch or hardcoded live usage type. Offline scenarios
use the confirmed Get Session names for card visibility, no terms/once-off, and no-final-screen
fixtures. These fixtures make no UAT requests.
