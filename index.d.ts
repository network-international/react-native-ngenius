// Type definitions for @network-international/react-native-ngenius.

/**
 * The order JSON returned by the N-Genius "create order" API, passed through
 * unchanged. Create it on your backend and hand it to the app.
 */
export interface NGeniusOrder {
  reference?: string;
  amount?: { currencyCode: string; value: number; formattedValue?: string };
  _links?: Record<string, unknown>;
  _embedded?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Status reported by the native SDK. Only `"Success"` means the payment succeeded. */
export type PaymentStatus =
  | 'Success'
  | 'Failed'
  | 'Aborted'
  | 'PaymentFailed'
  | 'Error'
  | 'Not Supported'
  | (string & {});

/** Resolved value of every `initiate…` call. */
export interface PaymentSuccess {
  status: 'Success';
}

/**
 * Rejection value of every `initiate…` call (anything other than `"Success"`).
 * `error` is set by the wallet calls and by argument validation, not by the card page.
 */
export interface PaymentFailure {
  status: PaymentStatus;
  error?: string;
}

export interface ApplePayConfig {
  /** Apple Pay merchant ID, e.g. `merchant.com.example`. Must be in the app's entitlements. */
  merchantIdentifier: string;
  /** ISO 3166-1 alpha-2 country code of the merchant, e.g. `"AE"` or `"SA"`. */
  countryCode: string;
  /** Label shown on the Apple Pay sheet. Defaults to `"Total"`. */
  merchantName?: string;
}

export interface GooglePayConfig {
  merchantName: string;
  gateway: string;
  gatewayMerchantId: string;
  environment: 'TEST' | 'PRODUCTION';
  /** Google Pay merchant ID (required in PRODUCTION). */
  merchantId?: string;
  merchantOrigin?: string;
  /** Optional native card networks; readiness and capture use the same explicit list. */
  allowedCardNetworks?: string[];
  /** Optional ISO 3166-1 alpha-2 processing/acquirer-bank country for transactionInfo. */
  countryCode?: string;
}

/** Public native capture settings for tokenization; not a Get Session response DTO. */
export interface TokenizationApplePayConfig extends ApplePayConfig {
  /** Explicit native wallet networks. Invalid or empty lists do not fall back to defaults. */
  supportedNetworks?: string[];
}

export interface GooglePaySuccess extends PaymentSuccess {
  /**
   * The Google Pay payment token. Google Pay does not complete the N-Genius payment:
   * submit this token to the order's `payment:google_pay` link yourself.
   */
  token: string;
}

export interface SDKConfig {
  /**
   * Show the order amount on the pay button. Native defaults differ: Android `false`,
   * iOS `true`, so set it explicitly for the same result on both.
   */
  shouldShowOrderAmount?: boolean;
  /** Ask the customer to confirm before cancelling the payment page. Default `false`. */
  shouldShowCancelAlert?: boolean;
  /** SDK language: `"en"` or `"ar"` on both platforms; `"fr"` on Android only. */
  language?: string;
}

export interface DeviceInfo {
  platform: string;
  manufacturer: string;
  model: string;
  osVersion: number;
}

export const SDK_VERSION: string;

/** Device details used for the SDK's User-Agent. Full details on Android; iOS returns a fallback. */
export function getDeviceInfo(): Promise<DeviceInfo>;

/**
 * Opens the native card payment page (card entry and 3-D Secure).
 * Resolves on `"Success"`; rejects with `{ status }` (`"Failed"`, `"Aborted"`, …) otherwise.
 */
export function initiateCardPayment(order: NGeniusOrder): Promise<PaymentSuccess>;

/** iOS only. Presents the Apple Pay sheet and completes the payment. */
export function initiateApplePay(order: NGeniusOrder, applePayConfig: ApplePayConfig): Promise<PaymentSuccess>;

/** Android only. Presents Samsung Pay and completes the payment. */
export function initiateSamsungPay(
  order: NGeniusOrder,
  merchantName: string,
  serviceId: string,
): Promise<PaymentSuccess>;

/** Android only. Returns a Google Pay token; see {@link GooglePaySuccess.token}. */
export function initiateGooglePay(order: NGeniusOrder, googlePayConfig: GooglePayConfig): Promise<GooglePaySuccess>;

/** iOS only; rejects on Android. */
export function isApplePaySupported(): Promise<boolean>;

/** Android only; rejects on iOS. */
export function isSamsungPaySupported(serviceId: string): Promise<boolean>;

/** Android only; rejects on iOS. */
export function isGooglePaySupported(googlePayConfig?: Partial<GooglePayConfig>): Promise<boolean>;

export function configureSDK(config: SDKConfig): void;

/**
 * Runs 3-D Secure 2 for a payment response obtained outside the SDK (e.g. a saved-card
 * payment made from your backend). Resolves on `"Success"`.
 */
export function executeThreeDSTwo(paymentResponse: Record<string, unknown>): Promise<PaymentSuccess>;

/** Safe response fields; PAN/CVV never enter JavaScript. */
export interface SavedCardResponse {
  tokenRef: string;
  type: 'CARD' | 'WALLET';
  walletType: 'APPLE_PAY' | 'GOOGLE_PAY' | null;
  status: 'VERIFIED' | 'AWAIT_3DS' | 'FAILED';
  cardDetails: {
    scheme: string;
    last4: string;
    expiry?: string;
    cardholderName?: string;
  } | null;
  orderReference?: string;
  paymentReference?: string;
  threeDS2?: Record<string, unknown>;
}

/** Confirmed React Native consent metadata; IP/server time are backend-owned. */
export interface TokenizationConsentData {
  status: 'COLLECTED' | 'NOT_COLLECTED';
  skippedByMerchant?: true;
  clientTimestamp: string;
  tncUrl?: string;
  locale?: 'en' | 'fr' | 'ar';
  channel: 'REACT_NATIVE';
  sdk: { name: 'react-native-ngenius'; version: string };
  device: {
    platform: 'IOS' | 'ANDROID'; osVersion: string; timezoneOffsetMinutes: number;
    /** React Native logical screen units. */
    screenWidth?: number; screenHeight?: number;
  };
}

export const UsageType: Readonly<{ ONCE_OFF: 'ONCE_OFF'; PERMANENT: 'PERMANENT' }>;
export type UsageType = (typeof UsageType)[keyof typeof UsageType];

export interface TokenizationTokenList {
  /**
   * Parsed from the response `advisedTokens`. A response without `advisedTokens` falls back to
   * the earlier `tokens` field.
   */
  tokens: SavedCardResponse[];
  page?: { number: number; size: number; totalElements: number; totalPages: number };
  tncUrl?: string;
}

/**
 * Get Session `amount` and `orderSummary` are read from `orderDetails` in the response; responses
 * without `orderDetails` fall back to the legacy top-level fields. `paymentMethods` is read from
 * the top level of the response.
 */
export interface TokenizationSession extends TokenizationTokenList, TokenizationSessionParameters {
  /** Normalized settings, including mcpEnabled derived from wire isMcpEnabled. */
  sessionParams?: TokenizationSessionParameters;
  /** Transitional response container accepted until backend naming is finalized. */
  additionalParams?: TokenizationSessionParameters;
  /**
   * Methods allowed by Get Session (top-level `paymentMethods`). When omitted, only the card form is offered.
   * When supplied, only listed methods are offered; an empty or missing list allows none.
   */
  paymentMethods?: { card?: string[]; wallet?: string[] };
  /** Legacy fallback only without uiConfig or an earlier card-number flag. Omitted policy masks PAN. */
  maskPaymentInfo?: boolean;
  /** Optional checkout amount supplied by Get Session. */
  amount?: TokenizationMoney;
  orderSummary?: TokenizationOrderDetails['orderSummary'];
}

export interface TokenizationClient {
  getSession(args: { outletRef: string; sessionRef: string }): Promise<TokenizationSession>;
  selectToken(args: { outletRef: string; sessionRef: string; tokenRef: string; currency?: string }): Promise<{ status: 'SELECTED' }>;
  /** Wallet capture requires explicit support. The built-in client is backend-pending. */
  readonly supportsAddWallet?: boolean;
  addWallet(args: {
    outletRef: string;
    sessionRef: string;
    walletType: 'APPLE_PAY' | 'GOOGLE_PAY';
    encryptedPayload: string;
    usageType: UsageType;
    consentData: TokenizationConsentData;
  }): Promise<TokenizationTokenList>;
  authenticateThreeDS(args: {
    outletRef: string; tokenRef: string; orderReference: string; paymentReference: string;
    threeDSCompInd: 'Y' | 'N' | 'U'; browserInfo: Record<string, unknown>;
  }): Promise<SavedCardResponse>;
  submitThreeDSChallengeResponse(args: {
    outletRef: string; tokenRef: string; orderReference: string; paymentReference: string;
    base64EncodedCRes: string;
  }): Promise<SavedCardResponse>;
}

export function createTokenizationClient(options: {
  baseUrl: string;
  getAccessToken: () => Promise<string>;
  transport?: (request: {
    url: string; method: string; headers: Record<string, string>; body?: unknown;
    responseMode?: 'status-only';
  }) => Promise<{ status: number; text?: string }>;
  fetchImpl?: typeof fetch;
}): TokenizationClient;

export class TokenizationApiError extends Error {
  status: number;
  code: string;
  errors: Array<Record<string, string>>;
  constructor(options: { status: number; code: string; message: string; errors?: Array<Record<string, string>> });
}

export interface TokenizationResult {
  flow: 'TOKENIZATION';
  method?: 'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY';
  status: string;
  niTokenCreated: boolean;
  savedToken: SavedCardResponse | null;
  capture: 'NATIVE_CAPTURE_DEMO' | 'REAL_TOKENIZATION_API';
  code?: string;
  error?: string;
}

export interface NgeniusTokenizationProps {
  visible?: boolean;
  /**
   * Legacy context, not needed for Card. Used for language, consent wording and non-monetary
   * native wallet context. Get Session supplies amounts, wallet currency, summary and methods.
   */
  order?: NGeniusOrder;
  /** Legacy language, consent and non-monetary wallet context. Amounts, currency and methods come from Get Session. */
  orderDetails?: TokenizationOrderDetails;
  /**
   * Can only narrow the methods allowed by Get Session; it never enables a method.
   * Include CONTINUE_SHOPPING to display the optional return action. A list containing only
   * CONTINUE_SHOPPING shows that action without narrowing the session methods.
   */
  paymentMethods?: Array<'CARD' | 'APPLE_PAY' | 'GOOGLE_PAY' | 'CONTINUE_SHOPPING'>;
  branding?: Record<string, unknown>;
  language?: string;
  tokenizationClient?: TokenizationClient;
  outletRef?: string;
  /** Session reference obtained by the merchant backend before opening the SDK. */
  sessionRef: string;
  modeConfig?: TokenizationModeConfig;
  applePayConfig?: TokenizationApplePayConfig;
  googlePayConfig?: GooglePayConfig;
  onError?: (result: TokenizationResult) => void;
  onCancel?: () => void;
  /** Merchant outcome. Terminal session errors close the SDK; recoverable errors keep it open. */
  onResult?: (result: TokenizationPaymentResult) => void;
  /** Emitted after confirmed selection and local closing, with the session reference for merchant payment. */
  onSelectionComplete?: (result: TokenizationSelectionCompletion) => void;
}

export interface TokenizationPaymentResult {
  statusCode: number;
  message: string;
  /** Available after Get Session succeeds. A 200 also requires confirmed token selection. */
  sessionID?: string;
  /** Type of the confirmed payment token. Available on a successful selection. */
  tokenType?: 'CARD' | 'WALLET';
  /**
   * Masked display values of the chosen card. Present only on a 200 for a Card whose scheme and
   * last four digits are known. Never includes the card number, expiry, CVV or token reference.
   */
  card?: TokenizationMaskedCard;
}

export interface TokenizationMaskedCard {
  /** Card scheme name as returned by the Gateway, for example "Mastercard". */
  scheme: string;
  /** Last four digits of the card number. */
  last4: string;
}

/** Values are minor units (for example AED "3910" displays as AED 39.10). */
export interface TokenizationMoney {
  currencyCode?: string;
  value?: number | string;
  formattedValue?: string;
}

export interface TokenizationOrderDetails {
  amount?: TokenizationMoney;
  language?: string;
  orderSummary?: {
    items?: Array<{
      description?: string;
      totalPrice?: TokenizationMoney;
      quantity?: number | string;
      category?: string;
    }>;
    shipping?: TokenizationMoney;
    tax?: TokenizationMoney;
    total?: TokenizationMoney;
  };
  [key: string]: unknown;
}

export interface TokenizationSelectionCompletion {
  flow: 'TOKENIZATION';
  status: 'SELECTED';
  canClose: true;
  sessionRef: string;
  /** Type of the confirmed payment token, including an advised token. */
  tokenType: 'CARD' | 'WALLET';
  /** Masked display values of the chosen card, when known. See TokenizationPaymentResult.card. */
  card?: TokenizationMaskedCard;
}

/** Local presentation settings. All other behaviour comes from Get Session. */
export interface TokenizationModeConfig {
  /** Defaults to full. Half displays a dismissible bottom sheet. */
  screenLayout?: 'full' | 'half';
  /** Defaults to on. Applies behind the half-screen sheet, with dim fallback when unavailable. */
  blur?: 'on' | 'off';
}

export interface TokenizationUiConfig {
  /** Defaults false when omitted. */
  showTermsAndConditions?: boolean;
  /** Defaults false when omitted. */
  showFinalScreen?: boolean;
  /** Defaults false when omitted; true shows native PAN digits. */
  showCardNumber?: boolean;
}

/** Get Session behaviour fields. Earlier names remain migration fallbacks. */
export interface TokenizationSessionParameters {
  /** Canonical UI configuration, with all three flags defaulting to false. */
  uiConfig?: TokenizationUiConfig;
  /** Merchant MCP enablement, default false. */
  isMcpEnabled?: boolean;
  /** Set by the merchant backend on Create Session. Add Card does not send a usage override. */
  tokenUsageType?: UsageType;
  /** @deprecated Use uiConfig.showTermsAndConditions. Acceptance is collected on the native Card Pay or wallet action. */
  showTermsAndConditions?: boolean;
  /** @deprecated Use uiConfig.showFinalScreen. Brief confirmation after selection acknowledgement, then merchant result 200. */
  showFinalScreen?: boolean;
  /** @deprecated Use uiConfig.showCardNumber. False masks native PAN input; CVV and saved card details stay masked. */
  showCardNumber?: boolean;
  /** @deprecated Legacy wallet adapter setting. Card usage is owned by Create Session tokenUsageType. */
  usageType?: UsageType;
  /** @deprecated Earlier merchant MCP enablement name. Use isMcpEnabled. */
  isMcpSelected?: boolean;
  /** Normalized MCP enablement. Currency options, quotes and transaction eligibility are separate data. */
  mcpEnabled?: boolean;
  /** Backend restrictions; the SDK displays the effective paymentMethods from Get Session. */
  offerOnly?: string[];
  /** @deprecated Compatibility with the earlier session payload. Use uiConfig.showTermsAndConditions. */
  termsAndConditions?: 'show' | 'no_show';
  /** @deprecated Use uiConfig.showFinalScreen. */
  finalScreen?: 'show' | 'no_show';
  /** @deprecated Use uiConfig.showCardNumber. */
  cardNumber?: 'show' | 'hide';
  /** @deprecated Set tokenUsageType on Create Session. */
  tokenType?: UsageType;
  /** @deprecated Wire isMcpEnabled controls merchant MCP enablement. */
  mcp?: 'enabled' | 'disabled';
}

export const NgeniusTokenization: import('react').ComponentType<NgeniusTokenizationProps>;
