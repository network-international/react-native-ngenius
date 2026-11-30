const { t } = require('./strings');
const DEFAULT_SECTION_ORDER = Object.freeze(['tokens', 'wallets', 'card']);

// Only presentation belongs to SDK initialization. Session behaviour is loaded
// from Get Session and cannot be overridden by a merchant app's modeConfig.
const resolveModeConfig = (value, language = 'en') => {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const blur = source.blur === undefined ? source.bluer : source.blur;
  return {
    presentation: source.screenLayout === 'half' ? 'bottomSheet' : 'fullscreen',
    backdropBlur: blur !== 'off',
    returnButtonName: t(language, 'CONTINUE_SHOPPING'),
    returnButtonStyle: 'button',
    sectionOrder: DEFAULT_SECTION_ORDER,
    showSecurityNote: false,
    orderSummaryInitiallyExpanded: false,
    labels: { payByCard: t(language, 'ADD_NEW_CARD') },
  };
};

module.exports = { resolveModeConfig, DEFAULT_SECTION_ORDER };
