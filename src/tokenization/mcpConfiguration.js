const { withRequestDeadline } = require('./api/requestDeadline');

// Until the Gateway contract is confirmed, only offline clients register a loader.
// This shape is internal to the SDK and does not describe a Gateway response.
const loaders = new WeakMap();
const disabled = Object.freeze({ status: 'disabled' });
const unavailable = Object.freeze({ status: 'unavailable' });

const registerMcpConfigurationLoader = (client, load) => {
  loaders.set(client, load);
  return client;
};

const mcpConfigurationLoaderFor = client => loaders.get(client);

const normalizeMcpConfiguration = configuration => {
  if (configuration?.enabled === false) return disabled;
  if (configuration?.enabled !== true || !Array.isArray(configuration.quotes)) return unavailable;

  const currencies = new Set();
  const quotes = [];
  for (const quote of configuration.quotes) {
    const { currency, expiresAt } = quote || {};
    if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= 0 || currencies.has(currency)) {
      return unavailable;
    }
    currencies.add(currency);
    quotes.push({ currency, expiresAt });
  }
  return quotes.length ? { status: 'available', quotes } : { status: 'empty' };
};

const loadMcpConfiguration = async (load, { outletRef, sessionRef }) => {
  try {
    const configuration = await withRequestDeadline(({ signal }) => load({ outletRef, sessionRef, signal }));
    return normalizeMcpConfiguration(configuration);
  } catch {
    return unavailable;
  }
};

module.exports = { registerMcpConfigurationLoader, mcpConfigurationLoaderFor, loadMcpConfiguration };
