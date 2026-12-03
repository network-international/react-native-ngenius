jest.mock('react-native', () => ({
  Modal: 'Modal', Platform: { OS: 'android', Version: 35 },
  Dimensions: { get: () => ({ width: 412, height: 915 }) },
}));
jest.mock('../ui/TokenizationScreen', () => 'TokenizationScreen');
jest.mock('../ui/TokenizationPresentation', () => ({ children }) => children);
jest.mock('../nativeWallets', () => ({ captureApplePayToken: jest.fn(), captureGooglePayToken: jest.fn() }));
jest.mock('../nativeCards', () => ({ startNativeCardTokenization: jest.fn() }));
jest.mock('../../nativePayments', () => ({
  initiateCardPayment: jest.fn(), initiateApplePay: jest.fn(), initiateGooglePay: jest.fn(),
  isApplePaySupported: jest.fn(), isGooglePaySupported: jest.fn(),
}));
jest.mock('../session', () => {
  const actual = jest.requireActual('../session');
  return { ...actual, createTokenizationSession: jest.fn(() => {
    const session = actual.createTokenizationSession();
    jest.spyOn(session, 'setAccepted');
    return session;
  }) };
});

const React = require('react');
const renderer = require('react-test-renderer');
const { act } = renderer;
const { Platform } = require('react-native');
const Component = require('../NgeniusTokenization').default;
const { startNativeCardTokenization } = require('../nativeCards');
const { createTokenizationSession } = require('../session');
const native = require('../../nativePayments');
const { captureApplePayToken, captureGooglePayToken } = require('../nativeWallets');
const { UsageType } = require('../usageType');
const order = { action: 'VERIFY', paymentMethods: { card: ['VISA'], wallet: ['GOOGLE_PAY', 'APPLE_PAY'] } };
const card = { tokenRef: '8a880dc0-d2d2-4067-bcb1-b08d1690b26e', type: 'CARD', status: 'VERIFIED', cardDetails: { scheme: 'VISA', last4: '1234', expiry: '2031-07' } };
const wallet = walletType => ({ ...card, tokenRef: 'new-wallet-token', type: 'WALLET', walletType });
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { resolve, promise }; };
const flush = async () => { for (let i = 0; i < 15; i += 1) await Promise.resolve(); };
let tree, props;
const screen = () => tree.root.findByType('TokenizationScreen').props;
const modal = () => tree.root.findByType('Modal').props;
const session = () => createTokenizationSession.mock.results[createTokenizationSession.mock.results.length - 1].value;
const sessionPaymentMethods = { card: ['VISA'], wallet: ['GOOGLE_PAY', 'APPLE_PAY'] };
const defaultClient = () => ({
  createSession: jest.fn(),
  getSession: jest.fn().mockResolvedValue({ tokens: [], tncUrl: 'https://backend.example/terms', paymentMethods: sessionPaymentMethods, amount: { currencyCode: 'AED' }, uiConfig: { showTermsAndConditions: true } }),
  supportsAddWallet: true,
  addWallet: jest.fn(async ({ walletType }) => ({ tokens: [wallet(walletType)] })),
  selectToken: jest.fn().mockResolvedValue({ status: 'SELECTED' }),
});
const open = async (extra = {}) => {
  props = {
    visible: true, order, paymentMethods: ['CARD', 'APPLE_PAY', 'GOOGLE_PAY'], outletRef: 'outlet', sessionRef: 'session-1',
    tokenizationClient: defaultClient(),
    onSuccess: jest.fn(), onError: jest.fn(), onCancel: jest.fn(), ...extra,
  };
  await act(async () => { tree = renderer.create(React.createElement(Component, props)); await flush(); });
};
const update = async extra => {
  props = { ...props, ...extra };
  await act(async () => { tree.update(React.createElement(Component, props)); await flush(); });
};
const select = async method => {
  await act(async () => { screen().onSelectMethod(method); await flush(); });
};
const dismissRnModal = async () => {
  await act(async () => { modal().onDismiss(); await flush(); });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-06T08:00:00.000Z'));
  jest.clearAllMocks();
  Platform.OS = 'android';
  startNativeCardTokenization.mockReset().mockImplementation(() => ({ promise: new Promise(() => {}), cancel: jest.fn() }));
  captureGooglePayToken.mockReset().mockResolvedValue({ token: 'opaque-wallet' });
  native.isApplePaySupported.mockReset().mockResolvedValue(true);
  native.isGooglePaySupported.mockReset().mockResolvedValue(true);
  captureApplePayToken.mockReset().mockResolvedValue({ token: 'opaque-wallet' });
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = undefined;
  jest.clearAllTimers();
  jest.useRealTimers();
});

it.each([true, false])('loads consent from Get Session without acceptance on open (%s)', async showTermsAndConditions => {
  const client = defaultClient();
  client.getSession.mockResolvedValue({ tokens: [], tncUrl: 'https://backend.example/terms', showTermsAndConditions });
  await open({ tokenizationClient: client });
  expect(props.tokenizationClient.createSession).not.toHaveBeenCalled();
  expect(props.tokenizationClient.getSession).toHaveBeenCalledWith({
    outletRef: 'outlet', sessionRef: 'session-1',
  });
  expect(screen().consent).toEqual(showTermsAndConditions === false ? null : { key: undefined, url: 'https://backend.example/terms', diagnostic: undefined });
  expect(screen().onConsentChange).toBeUndefined();
  expect(session().acceptanceTimestamp()).toBeUndefined();
});

it('prepares Card consent only when the valid native Pay action requests it', async () => {
  await open({ language: 'fr' });
  jest.setSystemTime(new Date('2026-11-06T08:01:02.003Z'));
  const click = screen().onSelectMethod;
  await act(async () => { click('CARD'); click('CARD'); await flush(); });
  expect(startNativeCardTokenization).toHaveBeenCalledTimes(1);
  const cardPay = startNativeCardTokenization.mock.calls[0][0];
  expect(cardPay.presentation.consent.url).toBe('https://backend.example/terms');
  jest.setSystemTime(new Date('2026-11-06T08:02:30.003Z'));
  const clickConsent = cardPay.getConsentData();
  expect(clickConsent).toMatchObject({
    status: 'COLLECTED', clientTimestamp: '2026-11-06T08:02:30.003Z',
    tncUrl: 'https://backend.example/terms', locale: 'fr', channel: 'REACT_NATIVE',
    sdk: { name: 'react-native-ngenius', version: require('../../version').SDK_VERSION },
    device: { platform: 'ANDROID', osVersion: '35', screenWidth: 412, screenHeight: 915 },
  });
  expect(clickConsent).not.toHaveProperty('skippedByMerchant');
});

it.each([
  ['APPLE_PAY', undefined, UsageType.PERMANENT],
  ['GOOGLE_PAY', UsageType.ONCE_OFF, UsageType.ONCE_OFF],
])('records %s click time, uses the configured token type and blocks duplicates', async (method, tokenType, usageType) => {
  Platform.OS = method === 'APPLE_PAY' ? 'ios' : 'android';
  const capture = deferred();
  const fn = method === 'APPLE_PAY' ? captureApplePayToken : captureGooglePayToken;
  fn.mockReturnValueOnce(capture.promise);
  const client = defaultClient();
  const response = await client.getSession();
  client.getSession.mockResolvedValue({ ...response, usageType: tokenType });
  client.getSession.mockClear();
  await open({ tokenizationClient: client });
  jest.setSystemTime(new Date('2026-11-06T08:02:00.000Z'));
  const click = screen().onSelectMethod;
  await act(async () => { click(method); click(method); await flush(); });
  if (Platform.OS === 'ios') {
    expect(fn).not.toHaveBeenCalled();
    await dismissRnModal();
    await dismissRnModal();
  }
  expect(fn).toHaveBeenCalledTimes(1);
  jest.setSystemTime(new Date('2026-11-06T08:05:00.000Z'));
  await act(async () => { capture.resolve({ token: 'opaque-wallet' }); await flush(); });
  expect(props.tokenizationClient.addWallet).toHaveBeenCalledTimes(1);
  expect(props.tokenizationClient.addWallet).toHaveBeenCalledWith({
    outletRef: 'outlet', sessionRef: 'session-1', walletType: method,
    encryptedPayload: 'opaque-wallet', usageType,
    consentData: expect.objectContaining({ status: 'COLLECTED', clientTimestamp: '2026-11-06T08:02:00.000Z' }),
  });
  expect(screen().savedTokens.tokens).toEqual([wallet(method)]);
  expect(screen().selectedTokenRef).toBeNull();
  expect(props.tokenizationClient.createSession).not.toHaveBeenCalled();
  expect(props.tokenizationClient.getSession).toHaveBeenCalledTimes(1);
  expect(props.tokenizationClient.selectToken).toHaveBeenCalledWith({
    outletRef: 'outlet', sessionRef: 'session-1', tokenRef: 'new-wallet-token',
  });
  expect(native.initiateCardPayment).not.toHaveBeenCalled();
  expect(native.initiateApplePay).not.toHaveBeenCalled();
});

it.each(['APPLE_PAY', 'GOOGLE_PAY'])('hides session-allowed %s while wallet tokenization is backend-pending', async method => {
  Platform.OS = method === 'APPLE_PAY' ? 'ios' : 'android';
  const tokenizationClient = { ...defaultClient(), supportsAddWallet: false };
  await open({ tokenizationClient });
  expect(screen().methods).toEqual(['CARD']);
  await select(method);
  expect(modal().visible).toBe(true);
  expect(captureApplePayToken).not.toHaveBeenCalled();
  expect(captureGooglePayToken).not.toHaveBeenCalled();
  expect(tokenizationClient.addWallet).not.toHaveBeenCalled();
  expect(props.onError).not.toHaveBeenCalled();
  expect(session().acceptanceTimestamp()).toBeUndefined();
});

it('keeps server showTermsAndConditions=false consent NOT_COLLECTED with a request-time timestamp and no terms/locale', async () => {
  const capture = deferred();
  captureGooglePayToken.mockReturnValueOnce(capture.promise);
  const client = defaultClient();
  client.getSession.mockResolvedValue({ tokens: [], paymentMethods: sessionPaymentMethods, amount: { currencyCode: 'AED' }, showTermsAndConditions: false });
  await open({ tokenizationClient: client, language: 'ar', skipConsent: false });
  await select('GOOGLE_PAY');
  expect(session().acceptanceTimestamp()).toBeUndefined();
  jest.setSystemTime(new Date('2026-11-06T08:07:00.000Z'));
  await act(async () => { capture.resolve({ token: 'opaque-wallet' }); await flush(); });
  const data = props.tokenizationClient.addWallet.mock.calls[0][0].consentData;
  expect(data).toMatchObject({ status: 'NOT_COLLECTED', skippedByMerchant: true, clientTimestamp: '2026-11-06T08:07:00.000Z' });
  expect(data).not.toHaveProperty('tncUrl');
  expect(data).not.toHaveProperty('locale');
});

it.each([undefined, 'javascript:alert(1)'])('preserves the existing optional-URL contract without inventing terms (%p)', async tncUrl => {
  await open({ tokenizationClient: {
    ...defaultClient(),
    getSession: jest.fn().mockResolvedValue({ tokens: [], tncUrl, paymentMethods: sessionPaymentMethods, amount: { currencyCode: 'AED' }, uiConfig: { showTermsAndConditions: true } }),
  } });
  expect(screen().consent.url).toBeNull();
  await select('GOOGLE_PAY');
  expect(props.tokenizationClient.addWallet).toHaveBeenCalledTimes(1);
  const data = props.tokenizationClient.addWallet.mock.calls[0][0].consentData;
  expect(data.status).toBe('COLLECTED');
  expect(data).not.toHaveProperty('tncUrl');
});

it('does not collect from list refresh, saved-row selection or confirming an existing token', async () => {
  await open();
  props.tokenizationClient.getSession.mockResolvedValue({ tokens: [card], tncUrl: 'https://backend.example/terms' });
  await act(async () => { screen().onRetrySavedTokens(); await flush(); });
  act(() => screen().onSelectToken(card.tokenRef));
  await act(async () => { screen().onConfirmSavedToken(card.tokenRef); await flush(); });
  expect(props.tokenizationClient.selectToken).toHaveBeenCalledTimes(1);
  expect(startNativeCardTokenization).not.toHaveBeenCalled();
});

it('ignores loading, unavailable method and prior-launch click handlers without collecting consent', async () => {
  const first = deferred();
  await open({ tokenizationClient: {
    ...defaultClient(),
    getSession: jest.fn().mockReturnValueOnce(first.promise).mockResolvedValue({ tokens: [] }),
  } });
  await select('CARD');
  await act(async () => { first.resolve({ tokens: [], tncUrl: 'https://backend.example/terms' }); await flush(); });
  await select('APPLE_PAY'); // Unsupported on the current Android platform.
  await select('UNKNOWN');
  const previousClick = screen().onSelectMethod;
  await update({ visible: false });
  await update({ visible: true });
  await act(async () => { previousClick('CARD'); await flush(); });
  expect(startNativeCardTokenization).not.toHaveBeenCalled();
});

it('rejects stale consent-mode and terms-context handlers before recording acceptance', async () => {
  const client = defaultClient();
  client.getSession.mockResolvedValue({ tokens: [], showTermsAndConditions: false });
  await open({ tokenizationClient: client });
  const skippedClick = screen().onSelectMethod;
  client.getSession.mockResolvedValue({ tokens: [], tncUrl: 'https://backend.example/terms', showTermsAndConditions: true });
  await act(async () => { screen().onRetrySavedTokens(); await flush(); });
  await act(async () => { skippedClick('CARD'); await flush(); });
  const oldTermsClick = screen().onSelectMethod;
  props.tokenizationClient.getSession.mockResolvedValue({ tokens: [], tncUrl: 'https://new.example/terms', uiConfig: { showTermsAndConditions: true } });
  await act(async () => { screen().onRetrySavedTokens(); await flush(); });
  await act(async () => { oldTermsClick('CARD'); await flush(); });
  await select('CARD');
  expect(startNativeCardTokenization.mock.calls[0][0].getConsentData().tncUrl).toBe('https://new.example/terms');
});

it.each(['Aborted', 'Failed'])('records a fresh click timestamp after a wallet %s retry', async status => {
  captureGooglePayToken.mockRejectedValueOnce({ status });
  await open();
  await select('GOOGLE_PAY');
  expect(props.tokenizationClient.addWallet).not.toHaveBeenCalled();
  if (status === 'Aborted') {
    expect(session().acceptanceTimestamp()).toBeUndefined();
  }
  jest.setSystemTime(new Date('2026-11-06T08:11:12.013Z'));
  await select('GOOGLE_PAY');
  expect(props.tokenizationClient.addWallet.mock.calls[0][0].consentData.clientTimestamp).toBe('2026-11-06T08:11:12.013Z');
});

it('uses the new native Pay time after returning from Card Back', async () => {
  const back = deferred();
  startNativeCardTokenization.mockReturnValueOnce({ promise: back.promise, cancel: jest.fn() });
  await open();
  await select('CARD');
  await act(async () => { back.resolve({ state: 'READY' }); await flush(); });
  expect(session().acceptanceTimestamp()).toBeUndefined();
  jest.setSystemTime(new Date('2026-11-06T08:12:00.000Z'));
  await select('CARD');
  expect(startNativeCardTokenization.mock.calls[1][0].getConsentData().clientTimestamp).toBe('2026-11-06T08:12:00.000Z');
});

it.each(['close', 'outlet', 'session', 'unmount'])('invalidates acceptance and outstanding wallet work on %s', async boundary => {
  const capture = deferred();
  captureGooglePayToken.mockReturnValueOnce(capture.promise);
  await open();
  await select('GOOGLE_PAY');
  if (boundary === 'unmount') { act(() => tree.unmount()); tree = undefined; }
  else if (boundary === 'close') { await update({ visible: false }); await update({ visible: true }); }
  else if (boundary === 'outlet') await update({ outletRef: 'outlet-2' });
  else await update({ sessionRef: 'session-2' });
  expect(session().acceptanceTimestamp()).toBeUndefined();
  await act(async () => { capture.resolve({ token: 'opaque-wallet' }); await flush(); });
  expect(props.tokenizationClient.addWallet).not.toHaveBeenCalled();
  expect(props.onSuccess).not.toHaveBeenCalled();
  expect(props.onError).not.toHaveBeenCalled();
});

it('does not collect on cancel and rejects a cancelled-session click', async () => {
  await open();
  const oldClick = screen().onSelectMethod;
  act(() => screen().onCancel());
  await act(async () => { oldClick('CARD'); await flush(); });
  expect(props.onCancel).toHaveBeenCalledTimes(1);
  expect(session().acceptanceTimestamp()).toBeUndefined();
});

it('cancels the open iOS Card form when the host closes the session', async () => {
  Platform.OS = 'ios';
  const cancel = jest.fn();
  const card = deferred();
  startNativeCardTokenization.mockReturnValueOnce({ promise: card.promise, cancel });
  await open();
  await select('CARD');
  await update({ visible: false });
  await act(async () => { card.resolve({ state: 'READY' }); await flush(); });
  expect(startNativeCardTokenization).toHaveBeenCalledTimes(1);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(session().acceptanceTimestamp()).toBeUndefined();
});

it('uses non-monetary orderDetails context and takes wallet currency and methods from Get Session', async () => {
  const details = { language: 'ar', amount: { currencyCode: 'AED', value: '3910' }, paymentMethods: { card: [], wallet: ['APPLE_PAY'] } };
  const client = defaultClient();
  client.getSession.mockResolvedValue({
    tokens: [], amount: { currencyCode: 'USD', value: '5490' }, paymentMethods: { card: ['VISA'], wallet: ['GOOGLE_PAY'] },
  });
  await open({ orderDetails: details, order: { language: 'fr', amount: { currencyCode: 'USD', value: 100 } },
    paymentMethods: undefined, tokenizationClient: client });
  expect(screen().language).toBe('ar');
  expect(screen().orderSummary.amount).toMatchObject({ currencyCode: 'USD', value: '5490', formattedValue: '54.90' });
  expect(screen().methods).toEqual(['CARD', 'GOOGLE_PAY']);
  await select('GOOGLE_PAY');
  expect(captureGooglePayToken).toHaveBeenCalledWith({ ...details, amount: { currencyCode: 'USD', value: 0, formattedValue: '0.00' } }, undefined);
  expect(details.amount.value).toBe('3910');
});

it.each(['outlet', 'reopen'])('keeps non-monetary wallet context on its snapshot and uses each current session currency after %s', async boundary => {
  const first = { language: 'en', amount: { currencyCode: 'AED', value: '100' } };
  const next = { language: 'en', amount: { currencyCode: 'USD', value: '250' } };
  const client = defaultClient();
  client.getSession.mockResolvedValueOnce({ tokens: [], amount: { currencyCode: 'BHD' }, paymentMethods: sessionPaymentMethods })
    .mockResolvedValue({ tokens: [], amount: { currencyCode: 'JPY' }, paymentMethods: sessionPaymentMethods });
  await open({ orderDetails: first, tokenizationClient: client });
  await update({ orderDetails: next, language: 'fr' });
  expect(screen().language).toBe('fr');
  expect(screen().orderSummary).toBeNull();
  await select('GOOGLE_PAY');
  expect(captureGooglePayToken).toHaveBeenLastCalledWith({
    ...first, amount: { currencyCode: 'BHD', value: 0, formattedValue: '0.000' },
  }, undefined);

  if (boundary === 'reopen') {
    await update({ visible: false });
    await update({ visible: true });
  } else await update({ outletRef: 'outlet-2' });
  expect(screen().orderSummary).toBeNull();
  await select('GOOGLE_PAY');
  expect(captureGooglePayToken).toHaveBeenLastCalledWith({
    ...next, amount: { currencyCode: 'JPY', value: 0, formattedValue: '0' },
  }, undefined);
});

it.each(['outlet', 'reopen'])('keeps saving terms on the active order snapshot until %s while refreshing backend links', async boundary => {
  const first = { amount: { currencyCode: 'AED', value: '3910' } };
  const recurring = { ...first, type: 'RECURRING', merchantAttributes: { paymentModel: 'subscription' } };
  await open({ orderDetails: first });
  expect(screen().consent.key).toBeUndefined();
  await update({ orderDetails: recurring, language: 'ar' });
  expect(screen().language).toBe('ar');
  expect(screen().consent.key).toBeUndefined();
  props.tokenizationClient.getSession.mockResolvedValue({ tokens: [], tncUrl: 'https://new.example/terms', uiConfig: { showTermsAndConditions: true } });
  await act(async () => { screen().onRetrySavedTokens(); await flush(); });
  expect(screen().consent).toMatchObject({ key: undefined, url: 'https://new.example/terms' });

  if (boundary === 'reopen') {
    await update({ visible: false });
    await update({ visible: true });
  } else await update({ outletRef: 'outlet-2' });
  expect(screen().consent).toMatchObject({ key: 'SUBSCRIPTION_TERMS_AND_CONDITIONS', url: 'https://new.example/terms' });
  expect(screen().language).toBe('ar');
  await select('CARD');
  expect(startNativeCardTokenization.mock.calls[0][0].getConsentData()).toMatchObject({
    status: 'COLLECTED', locale: 'ar', tncUrl: 'https://new.example/terms',
  });
});

it.each(['invalid', [], 42])('captures from session currency without a hidden legacy wallet order when explicit orderDetails is invalid (%p)', async orderDetails => {
  await open({ orderDetails, order: { amount: { currencyCode: 'AED', value: '3910' } } });
  expect(screen().orderSummary).toBeNull();
  await select('GOOGLE_PAY');
  expect(captureGooglePayToken).toHaveBeenCalledWith({ amount: { currencyCode: 'AED', value: 0, formattedValue: '0.00' } }, undefined);
  expect(props.tokenizationClient.addWallet).toHaveBeenCalledTimes(1);
  expect(props.onError).not.toHaveBeenCalled();
});

it.each([undefined, null])('keeps only non-monetary legacy order context when orderDetails is absent (%p)', async orderDetails => {
  const legacy = { language: 'ar', amount: { currencyCode: 'USD', value: '3910' } };
  await open({ orderDetails, order: legacy });
  expect(screen().orderSummary).toBeNull();
  await select('GOOGLE_PAY');
  expect(captureGooglePayToken).toHaveBeenCalledWith({
    ...legacy, amount: { currencyCode: 'AED', value: 0, formattedValue: '0.00' },
  }, undefined);
});

it.each([
  [{ language: 'fr', orderDetails: { language: 'ar' }, order: { language: 'en' } }, 'fr'],
  [{ orderDetails: { language: 'ar' }, order: { language: 'fr' } }, 'ar'],
  [{ orderDetails: {}, order: { language: 'fr' } }, 'fr'],
  [{ order: undefined }, 'en'],
])('resolves explicit, details, legacy and fallback language without fabricating order data (%#)', async (extra, expected) => {
  await open(extra);
  expect(screen().language).toBe(expected);
  expect(screen().orderSummary).toBeNull();
});
