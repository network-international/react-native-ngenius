// The app's only payment API. The merchant backend holds the N-Genius API key, talks to the gateway
// and decides the merchant, outlet, amount and currency. The contract is described in ../BACKEND.md.
import axios from 'axios';
import { MERCHANT_BACKEND_URL, getShopperSession } from './backend-config';

const REQUEST_TIMEOUT_MS = 30000;

const ERRORS = {
  NOT_CONFIGURED: [
    'Checkout is not set up',
    'Set MERCHANT_BACKEND_URL in src/backend-config.js to the HTTPS address of your merchant backend. See BACKEND.md.',
  ],
  NO_SESSION: [
    'Checkout is not set up',
    'No shopper is signed in. Connect getShopperSession in src/backend-config.js. See BACKEND.md.',
  ],
  SESSION_REJECTED: ['Sign in again', 'Your session has expired or cannot be used for this checkout.'],
  BAD_RESPONSE: ['Checkout unavailable', 'The merchant backend returned an unexpected response.'],
  UNAVAILABLE: ['Checkout unavailable', 'The merchant backend could not start the payment. Please try again later.'],
  UNCONFIRMED: ['Payment not confirmed', 'The payment may have been taken. Check the order before trying again.'],
  GOOGLE_PAY_UNAVAILABLE: ['Google Pay unavailable', 'The merchant backend did not return Google Pay settings.'],
  SAVE_CARD_UNAVAILABLE: ['Saved cards unavailable', 'Saving a card needs merchant backend support that is not available yet.'],
  SAVED_CARD_UNAVAILABLE: [
    'Saved card unavailable',
    'Saved cards need merchant backend support that is not available yet. Turn off "Saving card" to pay with a new card.',
  ],
};

// Safe to show and log: it never carries the request, its session token or the response body.
export class CheckoutError extends Error {
  constructor(code, httpStatus = null) {
    const [title, message] = ERRORS[code];
    super(message);
    this.name = 'CheckoutError';
    this.code = code;
    this.title = title;
    this.httpStatus = httpStatus;
  }
}

const isText = (value) => typeof value === 'string' && value.length > 0;
const isHttpsUrl = (value) => isText(value) && /^https:\/\/[^\s/?#@]+([/?#]|$)/i.test(value);

const post = async (path, body, failureCode) => {
  if (!isHttpsUrl(MERCHANT_BACKEND_URL)) {
    throw new CheckoutError('NOT_CONFIGURED');
  }
  const session = await getShopperSession();
  if (!isText(session)) {
    throw new CheckoutError('NO_SESSION');
  }
  try {
    const { data } = await axios.post(`${MERCHANT_BACKEND_URL.replace(/\/+$/, '')}${path}`, body, {
      headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
      timeout: REQUEST_TIMEOUT_MS,
    });
    return data;
  } catch (err) {
    const status = err?.response?.status ?? null;
    if (status === 401 || status === 403) {
      throw new CheckoutError('SESSION_REJECTED', status);
    }
    throw new CheckoutError(failureCode, status);
  }
};

// The fields the native SDKs need to open a payment. The one-time code in the payment link is the
// SDK's only credential: it is exchanged for a token that works for this order alone.
const isPayableOrder = (order) => {
  const paymentLink = order?._links?.payment?.href;
  return isText(order?.reference)
    && isText(order.type)
    && isText(order.action)
    && Number.isInteger(order.amount?.value)
    && order.amount.value > 0
    && isText(order.amount.currencyCode)
    && isHttpsUrl(order._links?.['payment-authorization']?.href)
    && isHttpsUrl(paymentLink)
    && /[?&]code=[^&#]+/.test(paymentLink);
};

/** Creates an order for a product; the backend sets its price. Resolves to `{ order, googlePay }`. */
export const createCheckout = async (productId) => {
  const data = await post('/checkout', { productId }, 'UNAVAILABLE');
  if (!isPayableOrder(data?.order)) {
    throw new CheckoutError('BAD_RESPONSE');
  }
  return { order: data.order, googlePay: data.googlePay ?? null };
};

/** Hands a Google Pay token to the backend, which submits it to the gateway for this order. */
export const submitGooglePay = async (orderReference, token) => {
  await post(`/checkout/${encodeURIComponent(orderReference)}/google-pay`, { token }, 'UNCONFIRMED');
};
