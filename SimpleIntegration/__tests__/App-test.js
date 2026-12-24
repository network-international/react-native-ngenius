/**
 * Smoke test: the sample app renders its title and card payment button.
 * All native and network modules are mocked, so no device or gateway is needed.
 */
import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import App from '../src/app';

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

jest.mock('../src/ngenius-apis', () => ({
  createToken: jest.fn(async () => 'token'),
  createOrder: jest.fn(async () => ({ reference: 'ref-1' })),
  getOrder: jest.fn(async () => ({})),
  makePayment: jest.fn(async () => ({})),
  getGooglePayConfig: jest.fn(async () => ({})),
  acceptGooglePay: jest.fn(async () => ({})),
}));

jest.mock('../src/config', () => ({
  PAYPAGE_API_URL: 'https://paypage.example.invalid',
}), { virtual: true });

describe('SimpleIntegration app smoke test', () => {
  it('renders the title and the card payment button', async () => {
    let tree;
    await act(async () => {
      tree = renderer.create(<App />);
    });
    const texts = tree.root.findAllByType(Text).map((node) => node.props.children);
    expect(texts).toContain('NGenius React native SDK');
    expect(texts).toContain('Pay 1 AED using Card');
  });
});
