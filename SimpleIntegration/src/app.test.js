/**
 * Behaviour tests for the card payment path of the sample app.
 * Every native module, the ngenius API layer and the local config are mocked.
 */
import React from 'react';
import { Alert, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import App from './app';
import { initiateCardPayment } from '@network-international/react-native-ngenius';
import { createToken, createOrder } from './ngenius-apis';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => null),
  removeItem: jest.fn(async () => null),
}));

jest.mock('@network-international/react-native-ngenius', () => ({
  configureSDK: jest.fn(),
  initiateCardPayment: jest.fn(async () => undefined),
  initiateSamsungPay: jest.fn(async () => undefined),
  initiateApplePay: jest.fn(async () => undefined),
  initiateGooglePay: jest.fn(async () => undefined),
  isApplePaySupported: jest.fn(async () => false),
  isSamsungPaySupported: jest.fn(async () => false),
  isGooglePaySupported: jest.fn(async () => false),
  executeThreeDSTwo: jest.fn(async () => undefined),
}));

jest.mock('./ngenius-apis', () => ({
  createToken: jest.fn(async () => 'token'),
  createOrder: jest.fn(async () => ({ reference: 'ref-1' })),
  getOrder: jest.fn(async () => ({})),
  makePayment: jest.fn(async () => ({})),
  getGooglePayConfig: jest.fn(async () => ({})),
  acceptGooglePay: jest.fn(async () => ({})),
}));

jest.mock('./config', () => ({
  PAYPAGE_API_URL: 'https://paypage.example.invalid',
}), { virtual: true });

// Finds the card pay button by its label, then returns its onPressOut handler.
const findCardPayHandler = (root) => {
  const match = root.findAll(
    (node) => typeof node.props.onPressOut === 'function'
      && node.props.children?.props?.children === 'Pay 1 AED using Card',
  );
  if (match.length === 0) throw new Error('Card pay button not found');
  return match[0].props.onPressOut;
};

const renderApp = async () => {
  let tree;
  await act(async () => {
    tree = renderer.create(<App />);
  });
  return tree;
};

describe('card payment flow', () => {
  let alertSpy;
  let logSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    alertSpy.mockRestore();
    logSpy.mockRestore();
  });

  it('shows the success alert when the card payment completes', async () => {
    const tree = await renderApp();
    await act(async () => {
      await findCardPayHandler(tree.root)();
    });

    expect(createToken).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith('token', 100, null);
    expect(initiateCardPayment).toHaveBeenCalledWith({ reference: 'ref-1' });
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][0]).toBe('Success');
  });

  it('shows only a generic error and does not leak the gateway response (DC-3998)', async () => {
    const secretBody = { detail: 'card 4111111111111111 token tok_abc123' };
    initiateCardPayment.mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 500'), {
        name: 'AxiosError',
        response: { status: 500, data: secretBody },
      }),
    );

    const tree = await renderApp();
    await act(async () => {
      await findCardPayHandler(tree.root)();
    });

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const [title, message] = alertSpy.mock.calls[0];
    expect(title).toBe('Error');
    expect(message).toBe('Payment was not successful. Please try again.');

    // Nothing from the response body, URL or error message reaches the alert.
    const alertText = JSON.stringify(alertSpy.mock.calls[0]);
    expect(alertText).not.toContain('tok_abc123');
    expect(alertText).not.toContain('4111111111111111');
    expect(alertText).not.toContain('status code 500');

    // The log line carries only the error name and HTTP status.
    expect(logSpy).toHaveBeenCalledWith('[Payment error]', { name: 'AxiosError', status: 500 });
    const logText = JSON.stringify(logSpy.mock.calls);
    expect(logText).not.toContain('tok_abc123');
    expect(logText).not.toContain('4111111111111111');
  });
});
