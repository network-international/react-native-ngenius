/**
 * Promise behaviour of the SDK's payment calls when native reports a busy payment slot.
 * The native module is mocked; each test completes payments by calling the callback it received.
 */
import { NativeModules, Platform } from 'react-native';
import {
  executeThreeDSTwo,
  initiateApplePay,
  initiateCardPayment,
  initiateGooglePay,
  initiateSamsungPay,
} from '../../index';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    NiSdk: {
      initiateCardPaymentUI: jest.fn(),
      executeThreeDSTwo: jest.fn(),
      initiateApplePay: jest.fn(),
      initiateGooglePay: jest.fn(),
      initiateSamsungPay: jest.fn(),
    },
  },
}));

const { NiSdk } = NativeModules;
const BUSY = ['Busy', 'Another payment is already in progress'];
const order = { reference: 'ref-1', amount: { value: 100, currencyCode: 'AED' } };

const payments = [
  ['card', 'android', 'initiateCardPaymentUI', () => initiateCardPayment(order)],
  ['3-D Secure', 'android', 'executeThreeDSTwo', () => executeThreeDSTwo({ reference: 'ref-1' })],
  ['Samsung Pay', 'android', 'initiateSamsungPay', () => initiateSamsungPay(order, 'Merchant', 'service')],
  ['Google Pay', 'android', 'initiateGooglePay', () => initiateGooglePay(order, {
    merchantName: 'Merchant', gateway: 'gateway', gatewayMerchantId: 'id', environment: 'TEST',
  })],
  ['Apple Pay', 'ios', 'initiateApplePay', () => initiateApplePay(order, {
    merchantIdentifier: 'merchant.test', countryCode: 'AE',
  })],
];

// The callback of the nth native call; it is always the last argument.
const nativeCallback = (method, call) => NiSdk[method].mock.calls[call].slice(-1)[0];

describe.each(payments)('%s', (_name, os, method, pay) => {
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = os;
  });

  it('rejects an overlapping request as busy without settling the first', async () => {
    const settled = jest.fn();
    const first = pay();
    first.then(settled, settled);
    const second = pay();
    nativeCallback(method, 1)(...BUSY);

    await expect(second).rejects.toEqual({ status: BUSY[0], error: BUSY[1] });
    expect(settled).not.toHaveBeenCalled();

    nativeCallback(method, 0)('Success');
    await expect(first).resolves.toMatchObject({ status: 'Success' });
  });

  it('keeps the existing failure and cancellation results', async () => {
    const failed = pay();
    nativeCallback(method, 0)('Failed');
    await expect(failed).rejects.toEqual({ status: 'Failed' });

    const cancelled = pay();
    nativeCallback(method, 1)('Aborted');
    await expect(cancelled).rejects.toEqual({ status: 'Aborted' });
  });
});
