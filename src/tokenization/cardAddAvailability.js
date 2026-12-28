// Keep built-in session locks across client recreation. Custom adapters use
// their client lifetime. The backend remains responsible for attempt limits.
const { cardContextFor } = require('./cardContext');
const blocked = new WeakMap();
const blockedByScope = new Map();
const sessionKey = (outletRef, sessionRef) => JSON.stringify([outletRef, sessionRef]);
const isClient = client => client != null && (typeof client === 'object' || typeof client === 'function');

const policyFor = (client, create) => {
  if (!isClient(client)) return undefined;
  const scope = cardContextFor(client)?.scope;
  const store = typeof scope === 'string' && scope.length > 0 ? blockedByScope : blocked;
  const key = store === blocked ? client : scope.replace(/\/+$/, '');
  if (create && !store.has(key)) store.set(key, new Set());
  return store.get(key);
};

const isCardAddBlocked = (client, outletRef, sessionRef) =>
  policyFor(client, false)?.has(sessionKey(outletRef, sessionRef)) === true;

const blockCardAdd = (client, outletRef, sessionRef) => {
  policyFor(client, true)?.add(sessionKey(outletRef, sessionRef));
};

module.exports = { isCardAddBlocked, blockCardAdd };
