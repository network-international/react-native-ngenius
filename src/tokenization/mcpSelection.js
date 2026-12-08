const selectableMcpQuote = (configuration, currency, now = Date.now()) =>
  configuration?.quotes?.find(quote => quote.currency === currency && quote.expiresAt > now);

const mcpSelectionFor = (configuration, selected, now = Date.now()) => {
  if (!selected) return { status: 'unselected' };
  if (selected.expiresAt <= now) return { status: 'expired' };
  const current = selectableMcpQuote(configuration, selected.currency, now);
  if (current?.expiresAt !== selected.expiresAt) return { status: 'mismatch' };
  return { status: 'selected', currency: selected.currency };
};

module.exports = { mcpSelectionFor, selectableMcpQuote };
