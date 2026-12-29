import fs from 'fs';
import path from 'path';
import axios from 'axios';
import * as backendConfig from './backend-config';
import { createCheckout, submitGooglePay } from './merchant-backend';

jest.mock('axios', () => ({ post: jest.fn() }));

jest.mock('./backend-config', () => ({
  __esModule: true,
  MERCHANT_BACKEND_URL: '',
  getShopperSession: jest.fn(),
}));

const order = (changes) => ({
  reference: 'order-1',
  type: 'SINGLE',
  action: 'SALE',
  amount: { currencyCode: 'AED', value: 100 },
  _links: {
    payment: { href: 'https://paypage.example.invalid/?code=one-time-code' },
    'payment-authorization': { href: 'https://gateway.example.invalid/authorize' },
  },
  ...changes,
});
const failure = (promise) => promise.then(() => 'resolved', (err) => err);

beforeEach(() => {
  axios.post.mockReset();
  backendConfig.MERCHANT_BACKEND_URL = 'https://shop.example.invalid/api/';
  backendConfig.getShopperSession.mockReset();
  backendConfig.getShopperSession.mockResolvedValue('shopper-session');
});

describe('createCheckout', () => {
  it('returns only the order and the Google Pay settings', async () => {
    axios.post.mockResolvedValue({ data: { order: order(), access_token: 'unexpected' } });
    await expect(createCheckout('product')).resolves.toEqual({ order: order(), googlePay: null });
    expect(axios.post).toHaveBeenCalledWith('https://shop.example.invalid/api/checkout', { productId: 'product' }, {
      headers: { Authorization: 'Bearer shopper-session', 'Content-Type': 'application/json' },
      timeout: 30000,
    });
  });

  it.each([undefined, '', 'shop.example.invalid', 'http://shop.example.invalid', 'https://', 'https://user:pass@shop.example.invalid'])(
    'refuses to call a backend configured as %p', async (url) => {
      backendConfig.MERCHANT_BACKEND_URL = url;
      expect(await failure(createCheckout('product'))).toMatchObject({ code: 'NOT_CONFIGURED' });
      expect(axios.post).not.toHaveBeenCalled();
    },
  );

  it('needs a signed-in shopper', async () => {
    backendConfig.getShopperSession.mockResolvedValue(null);
    expect(await failure(createCheckout('product'))).toMatchObject({ code: 'NO_SESSION' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it('sends nothing when the session lookup fails', async () => {
    backendConfig.getShopperSession.mockRejectedValue(new Error('sign-in detail'));
    expect(await failure(createCheckout('product'))).toMatchObject({ code: 'NO_SESSION' });
    expect(await failure(submitGooglePay('order-1', 'token'))).toMatchObject({ code: 'NO_SESSION' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'SESSION_REJECTED'], [403, 'SESSION_REJECTED'], [400, 'UNAVAILABLE'], [502, 'UNAVAILABLE'], [undefined, 'UNAVAILABLE'],
  ])('maps HTTP %p to %s without keeping the request or the response', async (status, code) => {
    axios.post.mockRejectedValue(Object.assign(new Error('raw'), {
      config: { headers: { Authorization: 'Bearer shopper-session' } },
      response: status && { status, data: { detail: 'upstream detail' } },
    }));
    const err = await failure(createCheckout('product'));
    expect(err).toMatchObject({ name: 'CheckoutError', code, httpStatus: status ?? null });
    expect(err).not.toHaveProperty('config');
    expect(err).not.toHaveProperty('response');
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no body', undefined],
    ['HTML', '<html></html>'],
    ['no order', {}],
    ['no reference', { order: order({ reference: undefined }) }],
    ['no type', { order: order({ type: undefined }) }],
    ['a zero amount', { order: order({ amount: { currencyCode: 'AED', value: 0 } }) }],
    ['no currency', { order: order({ amount: { value: 100 } }) }],
    ['no links', { order: order({ _links: undefined }) }],
    ['a payment link without a code', { order: order({ _links: { ...order()._links, payment: { href: 'https://paypage.example.invalid/' } } }) }],
    ['an HTTP payment link', { order: order({ _links: { ...order()._links, payment: { href: 'http://paypage.example.invalid/?code=c' } } }) }],
  ])('rejects a response with %s', async (_, data) => {
    axios.post.mockResolvedValue({ data });
    expect(await failure(createCheckout('product'))).toMatchObject({ code: 'BAD_RESPONSE' });
  });
});

describe('submitGooglePay', () => {
  it('posts the token for its own order', async () => {
    axios.post.mockResolvedValue({ data: {} });
    await submitGooglePay('order/1', 'google-pay-token');
    expect(axios.post.mock.calls[0].slice(0, 2)).toEqual([
      'https://shop.example.invalid/api/checkout/order%2F1/google-pay', { token: 'google-pay-token' },
    ]);
  });

  it.each([[undefined, 'UNCONFIRMED'], [500, 'UNCONFIRMED'], [401, 'SESSION_REJECTED']])(
    'maps HTTP %p to %s and never retries', async (status, code) => {
      axios.post.mockRejectedValue(Object.assign(new Error('raw'), { response: status && { status } }));
      expect(await failure(submitGooglePay('order-1', 'token'))).toMatchObject({ code });
      expect(axios.post).toHaveBeenCalledTimes(1);
    },
  );
});

// Metro bundles every imported module whole, so importing an old config.js would ship its API key.
it('has no merchant credential path left in the app source', () => {
  const sources = fs.readdirSync(__dirname)
    .filter((file) => file.endsWith('.js') && !file.endsWith('.test.js') && file !== 'config.js')
    .map((file) => fs.readFileSync(path.join(__dirname, file), 'utf8'))
    .join('\n');
  expect(sources).not.toMatch(/API_KEY|Authorization: `Basic|identity\/auth|access_token|from '\.\/config'/);
});
