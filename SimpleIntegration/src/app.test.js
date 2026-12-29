/**
 * Behaviour tests for the payment paths of the sample app. Only the network, the native SDK and the
 * local settings are mocked, so every flow goes through the real merchant backend client.
 */
import React from 'react';
import { Alert, Platform, Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import renderer, { act } from 'react-test-renderer';
import App from './app';
import * as backendConfig from './backend-config';
import * as sdk from '@network-international/react-native-ngenius';

jest.mock('axios', () => ({ post: jest.fn() }));

jest.mock('./backend-config', () => ({
  __esModule: true,
  MERCHANT_BACKEND_URL: 'https://shop.example.invalid',
  getShopperSession: jest.fn(),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => null),
  removeItem: jest.fn(async () => null),
}));

jest.mock('@network-international/react-native-ngenius', () => ({
  configureSDK: jest.fn(),
  initiateCardPayment: jest.fn(async () => ({ status: 'Success' })),
  initiateSamsungPay: jest.fn(async () => ({ status: 'Success' })),
  initiateApplePay: jest.fn(async () => ({ status: 'Success' })),
  initiateGooglePay: jest.fn(async () => ({ status: 'Success', token: 'google-pay-token' })),
  isApplePaySupported: jest.fn(async () => true),
  isSamsungPaySupported: jest.fn(async () => true),
  isGooglePaySupported: jest.fn(async () => true),
}));

const ORDER = {
  reference: 'order-1',
  type: 'SINGLE',
  action: 'SALE',
  amount: { currencyCode: 'AED', value: 100 },
  _links: {
    payment: { href: 'https://paypage.example.invalid/?code=one-time-code' },
    'payment-authorization': { href: 'https://gateway.example.invalid/authorize' },
  },
};
const GOOGLE_PAY = {
  merchantName: 'Example Shop', gateway: 'example-gateway', gatewayMerchantId: 'example-id', environment: 'TEST',
};
const CARD = 'Pay 1 AED using Card';
const APPLE_PAY = 'Pay 1 AED using Apple Pay';
const SAMSUNG_PAY = 'Pay 1 AED using Samsung Pay';
const GOOGLE_PAY_LABEL = 'Pay 1 AED using Google Pay';

const SUBMITTED = ['Payment submitted', 'Awaiting confirmation'];
const PAYMENT_METHODS = [
  ['ios', CARD, 'initiateCardPayment'],
  ['android', CARD, 'initiateCardPayment'],
  ['ios', APPLE_PAY, 'initiateApplePay'],
  ['android', SAMSUNG_PAY, 'initiateSamsungPay'],
  ['android', GOOGLE_PAY_LABEL, 'initiateGooglePay'],
];
// Google Pay hands over a token only; every other method sends the payment from inside the SDK.
const SDK_PAYMENT_METHODS = PAYMENT_METHODS.filter(([, label]) => label !== GOOGLE_PAY_LABEL);

const httpError = (status, data) => Object.assign(new Error(`Request failed with status code ${status}`), {
  name: 'AxiosError',
  config: { headers: { Authorization: 'Bearer shopper-session' } },
  response: { status, data },
});

const renderApp = async (os) => {
  Platform.OS = os;
  let tree;
  await act(async () => {
    tree = renderer.create(<App />);
  });
  return tree.root;
};

const press = async (root, label) => {
  const [button] = root.findAll((node) => typeof node.props.onPressOut === 'function'
    && node.props.children?.props?.children === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  await act(async () => {
    await button.props.onPressOut();
  });
};

describe('sample app payments', () => {
  const originalOS = Platform.OS;
  let alertSpy;
  let logSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    backendConfig.MERCHANT_BACKEND_URL = 'https://shop.example.invalid';
    backendConfig.getShopperSession.mockResolvedValue('shopper-session');
    axios.post.mockReset();
    axios.post.mockResolvedValue({ data: { order: ORDER, googlePay: GOOGLE_PAY } });
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  const alerts = () => alertSpy.mock.calls.map(([title, message]) => [title, message]);

  afterEach(() => {
    const shown = JSON.stringify(alerts());
    Platform.OS = originalOS;
    alertSpy.mockRestore();
    logSpy.mockRestore();
    // No backend can confirm a payment yet, so no test may ever see one reported as paid.
    expect(shown).not.toMatch(/success|\bpaid\b/i);
  });

  it.each(PAYMENT_METHODS)('%s: "%s" gets its order from the merchant backend', async (os, label, method) => {
    await press(await renderApp(os), label);

    const [url, body, config] = axios.post.mock.calls[0];
    expect(url).toBe('https://shop.example.invalid/checkout');
    expect(body).toEqual({ productId: 'sample-1-aed' });
    expect(config.headers.Authorization).toBe('Bearer shopper-session');
    expect(sdk[method]).toHaveBeenCalledTimes(1);
    expect(sdk[method].mock.calls[0][0]).toEqual(ORDER);
  });

  describe('payment result (DC-3997)', () => {
    it.each(PAYMENT_METHODS)('%s: "%s" awaits confirmation after the SDK succeeds', async (os, label) => {
      await press(await renderApp(os), label);
      expect(alerts()).toEqual([SUBMITTED]);
    });

    it.each([200, 202])('Google Pay awaits confirmation when the backend answers HTTP %i', async (status) => {
      axios.post.mockResolvedValueOnce({ data: { order: ORDER, googlePay: GOOGLE_PAY } })
        .mockResolvedValueOnce({ status, data: { state: 'CAPTURED' } });
      await press(await renderApp('android'), GOOGLE_PAY_LABEL);
      expect(alerts()).toEqual([SUBMITTED]);
    });

    it.each(PAYMENT_METHODS)('%s: "%s" shows a cancelled payment', async (os, label, method) => {
      sdk[method].mockRejectedValueOnce({ status: 'Aborted' });
      await press(await renderApp(os), label);
      expect(alerts()).toEqual([['Payment cancelled', 'The payment was closed before it was completed.']]);
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    // The SDK reports a decline and a lost response with the same status.
    it.each(SDK_PAYMENT_METHODS)('%s: "%s" shows a failed payment without inviting a retry', async (os, label, method) => {
      sdk[method].mockRejectedValueOnce({ status: 'Failed', error: 'gateway detail' });
      await press(await renderApp(os), label);
      expect(alerts()).toEqual([['Payment failed', expect.stringContaining('check the order before trying again')]]);
      expect(JSON.stringify([alertSpy.mock.calls, logSpy.mock.calls])).not.toContain('gateway detail');
    });

    it.each(SDK_PAYMENT_METHODS)('%s: "%s" does not guess an unknown result', async (os, label, method) => {
      const root = await renderApp(os);
      const results = [{ status: 'PostAuthReview' }, { status: 'PartiallyAuthorised' }, {}, undefined, new Error('timeout')];
      for (const result of results) {
        sdk[method].mockRejectedValueOnce(result);
        await press(root, label);
      }
      expect(alerts().map(([title]) => title)).toEqual(results.map(() => 'Payment not confirmed'));
    });

    it.each(['PaymentFailed', 'Error', 'Not Supported'])('shows that nothing was sent when the SDK refuses with "%s"', async (status) => {
      sdk.initiateCardPayment.mockRejectedValueOnce({ status });
      await press(await renderApp('ios'), CARD);
      expect(alerts()).toEqual([['Payment not started', 'The payment could not be started. Nothing was charged.']]);
    });

    it.each([
      ['fails', () => Promise.reject({ status: 'Failed', error: 'google detail' })],
      ['returns no token', () => Promise.resolve({ status: 'Success' })],
    ])('sends nothing when Google Pay %s', async (_name, result) => {
      sdk.initiateGooglePay.mockImplementationOnce(result);
      await press(await renderApp('android'), GOOGLE_PAY_LABEL);
      expect(alerts().map(([title]) => title)).toEqual(['Payment not started']);
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['a timeout', new Error('timeout')], ['HTTP 504', httpError(504)],
    ])('Google Pay is not confirmed after %s, and the token is not sent again', async (_name, error) => {
      axios.post.mockResolvedValueOnce({ data: { order: ORDER, googlePay: GOOGLE_PAY } }).mockRejectedValueOnce(error);
      await press(await renderApp('android'), GOOGLE_PAY_LABEL);
      expect(alerts()).toEqual([
        ['Payment not confirmed', 'The payment may have been taken. Check the order before trying again.'],
      ]);
      expect(axios.post).toHaveBeenCalledTimes(2);
      expect(sdk.initiateGooglePay).toHaveBeenCalledTimes(1);
    });
  });

  it('sends the Google Pay token to the backend, using the settings it returned', async () => {
    await press(await renderApp('android'), GOOGLE_PAY_LABEL);

    expect(sdk.initiateGooglePay).toHaveBeenCalledWith(ORDER, GOOGLE_PAY);
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post.mock.calls[1].slice(0, 2)).toEqual([
      'https://shop.example.invalid/checkout/order-1/google-pay', { token: 'google-pay-token' },
    ]);
  });

  it('stops Google Pay when the backend returns no settings for it', async () => {
    axios.post.mockResolvedValue({ data: { order: ORDER } });
    await press(await renderApp('android'), GOOGLE_PAY_LABEL);
    expect(sdk.initiateGooglePay).not.toHaveBeenCalled();
    expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Google Pay unavailable']);
  });

  it.each([
    ['ios', CARD], ['ios', APPLE_PAY], ['android', SAMSUNG_PAY], ['android', GOOGLE_PAY_LABEL],
  ])('%s: "%s" shows a setup error when the backend is not configured', async (os, label) => {
    backendConfig.MERCHANT_BACKEND_URL = '';
    await press(await renderApp(os), label);

    expect(axios.post).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Checkout is not set up');
    expect(alertSpy.mock.calls[0][1]).toContain('MERCHANT_BACKEND_URL');
  });

  describe('saved card left by an earlier version', () => {
    const LEGACY_CARD = JSON.stringify({
      cardToken: 'stored-card-token', maskedPan: '411111******1111', expiry: '2030-01', cardholderName: 'Test Shopper', scheme: 'VISA',
    });
    let stored;

    // Backs the storage mock with real entries, so the tests see what is left after a start.
    beforeEach(() => {
      stored = new Map([['SAVE_CARD_KEY', LEGACY_CARD], ['OTHER_KEY', 'keep me']]);
      AsyncStorage.getItem.mockImplementation(async (key) => stored.get(key) ?? null);
      AsyncStorage.setItem.mockImplementation(async (key, value) => { stored.set(key, value); });
      AsyncStorage.removeItem.mockImplementation(async (key) => { stored.delete(key); });
    });

    afterEach(() => {
      AsyncStorage.getItem.mockReset();
      AsyncStorage.setItem.mockReset();
      AsyncStorage.removeItem.mockReset();
    });

    const shownTexts = (root) => root.findAllByType(Text).map((node) => String(node.props.children));

    const expectNoSavedCard = (root) => {
      const texts = shownTexts(root);
      expect(texts).toContain('Saved cards are unavailable until a merchant backend is connected.');
      expect(texts.join()).not.toMatch(/411111|Test Shopper|Visa/i);
      expect(AsyncStorage.getItem).not.toHaveBeenCalled();
      expect(AsyncStorage.setItem).not.toHaveBeenCalled();
      const output = JSON.stringify([axios.post.mock.calls, alertSpy.mock.calls, logSpy.mock.calls]);
      expect(output).not.toMatch(/stored-card-token|411111/);
    };

    it.each(['ios', 'android'])('%s: is deleted at start without being read, shown or used', async (os) => {
      const root = await renderApp(os);

      expect(AsyncStorage.removeItem.mock.calls).toEqual([['SAVE_CARD_KEY']]);
      expect([...stored]).toEqual([['OTHER_KEY', 'keep me']]);
      await press(root, CARD);
      expect(sdk.initiateCardPayment.mock.calls).toEqual([[ORDER]]);
      expectNoSavedCard(root);
    });

    it.each([
      ['missing', undefined], ['corrupt', '{"cardToken":'], ['already reset by the old app', 'null'],
    ])('%s entry: handled at start, also on the next one', async (_name, entry) => {
      stored.delete('SAVE_CARD_KEY');
      if (entry !== undefined) {
        stored.set('SAVE_CARD_KEY', entry);
      }
      await renderApp('ios');
      const root = await renderApp('ios');

      expect(AsyncStorage.removeItem.mock.calls).toEqual([['SAVE_CARD_KEY'], ['SAVE_CARD_KEY']]);
      expect([...stored]).toEqual([['OTHER_KEY', 'keep me']]);
      expect(logSpy).not.toHaveBeenCalled();
      expectNoSavedCard(root);
    });

    it('stays unavailable when deletion fails, and is deleted on the next start', async () => {
      AsyncStorage.removeItem.mockRejectedValueOnce(new Error(`Could not delete ${LEGACY_CARD}`));
      const root = await renderApp('ios');

      expect(stored.has('SAVE_CARD_KEY')).toBe(true);
      expect(logSpy.mock.calls).toEqual([['[Saved card cleanup error]', { name: 'Error' }]]);
      await press(root, CARD);
      expect(sdk.initiateCardPayment.mock.calls).toEqual([[ORDER]]);
      expectNoSavedCard(root);

      await renderApp('ios');
      expect([...stored]).toEqual([['OTHER_KEY', 'keep me']]);
    });

    it('does not hide the setup error when the backend is not configured', async () => {
      backendConfig.MERCHANT_BACKEND_URL = '';
      const root = await renderApp('ios');
      await press(root, CARD);

      expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Checkout is not set up']);
      expect(sdk.initiateCardPayment).not.toHaveBeenCalled();
      expectNoSavedCard(root);
    });
  });

  it('keeps backend responses and the shopper session out of alerts and logs', async () => {
    axios.post.mockRejectedValue(httpError(500, { detail: 'card 4111111111111111 token tok_abc123' }));
    await press(await renderApp('ios'), CARD);

    expect(logSpy).toHaveBeenCalledWith('[Payment error]', { name: 'CheckoutError', status: 500 });
    const output = JSON.stringify([alertSpy.mock.calls, logSpy.mock.calls]);
    ['tok_abc123', '4111111111111111', 'shopper-session', 'status code 500'].forEach((secret) => {
      expect(output).not.toContain(secret);
    });
  });

  it('shows only a generic error when the native payment fails (DC-3998)', async () => {
    sdk.initiateCardPayment.mockRejectedValueOnce(httpError(500, { detail: 'token tok_abc123' }));
    await press(await renderApp('ios'), CARD);

    expect(alertSpy.mock.calls.map(([title, message]) => [title, message])).toEqual([
      ['Payment not confirmed', 'The payment may have been taken. Check the order before trying again.'],
    ]);
    expect(logSpy).toHaveBeenCalledWith('[Payment error]', { name: 'AxiosError', status: 500 });
    expect(JSON.stringify([alertSpy.mock.calls, logSpy.mock.calls])).not.toContain('tok_abc123');
  });
});
