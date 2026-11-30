const { UsageType } = require('./usageType');

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const SETTINGS_FIELDS = [
  'showTermsAndConditions', 'showFinalScreen', 'showCardNumber', 'usageType', 'isMcpSelected', 'offerOnly',
  'mcpEnabled', 'termsAndConditions', 'finalScreen', 'cardNumber', 'tokenType', 'mcp',
];
const hasSessionParams = value => isRecord(value) &&
  (value.sessionParams !== undefined || value.additionalParams !== undefined ||
    SETTINGS_FIELDS.some(name => value[name] !== undefined));
const booleanOrDefault = (value, fallback) => typeof value === 'boolean' ? value : fallback;

// Confirmed wire names can occur at the response root. Keep the earlier
// containers and enum names as migration fallbacks. Root wire fields win;
// sessionParams wins over additionalParams, without merging those containers.
const resolveSessionParams = response => {
  const session = isRecord(response) ? response : {};
  const container = session.sessionParams !== undefined ? session.sessionParams : session.additionalParams;
  const source = container === undefined ? session : isRecord(container) ? container : {};
  const field = name => session[name] !== undefined ? session[name] : source[name];
  const legacyMask = session.maskPaymentInfo ?? session.order?.merchantAttributes?.maskPaymentInfo;
  const legacyCardNumber = source.cardNumber !== undefined
    ? source.cardNumber !== 'hide'
    : legacyMask !== true && legacyMask !== 'true';
  const show = (name, legacy) => {
    const value = field(name);
    return value === undefined ? legacy !== 'no_show' : booleanOrDefault(value, true);
  };
  const wireMcp = field('isMcpSelected');
  const normalizedMcp = field('mcpEnabled');
  const usageType = field('usageType');
  const legacyUsageType = source.tokenType === undefined ? UsageType.PERMANENT : source.tokenType;
  const offerOnly = field('offerOnly');
  return {
    showTermsAndConditions: show('showTermsAndConditions', source.termsAndConditions),
    showFinalScreen: show('showFinalScreen', source.finalScreen),
    showCardNumber: field('showCardNumber') === undefined
      ? legacyCardNumber : booleanOrDefault(field('showCardNumber'), true),
    usageType: usageType === undefined ? legacyUsageType : usageType,
    // Despite its wire name, this is merchant enablement, not a shopper choice.
    mcpEnabled: wireMcp !== undefined ? booleanOrDefault(wireMcp, false)
      : normalizedMcp !== undefined ? booleanOrDefault(normalizedMcp, false)
      : source.mcp === 'enabled',
    // Get Session paymentMethods already reflects the merchant configuration
    // and restrictions. Do not apply a second, different offerOnly algorithm.
    offerOnly: Array.isArray(offerOnly)
      ? [...new Set(offerOnly.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))]
      : [],
  };
};

module.exports = { resolveSessionParams, hasSessionParams };
