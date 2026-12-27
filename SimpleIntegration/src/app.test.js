/**
 * Behaviour tests for the payment paths of the sample app. Only the network, the native SDK and the
 * local settings are mocked, so every flow goes through the real merchant backend client.
 */
import React from 'react';
import { Alert, Platform, Switch } from 'react-native';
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
}));

jest.mock('@network-international/react-native-ngenius', () => ({
  configureSDK: jest.fn(),
  initiateCardPayment: jest.fn(async () => undefined),
  initiateSamsungPay: jest.fn(async () => undefined),
  initiateApplePay: jest.fn(async () => undefined),
  initiateGooglePay: jest.fn(async () => ({ token: 'google-pay-token' })),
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

  afterEach(() => {
    Platform.OS = originalOS;
    alertSpy.mockRestore();
    logSpy.mockRestore();
  });

  it.each([
    ['ios', CARD, 'initiateCardPayment'],
    ['android', CARD, 'initiateCardPayment'],
    ['ios', APPLE_PAY, 'initiateApplePay'],
    ['android', SAMSUNG_PAY, 'initiateSamsungPay'],
    ['android', GOOGLE_PAY_LABEL, 'initiateGooglePay'],
  ])('%s: "%s" gets its order from the merchant backend', async (os, label, method) => {
    await press(await renderApp(os), label);

    const [url, body, config] = axios.post.mock.calls[0];
    expect(url).toBe('https://shop.example.invalid/checkout');
    expect(body).toEqual({ productId: 'sample-1-aed' });
    expect(config.headers.Authorization).toBe('Bearer shopper-session');
    expect(sdk[method]).toHaveBeenCalledTimes(1);
    expect(sdk[method].mock.calls[0][0]).toEqual(ORDER);
  });

  it('shows the success alert when the card payment completes', async () => {
    await press(await renderApp('ios'), CARD);
    expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Success']);
  });

  it('sends the Google Pay token to the backend, using the settings it returned', async () => {
    await press(await renderApp('android'), GOOGLE_PAY_LABEL);

    expect(sdk.initiateGooglePay).toHaveBeenCalledWith(ORDER, GOOGLE_PAY);
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post.mock.calls[1].slice(0, 2)).toEqual([
      'https://shop.example.invalid/checkout/order-1/google-pay', { token: 'google-pay-token' },
    ]);
  });

  it('does not report a Google Pay payment as failed when its result is unknown', async () => {
    axios.post.mockResolvedValueOnce({ data: { order: ORDER, googlePay: GOOGLE_PAY } })
      .mockRejectedValueOnce(new Error('timeout'));
    await press(await renderApp('android'), GOOGLE_PAY_LABEL);
    expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Payment not confirmed']);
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

  it('does not send a stored card token anywhere, and clears it when saving is turned off', async () => {
    AsyncStorage.getItem.mockResolvedValueOnce(JSON.stringify({
      cardToken: 'stored-card-token', maskedPan: '411111******1111', expiry: '2030-01', cardholderName: 'Test', scheme: 'VISA',
    }));
    const root = await renderApp('ios');
    await press(root, CARD);

    expect(axios.post).not.toHaveBeenCalled();
    expect(sdk.initiateCardPayment).not.toHaveBeenCalled();
    expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Saved card unavailable']);

    await act(async () => root.findAllByType(Switch)[0].props.onValueChange());
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('SAVE_CARD_KEY', 'null');
    await press(root, CARD);
    expect(sdk.initiateCardPayment).toHaveBeenCalledTimes(1);
  });

  it('says that saving a card is unavailable instead of pretending to save it', async () => {
    const root = await renderApp('ios');
    await act(async () => root.findAllByType(Switch)[0].props.onValueChange());
    expect(alertSpy.mock.calls.map(([title]) => title)).toEqual(['Saved cards unavailable']);
    expect(root.findAllByType(Switch)[0].props.value).toBe(false);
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
      ['Error', 'Payment was not successful. Please try again.'],
    ]);
    expect(logSpy).toHaveBeenCalledWith('[Payment error]', { name: 'AxiosError', status: 500 });
    expect(JSON.stringify([alertSpy.mock.calls, logSpy.mock.calls])).not.toContain('tok_abc123');
  });
});
