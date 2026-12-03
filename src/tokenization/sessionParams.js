const { UsageType } = require('./usageType');

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const SETTINGS_FIELDS = [
  'showTermsAndConditions', 'showFinalScreen', 'showCardNumber', 'usageType', 'isMcpSelected', 'offerOnly',
  'uiConfig', 'isMcpEnabled', 'tokenUsageType', 'mcpEnabled', 'termsAndConditions', 'finalScreen', 'cardNumber', 'tokenType', 'mcp',
];
const hasSessionParams = value => isRecord(value) &&
  (value.sessionParams !== undefined || value.additionalParams !== undefined ||
    SETTINGS_FIELDS.some(name => value[name] !== undefined) || value.orderDetails?.offerOnly !== undefined);
const booleanOrDefault = (value, fallback) => typeof value === 'boolean' ? value : fallback;

// Specification v32 uses uiConfig, isMcpEnabled and tokenUsageType. Keep earlier
// root fields, containers and enum names as migration fallbacks. Canonical fields win;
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
  const hasUiConfig = session.uiConfig !== undefined;
  const uiConfig = isRecord(session.uiConfig) ? session.uiConfig : {};
  const show = (name, legacy) => {
    if (hasUiConfig) return booleanOrDefault(uiConfig[name], false);
    const value = field(name);
    return value === undefined ? legacy === 'show' : booleanOrDefault(value, false);
  };
  const wireMcp = field('isMcpEnabled') !== undefined ? field('isMcpEnabled') : field('isMcpSelected');
  const normalizedMcp = field('mcpEnabled');
  const usageType = field('tokenUsageType') !== undefined ? field('tokenUsageType') : field('usageType');
  const legacyUsageType = source.tokenType === undefined ? UsageType.PERMANENT : source.tokenType;
  const offerOnly = session.orderDetails?.offerOnly !== undefined ? session.orderDetails.offerOnly : field('offerOnly');
  return {
    showTermsAndConditions: show('showTermsAndConditions', source.termsAndConditions),
    showFinalScreen: show('showFinalScreen', source.finalScreen),
    showCardNumber: hasUiConfig ? booleanOrDefault(uiConfig.showCardNumber, false)
      : field('showCardNumber') !== undefined ? booleanOrDefault(field('showCardNumber'), false)
      : source.cardNumber !== undefined || legacyMask !== undefined ? legacyCardNumber : false,
    usageType: usageType === undefined ? legacyUsageType : usageType,
    // isMcpEnabled is merchant enablement. Earlier isMcpSelected is an alias, not a shopper choice.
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
