const { resolveSessionParams } = require('../sessionParams');
const { createTokenizationClient } = require('../api/TokenizationClient');

const defaults = {
  showTermsAndConditions: true, showFinalScreen: true, showCardNumber: true,
  usageType: 'PERMANENT', mcpEnabled: false, offerOnly: [],
};
const getSession = async body => {
  const requests = [];
  const client = createTokenizationClient({
    baseUrl: 'https://session.test', getAccessToken: async () => 'fixture-token',
    transport: async request => {
      requests.push(request);
      return { status: 200, text: JSON.stringify({ advisedTokens: [], ...body }) };
    },
  });
  const session = await client.getSession({ outletRef: 'outlet', sessionRef: 'session', skipConsent: true });
  return { session, requests };
};

it.each([undefined, null, {}, [], { sessionParams: null }, { additionalParams: [] }])('applies agreed defaults to a missing/invalid container (%j)', response => {
  expect(resolveSessionParams(response)).toEqual(defaults);
});

it.each(['root', 'sessionParams', 'additionalParams'])('reads confirmed backend field names from %s through the HTTP adapter', async container => {
  const params = { showTermsAndConditions: false, showFinalScreen: false,
    showCardNumber: false, usageType: 'ONCE_OFF', isMcpSelected: true,
    offerOnly: ['VISA', 'VISA', '', null], secret: 'unrelated' };
  const body = container === 'root' ? params : { [container]: params };
  const { session, requests } = await getSession(body);
  const expected = { showTermsAndConditions: false, showFinalScreen: false,
    showCardNumber: false, usageType: 'ONCE_OFF', mcpEnabled: true, offerOnly: ['VISA'] };
  expect(session.sessionParams).toEqual(expected);
  expect(session.mcpEnabled).toBe(true);
  expect(resolveSessionParams(session)).toEqual(expected); // parsed and injected clients agree
  expect(session).not.toHaveProperty('additionalParams');
  expect(JSON.stringify(session)).not.toContain('unrelated');
  expect(requests[0].url).toBe('https://session.test/api/outlets/outlet/payment-tokenization-sessions/session');
  expect(requests[0].body).toBeUndefined();
});

it.each(['sessionParams', 'additionalParams'])('keeps compatibility with earlier enum names in %s', async container => {
  const { session } = await getSession({ [container]: {
    termsAndConditions: 'no_show', finalScreen: 'no_show', cardNumber: 'hide',
    tokenType: 'ONCE_OFF', mcp: 'enabled', offerOnly: ['VISA'],
  } });
  expect(session.sessionParams).toEqual({ showTermsAndConditions: false, showFinalScreen: false,
    showCardNumber: false, usageType: 'ONCE_OFF', mcpEnabled: true, offerOnly: ['VISA'] });
});

it('prefers root wire values, including false and empty lists, over conflicting nested legacy values', async () => {
  const { session } = await getSession({ showTermsAndConditions: false, showFinalScreen: false,
    showCardNumber: true, usageType: 'ONCE_OFF', isMcpSelected: false, offerOnly: [],
    sessionParams: { termsAndConditions: 'show', finalScreen: 'show', cardNumber: 'hide',
      tokenType: 'PERMANENT', mcp: 'enabled', mcpEnabled: true, offerOnly: ['VISA'] } });
  expect(session.sessionParams).toEqual({ ...defaults, showTermsAndConditions: false,
    showFinalScreen: false, usageType: 'ONCE_OFF' });
  expect(session.mcpEnabled).toBe(false);
  expect(resolveSessionParams(session)).toEqual(session.sessionParams);
});

it('prefers canonical booleans over the old enum names within the same container', () => {
  expect(resolveSessionParams({ sessionParams: { showTermsAndConditions: false, termsAndConditions: 'show',
    showFinalScreen: false, finalScreen: 'show', showCardNumber: true, cardNumber: 'hide',
    usageType: 'ONCE_OFF', tokenType: 'PERMANENT', isMcpSelected: false, mcp: 'enabled' } }))
    .toEqual({ ...defaults, showTermsAndConditions: false, showFinalScreen: false, usageType: 'ONCE_OFF' });
});

it('prefers sessionParams without merging contradictory containers', async () => {
  const { session } = await getSession({ sessionParams: { showCardNumber: true },
    additionalParams: { showCardNumber: false, showTermsAndConditions: false, isMcpSelected: true } });
  expect(session.sessionParams).toEqual(defaults);
  expect(session.mcpEnabled).toBe(false);
});

it('keeps legacy masking only when showCardNumber is absent', () => {
  expect(resolveSessionParams({ maskPaymentInfo: 'true' }).showCardNumber).toBe(false);
  expect(resolveSessionParams({ maskPaymentInfo: true, showCardNumber: true }).showCardNumber).toBe(true);
  expect(resolveSessionParams({ maskPaymentInfo: false, showCardNumber: false }).showCardNumber).toBe(false);
});

it.each([null, 'true', 'false', 0, 1, {}, []])('does not enable MCP from malformed isMcpSelected (%j)', async isMcpSelected => {
  const { session } = await getSession({ isMcpSelected, sessionParams: { mcp: 'enabled' } });
  expect(session.mcpEnabled).toBe(false);
  expect(session.sessionParams.mcpEnabled).toBe(false);
  expect(session).not.toHaveProperty('isMcpSelected');
});

it('uses agreed defaults for malformed visibility flags without treating them as booleans', () => {
  expect(resolveSessionParams({ showTermsAndConditions: 'false', showFinalScreen: null,
    showCardNumber: 0, offerOnly: 'VISA' })).toEqual(defaults);
});

it.each([true, false])('treats isMcpSelected=%s as merchant enablement without inventing a shopper choice or quote', async isMcpSelected => {
  const paymentMethods = { card: ['VISA', 'MASTERCARD'], wallet: ['APPLE_PAY'] };
  const { session } = await getSession({ paymentMethods, offerOnly: ['GOOGLE_PAY'], isMcpSelected });
  expect(session.mcpEnabled).toBe(isMcpSelected);
  expect(session.paymentMethods).toEqual(paymentMethods);
  expect(session).not.toHaveProperty('selectedCurrency');
  expect(session).not.toHaveProperty('currencies');
  expect(session).not.toHaveProperty('conversionRate');
});
