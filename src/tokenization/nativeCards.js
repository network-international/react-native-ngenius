import { NativeModules, DeviceEventEmitter } from 'react-native';
const { cardContextFor } = require('./cardContext');
const { serializeConsentData } = require('./consentData');
const { parseSavedTokensResponse } = require('./api/models');
const { validReference } = require('./api/endpoints');
const { VERIFICATION_STATES } = require('./verificationStates');
const { apiErrorResult } = require('./session');
const { httpStatusOf } = require('./paymentOutcome');
let counter = 0;
const failure = (code, message = 'Card could not be saved', httpStatus) => ({
  state: VERIFICATION_STATES.FAILED,
  result: {
    ...apiErrorResult({ method: 'CARD', error: { code, message } }),
    ...(httpStatus ? { httpStatus } : {}),
  },
});

export const startNativeCardTokenization = ({
  client,
  outletRef,
  sessionRef,
  getConsentData,
  presentation,
  isCurrent = () => true,
  onVerifying,
}) => {
  const native = NativeModules.NiSdk;
  const context = cardContextFor(client);
  const requestId = `card-${Date.now()}-${++counter}`;
  let terminal = false;
  let submitting = false;
  let preparationFailure;
  let settle;
  let subscription;
  const promise = new Promise(resolve => {
    settle = resolve;
  });
  const finish = outcome => {
    if (!terminal) {
      terminal = true;
      subscription?.remove();
      settle(outcome);
    }
  };
  const refreshTokenList = async () => {
    try {
      if (typeof client?.getSession !== 'function') throw new Error('Session is unavailable');
      const { tokens, page, tncUrl, selectedToken } = await client.getSession({ outletRef, sessionRef });
      if (!Array.isArray(tokens)) throw new Error('Session token list is unavailable');
      console.info('[TOKENIZATION_ADD_REFRESH]', {
        listedTokens: tokens.length,
        hasSelectedToken: Boolean(selectedToken?.tokenRef),
        selectedTokenListed: Boolean(selectedToken?.tokenRef && tokens.some(token => token?.tokenRef === selectedToken.tokenRef)),
      });
      // The backend reports the card just added as selectedToken, not in advisedTokens.
      const added = selectedToken && selectedToken.tokenRef &&
        !tokens.some(token => token?.tokenRef === selectedToken.tokenRef);
      return {
        state: VERIFICATION_STATES.SUCCESS,
        updatedTokenList: {
          tokens: added ? [selectedToken, ...tokens] : tokens,
          ...(selectedToken?.tokenRef ? { selectedTokenRef: selectedToken.tokenRef } : {}),
          ...(page ? { page } : {}),
          ...(tncUrl ? { tncUrl } : {}),
        },
      };
    } catch (error) {
      const code = ['ACCESS_TOKEN_UNAVAILABLE', 'NETWORK_ERROR', 'REQUEST_TIMEOUT'].includes(error?.code)
        ? error.code
        : 'TOKEN_LIST_UNAVAILABLE';
      console.info('[TOKENIZATION_ADD_REFRESH]', { code, httpStatus: httpStatusOf(error) });
      return failure(code, undefined, httpStatusOf(error));
    }
  };
  const cancel = () => {
    if (terminal) return;
    try {
      native?.cancelTokenizationCard?.(requestId);
    } catch {
      /* The host may have disposed its bridge. */
    }
    finish({ state: VERIFICATION_STATES.READY });
  };
  if (!validReference(sessionRef)) {
    finish(failure('INVALID_SESSION_REF', 'Session reference is required'));
    return { promise, cancel };
  }
  if (
    !context ||
    typeof outletRef !== 'string' ||
    !outletRef.trim() ||
    ![
      'presentTokenizationCard',
      'submitTokenizationCard',
      'failTokenizationCard',
      'cancelTokenizationCard',
    ].every(name => typeof native?.[name] === 'function') ||
    !isCurrent()
  ) {
    finish(failure('NATIVE_CARD_UNAVAILABLE'));
    return { promise, cancel };
  }
  try {
    // Native owns card inputs and the HTTP body. Ready/result callbacks contain no PAN/CVV.
    subscription = DeviceEventEmitter.addListener(
      'NiTokenizationCardReady',
      async event => {
        const id = event?.requestId;
        if (terminal || submitting || id !== requestId) return;
        submitting = true;
        if (!isCurrent()) {
          cancel();
          return;
        }
        try {
          // The ready event is emitted by the validated native Pay tap. Capture
          // its consent before awaiting an asynchronous access-token provider.
          const consentData = serializeConsentData(getConsentData());
          const { url, accessToken } = await context.prepareRequest({ outletRef, sessionRef });
          if (terminal || !isCurrent()) {
            cancel();
            return;
          }
          onVerifying?.();
          native.submitTokenizationCard(requestId, {
            url,
            accessToken,
            sessionRef,
            consentData,
          });
        } catch (error) {
          if (terminal || !isCurrent()) {
            cancel();
            return;
          }
          if (error?.code === 'ACCESS_TOKEN_UNAVAILABLE') {
            preparationFailure = failure('ACCESS_TOKEN_UNAVAILABLE', 'Access token is not available');
          } else if (error?.code === 'REQUEST_TIMEOUT' || [408, 504].includes(httpStatusOf(error))) {
            preparationFailure = failure('REQUEST_TIMEOUT', 'Card request timed out.', httpStatusOf(error));
          }
          try {
            native.failTokenizationCard(requestId);
          } catch {
            finish(preparationFailure || failure('NATIVE_CARD_UNAVAILABLE'));
          }
        }
      },
    );
    native.presentTokenizationCard(
      { ...presentation, requestId },
      (status, response) => {
        if (terminal) return;
        if (status === 'Aborted') {
          finish({ state: VERIFICATION_STATES.READY });
          return;
        }
        if (status !== 'Response') {
          const httpStatus = httpStatusOf(response);
          const code = response?.code === 'REQUEST_TIMEOUT' || [408, 504].includes(httpStatus)
            ? 'REQUEST_TIMEOUT'
            : response?.code === 'CARD_ATTEMPTS_EXHAUSTED' && httpStatus === 409
              ? 'CARD_ATTEMPTS_EXHAUSTED'
              : response?.code === 'NETWORK_ERROR' ? 'NETWORK_ERROR' : 'NATIVE_CARD_REQUEST_FAILED';
          finish(preparationFailure || failure(code, undefined, httpStatus));
          return;
        }
        if (response?.alreadyTokenized === true) {
          // The notice was acknowledged natively. Get Session identifies the
          // existing method; never infer it from a matching scheme or last4.
          refreshTokenList().then(outcome => finish({ ...outcome, alreadyTokenized: true }));
          return;
        }
        if (!response || Object.keys(response).length === 0) {
          // Native reports an empty 2xx Add Card body as {}; the session holds the updated list.
          refreshTokenList().then(finish);
          return;
        }
        try {
          finish({
            state: VERIFICATION_STATES.SUCCESS,
            updatedTokenList: parseSavedTokensResponse(response),
          });
        } catch {
          finish(failure('MALFORMED_RESPONSE'));
        }
      },
    );
  } catch {
    finish(failure('NATIVE_CARD_UNAVAILABLE'));
  }
  return { promise, cancel };
};
