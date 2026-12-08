const {
  createTokenizationClient,
  ACCESS_TOKEN_UNAVAILABLE,
} = require('../TokenizationClient');
const { TokenizationApiError } = require('../errors');
const { HEADER_ACCESS_TOKEN, HEADER_CONTENT_TYPE } = require('../headers');
const { TOKENIZATION_PATHS } = require('../endpoints');
const { parseSavedCardResponse } = require('../models');
const spec = require('../../__tests__/fixtures/tokenizationApiSpec');

const BASE_URL = 'https://tokenization.test';
const ACCESS_TOKEN = 'test-access-token';
const OUTLET = 'outlet-1';
const SESSION = 'session-1';

const verifiedCard = {
  tokenRef: 'tok_1',
  type: 'CARD',
  status: 'VERIFIED',
  cardDetails: {
    scheme: 'VISA',
    last4: '1111',
    expiry: '2028-12',
    cardholderName: 'John Smith',
  },
  orderReference: 'ord-1',
  paymentReference: 'pay-1',
};

const methodStep = {
  ...verifiedCard,
  status: 'AWAIT_3DS',
  '3ds2': {
    threeDSMethodURL: 'https://acs.bank.test/3ds-method',
    threeDSServerTransID: '8a880dc0-d2d2-4067-bcb1-b08d1690b26e',
    threeDSMethodData: 'method-data',
    threeDSMethodNotificationURL: 'https://paypage.test/notification',
    messageVersion: '2.2.0',
  },
};

const challengeStep = {
  tokenRef: 'tok_1',
  type: 'CARD',
  status: 'AWAIT_3DS',
  orderReference: 'ord-1',
  paymentReference: 'pay-1',
  '3ds2': {
    threeDSServerTransID: '8a880dc0-d2d2-4067-bcb1-b08d1690b26e',
    acsTransID: 'd7c1ee99-9478-44a6-b1f2-391e29c6b340',
    acsURL: 'https://acs.bank.test/challenge',
    base64EncodedCReq: 'creq-value',
    transStatus: 'C',
    messageVersion: '2.2.0',
  },
};

const browserInfo = {
  browserAcceptHeader: 'application/json, text/plain, */*',
  browserJavaEnabled: false,
  browserJavascriptEnabled: true,
  browserLanguage: 'en-US',
  acceptBrowserLanguages: ['en-US', 'en'],
  browserColorDepth: '24',
  browserScreenHeight: '900',
  browserScreenWidth: '1440',
  browserTZ: '-240',
  browserUserAgent: 'Mozilla/5.0',
  challengeWindowSize: '05',
};

const threeDSIds = {
  outletRef: OUTLET,
  tokenRef: 'tok_1',
  orderReference: 'ord-1',
  paymentReference: 'pay-1',
};

const jsonResponse = (status, body) => ({
  status,
  text: body == null ? '' : JSON.stringify(body),
});

describe('TokenizationClient', () => {
  const calls = [];

  const createClient = ({ respond, getAccessToken, ...rest } = {}) =>
    createTokenizationClient({
      baseUrl: BASE_URL,
      getAccessToken: getAccessToken || (async () => ACCESS_TOKEN),
      transport: async (request) => {
        calls.push(request);
        return respond(request);
      },
      ...rest,
    });

  beforeEach(() => {
    calls.length = 0;
  });

  describe('configuration', () => {
    it('requires an explicit baseUrl and ships no environment defaults', () => {
      expect(() =>
        createTokenizationClient({ getAccessToken: async () => ACCESS_TOKEN })
      ).toThrow('baseUrl');
      expect(() =>
        createTokenizationClient({ environment: 'uat', getAccessToken: async () => ACCESS_TOKEN })
      ).toThrow('baseUrl');
    });

    it('requires an access-token provider instead of static credentials', () => {
      expect(() => createTokenizationClient({ baseUrl: BASE_URL })).toThrow('getAccessToken');
      expect(() =>
        createTokenizationClient({ baseUrl: BASE_URL, accessToken: ACCESS_TOKEN })
      ).toThrow('getAccessToken');
    });

    it('exposes only client-side contract operations', () => {
      const client = createClient({ respond: () => jsonResponse(200, { tokens: [] }) });
      expect(Object.keys(client).sort()).toEqual([
        'addWallet',
        'authenticateThreeDS',
        'getSession',
        'selectToken',
        'submitThreeDSChallengeResponse',
      ]);
    });
  });

  describe('Access-Token', () => {
    it('sends the provider token as Access-Token with JSON content type and Accept headers', async () => {
      const client = createClient({ respond: () => jsonResponse(200, { tokens: [] }) });
      await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(calls[0].headers).toEqual({
        [HEADER_ACCESS_TOKEN]: ACCESS_TOKEN,
        [HEADER_CONTENT_TYPE]: 'application/json',
        Accept: 'application/json',
      });
      const headerNames = Object.keys(calls[0].headers).map((name) => name.toLowerCase());
      expect(headerNames).not.toContain('authorization');
      expect(headerNames).not.toContain('x-api-key');
      expect(headerNames).not.toContain('idempotency-key');
      expect(headerNames).not.toContain('x-correlation-id');
      expect(JSON.stringify(calls[0].headers)).not.toMatch(/Bearer|Basic/);
    });

    it('asks the provider just in time for every request and keeps no copy', async () => {
      let counter = 0;
      const getAccessToken = jest.fn(async () => {
        counter += 1;
        return `token-${counter}`;
      });
      const client = createClient({
        getAccessToken,
        respond: () => jsonResponse(200, { tokens: [] }),
      });
      await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(getAccessToken).toHaveBeenCalledTimes(2);
      expect(calls.map((call) => call.headers[HEADER_ACCESS_TOKEN])).toEqual([
        'token-1',
        'token-2',
      ]);
      expect(JSON.stringify(client)).not.toContain('token-');
    });

    it.each([
      ['rejects', async () => { throw new Error('backend said secret-detail'); }],
      ['returns empty', async () => ''],
      ['returns non-string', async () => ({ token: ACCESS_TOKEN })],
    ])('fails safely without a request when the provider %s', async (_label, getAccessToken) => {
      const client = createClient({
        getAccessToken,
        respond: () => jsonResponse(200, { tokens: [] }),
      });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error).toBeInstanceOf(TokenizationApiError);
      expect(error.code).toBe(ACCESS_TOKEN_UNAVAILABLE);
      expect(error.status).toBe(0);
      expect(JSON.stringify(error)).not.toContain('secret-detail');
      expect(calls).toHaveLength(0);
    });

    it('maps a 401 to a safe UNAUTHORIZED error without echoing the token', async () => {
      const client = createClient({
        respond: () => jsonResponse(401, { message: 'Unauthorized', code: 401, errors: [] }),
      });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.status).toBe(401);
      expect(error.code).toBe('UNAUTHORIZED');
      expect(JSON.stringify(error)).not.toContain(ACCESS_TOKEN);
    });
  });

  describe('getSession', () => {
    it('uses the session path without allowing SDK arguments to change session policy', async () => {
      const client = createClient({ respond: () => jsonResponse(200, { tokens: [] }) });
      await client.getSession({
        sessionRef: SESSION,
        outletRef: OUTLET,
        usageType: 'PERMANENT',
        advisedTokens: ['tok_1', 'tok_9'],
        skipConsent: true,
      });
      expect(calls[0].method).toBe('GET');
      expect(calls[0].body).toBeUndefined();
      expect(calls[0].url).toBe(
        `${BASE_URL}/api/outlets/outlet-1/payment-tokenization-sessions/session-1`
      );
    });

    it('omits optional query parameters that were not provided', async () => {
      const client = createClient({ respond: () => jsonResponse(200, { tokens: [] }) });
      await client.getSession({ sessionRef: SESSION, outletRef: 'outlet 1/a' });
      expect(calls[0].url).toBe(`${BASE_URL}/api/outlets/outlet%201%2Fa/payment-tokenization-sessions/session-1`);
      await client.getSession({ sessionRef: SESSION, outletRef: OUTLET, skipConsent: false });
      expect(calls[1].url).toBe(`${BASE_URL}/api/outlets/outlet-1/payment-tokenization-sessions/session-1`);
    });

    it('treats zero tokens with a tncUrl as a valid first-time response', async () => {
      const client = createClient({
        respond: () => jsonResponse(200, { tokens: [], tncUrl: 'https://merchant.test/terms' }),
      });
      await expect(client.getSession({ sessionRef: SESSION, outletRef: OUTLET })).resolves.toEqual({
        tokens: [],
        tncUrl: 'https://merchant.test/terms',
      });
    });

    it('keeps optional order data from Get Session and drops unrelated fields', async () => {
      const amount = { currencyCode: 'AED', value: 3910 };
      const client = createClient({ respond: () => jsonResponse(200, {
        tokens: [],
        amount: { ...amount, ignored: true },
        orderSummary: {
          items: [{ description: 'Tickets', quantity: 2, totalPrice: amount, ignored: true }],
          total: amount,
          ignored: true,
        },
      }) });
      await expect(client.getSession({ sessionRef: SESSION, outletRef: OUTLET })).resolves.toEqual({
        tokens: [],
        amount,
        orderSummary: { items: [{ description: 'Tickets', quantity: 2, totalPrice: amount }], total: amount },
      });
    });

    it('reads the specification Get Session response into the internal session shape', async () => {
      const client = createClient({ respond: () => jsonResponse(200, spec.getSessionResponse) });
      const { orderDetails } = spec.getSessionResponse;
      await expect(client.getSession({ sessionRef: SESSION, outletRef: OUTLET })).resolves.toEqual({
        tokens: [{
          tokenRef: '019a8f3c-6d2e-7b41-9c5a-3e8d1f2a4b6c',
          type: 'CARD',
          walletType: null,
          status: 'VERIFIED',
          cardDetails: { scheme: 'VISA', last4: '1111', expiry: '2030-12', cardholderName: 'John Doe' },
        }],
        tncUrl: 'https://example.com/terms-and-conditions',
        paymentMethods: { card: ['VISA', 'MASTERCARD'], wallet: ['GOOGLE_PAY'] },
        isMcpSelected: false,
        mcpEnabled: false,
        sessionParams: { showTermsAndConditions: false, showFinalScreen: false, showCardNumber: false,
          usageType: 'PERMANENT', mcpEnabled: false, offerOnly: [] },
        amount: orderDetails.amount,
        orderSummary: orderDetails.orderSummary,
      });
    });

    describe('token list compatibility', () => {
      const getSession = body => createClient({ respond: () => jsonResponse(200, body) })
        .getSession({ sessionRef: SESSION, outletRef: OUTLET });

      it('reads the earlier tokens field when advisedTokens is absent', async () => {
        await expect(getSession({ tokens: [verifiedCard] })).resolves.toMatchObject({
          tokens: [{ tokenRef: verifiedCard.tokenRef }],
        });
      });

      it('prefers advisedTokens over the earlier tokens field', async () => {
        await expect(getSession({ advisedTokens: [], tokens: [verifiedCard] })).resolves.toEqual({ tokens: [] });
      });

      it.each([null, {}, 'tok_1'])('does not fall back to tokens when advisedTokens is %p', async advisedTokens => {
        await expect(getSession({ advisedTokens, tokens: [verifiedCard] }))
          .rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' });
      });

      it('rejects a response with neither list', async () => {
        await expect(getSession({ orderDetails: spec.getSessionResponse.orderDetails }))
          .rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' });
      });
    });

    describe('checkout context', () => {
      const { orderDetails } = spec.getSessionResponse;
      const getSession = body => createClient({ respond: () => jsonResponse(200, { advisedTokens: [], ...body }) })
        .getSession({ sessionRef: SESSION, outletRef: OUTLET });

      it.each([true, false])('maps wire isMcpSelected=%s to merchant MCP enablement without a selected currency', async isMcpSelected => {
        await expect(getSession({ isMcpSelected })).resolves.toEqual({ tokens: [], isMcpSelected, mcpEnabled: isMcpSelected,
          sessionParams: { showTermsAndConditions: false, showFinalScreen: false, showCardNumber: false,
            usageType: 'PERMANENT', mcpEnabled: isMcpSelected, offerOnly: [] } });
      });

      it.each([undefined, null, 'true', 'false', 0, 1, {}, []])('does not enable MCP from a malformed flag (%j)', async isMcpSelected => {
        const response = await getSession({ isMcpSelected });
        expect(response).not.toHaveProperty('isMcpSelected');
        expect(response.mcpEnabled).not.toBe(true);
        expect(response.sessionParams?.mcpEnabled).not.toBe(true);
      });

      it('reads paymentMethods from the top level and ignores a nested orderDetails.paymentMethods', async () => {
        await expect(getSession({
          paymentMethods: { card: ['VISA'] },
          orderDetails: { ...orderDetails, paymentMethods: { card: ['AMEX'], wallet: ['APPLE_PAY'] } },
        })).resolves.toEqual({
          tokens: [], paymentMethods: { card: ['VISA'] }, amount: orderDetails.amount, orderSummary: orderDetails.orderSummary,
        });
        await expect(getSession({ orderDetails: { amount: orderDetails.amount, paymentMethods: { card: ['VISA'] } } }))
          .resolves.toEqual({ tokens: [], amount: orderDetails.amount });
      });

      it('keeps an explicit empty card list empty', async () => {
        await expect(getSession({ paymentMethods: { card: [], wallet: [] }, orderDetails }))
          .resolves.toMatchObject({ paymentMethods: { card: [], wallet: [] } });
      });

      it('takes amount and orderSummary from orderDetails and never mixes in top-level ones', async () => {
        const legacy = { amount: { currencyCode: 'USD', value: 999 }, orderSummary: { total: { currencyCode: 'USD', value: 999 } } };
        await expect(getSession({ ...legacy, orderDetails })).resolves.toEqual({
          tokens: [], amount: orderDetails.amount, orderSummary: orderDetails.orderSummary,
        });
        await expect(getSession({ ...legacy, orderDetails: { amount: orderDetails.amount } })).resolves.toEqual({
          tokens: [], amount: orderDetails.amount,
        });
        for (const invalid of [null, [], 'invalid']) {
          await expect(getSession({ ...legacy, orderDetails: invalid })).resolves.toEqual({ tokens: [] });
        }
      });

      it('keeps the legacy top-level amount only when orderDetails is absent', async () => {
        await expect(getSession({ amount: orderDetails.amount, paymentMethods: { card: ['VISA'] } })).resolves.toEqual({
          tokens: [], amount: orderDetails.amount, paymentMethods: { card: ['VISA'] },
        });
      });

      it.each([
        ['an empty configuration', {}, {}],
        ['a missing wallet list', { card: ['VISA'] }, { card: ['VISA'] }],
        ['malformed lists', { card: 'VISA', wallet: { APPLE_PAY: true } }, { card: [], wallet: [] }],
        ['a malformed paymentMethods', ['VISA'], { card: [], wallet: [] }],
        ['a null paymentMethods', null, { card: [], wallet: [] }],
        ['unknown methods only', { apm: ['TABBY'] }, { card: [], wallet: [] }],
        ['non-string entries', { card: ['VISA', 7, null], wallet: [false, 'GOOGLE_PAY'] }, { card: ['VISA'], wallet: ['GOOGLE_PAY'] }],
      ])('keeps a supplied paymentMethods with %s without inventing defaults', async (_case, paymentMethods, expected) => {
        await expect(getSession({ paymentMethods })).resolves.toEqual({ tokens: [], paymentMethods: expected });
      });
    });

    it('preserves response tncUrl independently of UI consent mode', async () => {
      const client = createClient({
        respond: () => jsonResponse(200, { tokens: [], tncUrl: 'https://merchant.test/terms' }),
      });
      await expect(
        client.getSession({ sessionRef: SESSION, outletRef: OUTLET, skipConsent: true })
      ).resolves.toEqual({ tokens: [], tncUrl: 'https://merchant.test/terms' });
    });

    it('parses VERIFIED, AWAIT_3DS and FAILED tokens including wallets', async () => {
      const client = createClient({
        respond: () =>
          jsonResponse(200, {
            tokens: [
              verifiedCard,
              { tokenRef: 'tok_2', type: 'CARD', status: 'AWAIT_3DS' },
              {
                tokenRef: 'tok_3',
                type: 'WALLET',
                walletType: 'GOOGLE_PAY',
                status: 'FAILED',
                cardDetails: { scheme: 'MASTERCARD', last4: '4444', expiry: '2030-01' },
              },
            ],
          }),
      });
      const { tokens } = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(tokens.map((token) => token.status)).toEqual(['VERIFIED', 'AWAIT_3DS', 'FAILED']);
      expect(tokens[2]).toMatchObject({ type: 'WALLET', walletType: 'GOOGLE_PAY' });
      expect(tokens[1].cardDetails).toBeNull();
    });

    it.each([null, undefined, ''])('keeps a verified token when expiry is %p', async expiry => {
      const client = createClient({ respond: () => jsonResponse(200, {
        tokens: [{ ...verifiedCard, cardDetails: { ...verifiedCard.cardDetails, expiry } }],
      }) });
      const { tokens } = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(tokens[0]).toMatchObject({ status: 'VERIFIED', cardDetails: {
        scheme: verifiedCard.cardDetails.scheme, last4: verifiedCard.cardDetails.last4,
      } });
      expect(tokens[0].cardDetails).not.toHaveProperty('expiry');
    });

    it('requires an outlet before sending a request', async () => {
      const client = createClient({ respond: () => jsonResponse(200, { tokens: [] }) });
      await expect(client.getSession({ sessionRef: SESSION, outletRef: '' })).rejects.toThrow('outletRef');
      expect(calls).toHaveLength(0);
    });

    it.each([[verifiedCard], [undefined]])('parses page metadata with tokens=%p', async (token) => {
      const tokens = token ? [token] : [];
      const page = { number: 0, size: 20, totalElements: tokens.length, totalPages: tokens.length ? 1 : 0 };
      const client = createClient({ respond: () => jsonResponse(200, {
        tokens, page: { ...page, privateField: 'drop-me' }, tncUrl: 'https://merchant.test/terms',
      }) });
      const result = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(result.page).toEqual(page);
      expect(result.tokens).toHaveLength(tokens.length);
    });

    it.each([null, undefined, '', 123, {}, 'javascript:secret', 'https://user:secret@example.com'])
      ('safely omits missing or invalid terms URL %p', async (tncUrl) => {
        const client = createClient({ respond: () => jsonResponse(200, { tokens: [], tncUrl }) });
        await expect(client.getSession({ sessionRef: SESSION, outletRef: OUTLET })).resolves.toEqual({ tokens: [] });
      });

    it.each([{}, [], { number: -1, size: 20, totalElements: 0, totalPages: 0 },
      { number: 0, size: '20', totalElements: 0, totalPages: 0 },
      { number: 0, size: 20, totalElements: Number.MAX_SAFE_INTEGER + 1, totalPages: 0 }])
      ('rejects malformed page safely: %p', async (page) => {
        const client = createClient({ respond: () => jsonResponse(200, { tokens: [], page }) });
        await expect(client.getSession({ sessionRef: SESSION, outletRef: OUTLET })).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' });
      });

    it('does not log credentials, tokens or response bodies during parsing failures', async () => {
      const spies = ['log', 'info', 'warn', 'error'].map((key) => jest.spyOn(console, key).mockImplementation(() => {}));
      try {
        const client = createClient({ respond: () => jsonResponse(200, {
          tokens: [{ ...verifiedCard, tokenRef: 'secret-token', cardDetails: { ...verifiedCard.cardDetails, last4: 'secret-card' } }],
          privateField: 'private-response',
        }) });
        const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
        expect(error.code).toBe('MALFORMED_RESPONSE');
        expect(JSON.stringify(error)).not.toMatch(/secret-token|secret-card|private-response|test-access-token/);
        spies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
      } finally { spies.forEach((spy) => spy.mockRestore()); }
    });

    it('maps malformed list bodies to MALFORMED_RESPONSE', async () => {
      const client = createClient({ respond: () => jsonResponse(200, { tncUrl: 'x' }) });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.code).toBe('MALFORMED_RESPONSE');
    });
  });

  describe('3DS continuation', () => {
    it('posts authentications with deviceChannel BRW and the token-scoped path', async () => {
      const client = createClient({ respond: () => jsonResponse(200, challengeStep) });
      const result = await client.authenticateThreeDS({
        ...threeDSIds,
        threeDSCompInd: 'Y',
        browserInfo: { ...browserInfo, unexpected: 'dropped' },
      });
      expect(calls[0].method).toBe('POST');
      expect(calls[0].url).toBe(
        `${BASE_URL}/api/outlets/outlet-1/tokens/tok_1/orders/ord-1/payments/pay-1/3ds2/authentications`
      );
      expect(calls[0].body).toEqual({ deviceChannel: 'BRW', threeDSCompInd: 'Y', browserInfo });
      expect(result.status).toBe('AWAIT_3DS');
      expect(result.threeDS2.step).toBe('CHALLENGE');
      expect(result.cardDetails).toBeNull();
    });

    it('posts the challenge response and returns VERIFIED', async () => {
      const client = createClient({ respond: () => jsonResponse(200, verifiedCard) });
      const result = await client.submitThreeDSChallengeResponse({
        ...threeDSIds,
        base64EncodedCRes: 'cres-value',
      });
      expect(calls[0].url).toBe(
        `${BASE_URL}/api/outlets/outlet-1/tokens/tok_1/orders/ord-1/payments/pay-1/3ds2/challenge-response`
      );
      expect(calls[0].body).toEqual({ base64EncodedCRes: 'cres-value' });
      expect(result.status).toBe('VERIFIED');
    });

    it('validates references and inputs before sending', async () => {
      const client = createClient({ respond: () => jsonResponse(200, verifiedCard) });
      await expect(
        client.authenticateThreeDS({ ...threeDSIds, tokenRef: 'tok/1', threeDSCompInd: 'Y', browserInfo })
      ).rejects.toThrow('tokenRef is invalid');
      await expect(
        client.authenticateThreeDS({ ...threeDSIds, threeDSCompInd: 'X', browserInfo })
      ).rejects.toThrow('threeDSCompInd');
      await expect(
        client.submitThreeDSChallengeResponse({ ...threeDSIds, base64EncodedCRes: '' })
      ).rejects.toThrow('base64EncodedCRes');
      expect(calls).toHaveLength(0);
    });

    it('rejects an AWAIT_3DS continuation without references or 3ds2 data', async () => {
      const client = createClient({
        respond: () => jsonResponse(200, { ...challengeStep, '3ds2': undefined }),
      });
      const error = await client
        .authenticateThreeDS({ ...threeDSIds, threeDSCompInd: 'U', browserInfo })
        .catch((e) => e);
      expect(error.code).toBe('MALFORMED_RESPONSE');
    });

    it('maps 422 cardVerificationFailed to a typed error', async () => {
      const client = createClient({
        respond: () =>
          jsonResponse(422, {
            message: 'Unprocessable Entity',
            code: 422,
            errors: [
              {
                message: 'Card verification failed',
                localizedMessage: '{error.processing.cardVerificationFailed}',
                errorCode: 'cardVerificationFailed',
                domain: 'processing',
              },
            ],
          }),
      });
      const error = await client
        .submitThreeDSChallengeResponse({ ...threeDSIds, base64EncodedCRes: 'cres-value' })
        .catch((e) => e);
      expect(error).toBeInstanceOf(TokenizationApiError);
      expect(error.status).toBe(422);
      expect(error.code).toBe('cardVerificationFailed');
      expect(error.errors[0].domain).toBe('processing');
      expect(JSON.stringify(error)).not.toContain('cres-value');
    });
  });

  describe('errors', () => {
    it('uses the HTTP status without exposing any session error body', async () => {
      const client = createClient({
        respond: () =>
          jsonResponse(400, {
            message: 'Bad Request',
            code: 400,
            errors: [
              {
                message: 'Invalid walletType',
                localizedMessage: '{error.processing.invalidWalletType}',
                errorCode: 'invalidWalletType',
                domain: 'processing',
                encryptedPayload: 'leaked-payload',
              },
            ],
            card: { pan: '4111111111111111' },
          }),
      });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.code).toBe('INVALID_REQUEST');
      expect(error.message).toBe('Invalid request');
      expect(error.errors).toEqual([]);
      const serialized = JSON.stringify(error);
      expect(serialized).not.toContain('leaked-payload');
      expect(serialized).not.toContain('4111111111111111');
    });

    it('falls back by HTTP status when the error body is not documented', async () => {
      const client = createClient({ respond: () => jsonResponse(500, undefined) });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.status).toBe(500);
      expect(error.code).toBe('INTERNAL_SERVER_ERROR');
    });

    it('maps non-JSON success bodies to MALFORMED_RESPONSE', async () => {
      const client = createClient({ respond: () => ({ status: 200, text: '<html>' }) });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.code).toBe('MALFORMED_RESPONSE');
      expect(error.status).toBe(200);
    });

    it('maps transport failures to NETWORK_ERROR without the request', async () => {
      const client = createClient({
        respond: () => {
          throw new Error(`failed ${ACCESS_TOKEN}`);
        },
      });
      const error = await client.getSession({ sessionRef: SESSION, outletRef: OUTLET }).catch((e) => e);
      expect(error.code).toBe('NETWORK_ERROR');
      expect(JSON.stringify(error)).not.toContain(ACCESS_TOKEN);
    });
  });

  describe('fetch transport', () => {
    it('sends JSON over fetch and reads the response text', async () => {
      const readBody = jest.fn(async () => JSON.stringify({ tokens: [] }));
      const fetchImpl = jest.fn(async () => ({
        status: 200,
        text: readBody,
      }));
      const client = createTokenizationClient({
        baseUrl: `${BASE_URL}/`,
        getAccessToken: async () => ACCESS_TOKEN,
        fetchImpl,
      });
      await client.getSession({ sessionRef: SESSION, outletRef: OUTLET });
      expect(readBody).toHaveBeenCalledTimes(1);
      expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/api/outlets/outlet-1/payment-tokenization-sessions/session-1`, {
        method: 'GET',
        signal: expect.objectContaining({ aborted: false }),
        headers: {
          [HEADER_ACCESS_TOKEN]: ACCESS_TOKEN,
          [HEADER_CONTENT_TYPE]: 'application/json',
        Accept: 'application/json',
        },
      });
    });
  });
});

describe('add card contract (native submission)', () => {
  it('models the card path without a JS card operation', () => {
    expect(TOKENIZATION_PATHS.addCard({ outletRef: OUTLET, sessionRef: SESSION }))
      .toBe('/api/outlets/outlet-1/payment-tokenization-sessions/session-1/cards');
  });

  it('accepts non-UUID token references as documented', () => {
    expect(parseSavedCardResponse(verifiedCard).tokenRef).toBe('tok_1');
  });
});

describe('SavedCardResponse model', () => {
  it('parses the method-step AWAIT_3DS response from add card', () => {
    const parsed = parseSavedCardResponse(methodStep, { requireContinuation: true });
    expect(parsed).toMatchObject({
      tokenRef: 'tok_1',
      type: 'CARD',
      walletType: null,
      status: 'AWAIT_3DS',
      orderReference: 'ord-1',
      paymentReference: 'pay-1',
    });
    expect(parsed.threeDS2).toEqual({ step: 'METHOD', ...methodStep['3ds2'] });
  });

  it('accepts a method step without threeDSMethodURL (threeDSCompInd U)', () => {
    const { threeDSMethodURL, ...withoutUrl } = methodStep['3ds2'];
    const parsed = parseSavedCardResponse(
      { ...methodStep, '3ds2': withoutUrl },
      { requireContinuation: true }
    );
    expect(parsed.threeDS2.step).toBe('METHOD');
    expect(parsed.threeDS2.threeDSMethodURL).toBeUndefined();
  });

  it.each([
    ['unknown status', { ...verifiedCard, status: 'ACTIVE' }],
    ['unknown type', { ...verifiedCard, type: 'BANK' }],
    ['walletType on a card', { ...verifiedCard, walletType: 'GOOGLE_PAY' }],
    ['wallet without walletType', { ...verifiedCard, type: 'WALLET' }],
    ['VERIFIED without cardDetails', { ...verifiedCard, cardDetails: undefined }],
    ['malformed last4', { ...verifiedCard, cardDetails: { ...verifiedCard.cardDetails, last4: '11' } }],
    ['malformed expiry', { ...verifiedCard, cardDetails: { ...verifiedCard.cardDetails, expiry: '12/28' } }],
    ['3ds2 on VERIFIED', { ...verifiedCard, '3ds2': methodStep['3ds2'] }],
    ['incomplete challenge', { ...challengeStep, '3ds2': { ...challengeStep['3ds2'], base64EncodedCReq: undefined } }],
    ['invalid tokenRef', { ...verifiedCard, tokenRef: 'tok 1' }],
  ])('rejects %s', (_label, value) => {
    expect(() => parseSavedCardResponse(value)).toThrow();
  });
});
