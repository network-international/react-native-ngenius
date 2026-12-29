import { NativeModules, Platform } from 'react-native';
// import { SHIPPING_CONTACT_FIELDS, MERCHANT_CAPABILITIES, BILLING_CONTACT_FIELDS } from './apple-pay-constants';

const { NiSdk } = NativeModules;

export const SDK_VERSION = '3.2.9';

// Helper function to get device info for User-Agent
let deviceInfoCache = null;
export const getDeviceInfo = () => {
  return new Promise((resolve, reject) => {
    if (deviceInfoCache) {
      resolve(deviceInfoCache);
      return;
    }
    
    if (Platform.OS === 'android' && NiSdk && NiSdk.getDeviceInfo) {
      NiSdk.getDeviceInfo((info) => {
        if (info.error) {
          // Fallback if native method fails
          resolve({
            platform: 'android',
            manufacturer: 'unknown',
            model: 'unknown',
            osVersion: 0,
          });
        } else {
          deviceInfoCache = info;
          resolve(info);
        }
      });
    } else {
      // Fallback for iOS or if native module not available
      resolve({
        platform: Platform.OS,
        manufacturer: 'unknown',
        model: 'unknown',
        osVersion: 0,
      });
    }
  });
};

// The native iOS SDK decodes the whole order into a strongly-typed model whose
// `WalletProvider` enum rejects values it doesn't know (e.g. "GOOGLE_PAY" when
// Google Pay is enabled on the outlet). An unknown value makes the entire order
// fail to decode, producing a nil order and a native crash. A card payment does
// not use the wallet list, so strip `paymentMethods.wallet` (wherever it
// appears) before handing the order to the native side.
const stripWalletMethods = (value) => {
  if (Array.isArray(value)) {
    return value.map(stripWalletMethods);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      if (key === 'paymentMethods' && v && typeof v === 'object') {
        const { wallet, ...rest } = v;
        out[key] = stripWalletMethods(rest);
      } else {
        out[key] = stripWalletMethods(v);
      }
    }
    return out;
  }
  return value;
};

// The card page and 3DS report only a status; `error` is present when the request was refused.
const paymentFailure = (status, error) => (error ? { status, error } : { status });

const initiateCardPayment = (rawOrder) => {
  const order = stripWalletMethods(rawOrder);
  return new Promise((resolve, reject) => {
    return NiSdk.initiateCardPaymentUI(order, (status, error) => {
      switch (status) {
        case "Success":
          resolve({ status });
          break;
        case "Failed":
        case "Aborted":
        default:
          reject(paymentFailure(status, error));
      }
    });
  });
}

const initiateSamsungPay = (order, merchantName, serviceId) => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'android') {
      if (!merchantName) {
        reject({ status: 'Error', error: 'Merchant name is not found' });
        return;
      }
      if (!serviceId) {
        reject({ status: 'Error', error: 'ServiceId is not found' });
        return;
      }
      return NiSdk.initiateSamsungPay(
        order,
        merchantName,
        serviceId,
        (status, errorStr) => {
          switch (status) {
            case "Success":
              resolve({ status });
              break;
            case "Failed":
            default:
              reject({ status, error: errorStr });
          }
        },
      );
    } else {
      reject({ status: 'Failed', error: 'Unsupported platform' });
    }
  });
}

/**
 * @typedef {Object} applePayConfig
 * @property {string} merchantIdentifier
 * @property {string} countryCode
 * */

/**
 * Use this to initiate an Apple Pay transaction.
 * @param order - order info received from NGenius
 * @param {applePayConfig} applePayConfig  - config for Apple Pay
 * */

const initiateApplePay = (order, applePayConfig) => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'ios') {
      const _applePayConfig = { ...applePayConfig };
      if (!order) {
        reject({ status: 'Error', error: 'Order not found' });
        return;
      }
      if (!order.amount || !order.amount.value || !order.amount.currencyCode) {
        reject({ status: 'Error', error: 'Order amount is missing' });
        return;
      }
      if (!applePayConfig.merchantIdentifier) {
        reject({ status: 'Error', error: 'Merchant identifier is not found' });
        return;
      }
      if (!applePayConfig.countryCode) {
        reject({ status: 'Error', error: 'Country code is not found' });
        return;
      }
      _applePayConfig.totalAmount = order.amount.value / 100;
      _applePayConfig.currencyCode = order.amount.currencyCode;
      if (!_applePayConfig.merchantName) {
        _applePayConfig.merchantName = 'Total';
      }
      return NiSdk.initiateApplePay(order, _applePayConfig, (status, errorStr) => {
        switch (status) {
          case "Success":
            resolve({ status });
            break;
          case "Failed":
          default:
            reject({ status, error: errorStr });
        }
      });
    } else {
      reject({ status: 'Not Supported', error: 'Apple pay is not supported in this platform' });
    }
  });
};

const isSamsungPaySupported = (serviceId) => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'android') {
      // Native impl
      NiSdk.isSamsungPayEnabled(serviceId, (status) => {
        resolve(status);
      });
    } else {
      reject({ status: 'Not Supported', error: 'Samsung pay is not supported in this platform' });
    }
  });
};

const isApplePaySupported = () => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'ios') {
      // Native impl
      NiSdk.isApplePaySupported((isSupported) => {
        resolve(isSupported);
      });
    } else {
      reject({ status: 'Not Supported', error: 'Apple pay is not supported in this platform' });
    }
  });
};

/**
 * @typedef {Object} googlePayConfig
 * @property {string} merchantName
 * @property {string} gateway
 * @property {string} gatewayMerchantId
 * @property {string} environment - 'TEST' or 'PRODUCTION'
 * @property {string} [merchantId] - Optional Google Pay merchant ID
 * @property {string} [merchantOrigin] - Optional merchant origin URL
 * */

/**
 * Use this to initiate a Google Pay transaction.
 * @param order - order info received from NGenius
 * @param {googlePayConfig} googlePayConfig - config for Google Pay
 * */

// ISO 4217 minor-unit exponents that differ from the common 2 decimal places.
const ZERO_DECIMAL_CURRENCIES = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
const THREE_DECIMAL_CURRENCIES = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];

const getMinorUnitExponent = (currencyCode) => {
  const code = String(currencyCode || '').toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.includes(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.includes(code)) return 3;
  return 2;
};

const initiateGooglePay = (order, googlePayConfig) => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'android') {
      if (!NiSdk) {
        reject({ status: 'Error', error: 'Native module NiSdk is not available' });
        return;
      }
      if (!order) {
        reject({ status: 'Error', error: 'Order not found' });
        return;
      }
      if (!order.amount || !order.amount.value || !order.amount.currencyCode) {
        reject({ status: 'Error', error: 'Order amount is missing' });
        return;
      }
      if (!googlePayConfig) {
        reject({ status: 'Error', error: 'Google Pay configuration is missing' });
        return;
      }
      if (!googlePayConfig.merchantName) {
        reject({ status: 'Error', error: 'Merchant name is not found' });
        return;
      }
      if (!googlePayConfig.gateway) {
        reject({ status: 'Error', error: 'Gateway is not found' });
        return;
      }
      if (!googlePayConfig.gatewayMerchantId) {
        reject({ status: 'Error', error: 'Gateway merchant ID is not found' });
        return;
      }

      // Use formattedValue from order response (as per paypage-app pattern)
      // formattedValue is already correctly formatted for the currency (handles 2, 3, or 0 decimal places)
      // If formattedValue is not available, convert minor units using the currency's ISO 4217 exponent
      const exponent = getMinorUnitExponent(order.amount.currencyCode);
      const amount = order.amount.formattedValue || (order.amount.value / Math.pow(10, exponent)).toFixed(exponent);
      
      const orderDetails = {
        amount: amount,
        currencyCode: order.amount.currencyCode
      };

      return NiSdk.initiateGooglePay(googlePayConfig, orderDetails, (status, tokenOrError) => {
        switch (status) {
          case "Success":
            resolve({ status, token: tokenOrError });
            break;
          case "Failed":
          case "Aborted":
          default:
            reject({ status, error: tokenOrError });
        }
      });
    } else {
      reject({ status: 'Not Supported', error: 'Google Pay is not supported on this platform' });
    }
  });
};

const isGooglePaySupported = (googlePayConfig) => {
  return new Promise((resolve, reject) => {
    if (Platform.OS === 'android') {
      if (!NiSdk || !NiSdk.isGooglePaySupported) {
        reject({ status: 'Not Supported', error: 'Google Pay is not available' });
        return;
      }
      const config = googlePayConfig || { environment: 'PRODUCTION' };
      NiSdk.isGooglePaySupported(config, (isSupported) => {
        resolve(isSupported);
      });
    } else {
      reject({ status: 'Not Supported', error: 'Google Pay is not supported on this platform' });
    }
  });
};

// A normalised sdk config function
const configureSDK = (config) => {
  if (!config) {
    return;
  }

  // Same options on both platforms.
  const nativeConfig = {};
  if ('shouldShowOrderAmount' in config) {
    nativeConfig.shouldShowOrderAmount = config.shouldShowOrderAmount;
  }
  if ('shouldShowCancelAlert' in config) {
    nativeConfig.shouldShowCancelAlert = config.shouldShowCancelAlert;
  }

  if (Platform.OS === 'android') {
    if ('language' in config) {
      nativeConfig.language = config.language;
    }
    if (Object.keys(nativeConfig).length > 0) {
      NiSdk.configureSDK(nativeConfig);
    }
  }

  if (Platform.OS === 'ios') {
    if ('language' in config) {
      NiSdk.setLocale(config.language);
    }
    if (Object.keys(nativeConfig).length > 0) {
      NiSdk.configureSDK(nativeConfig);
    }
  }
}

const executeThreeDSTwo = (paymentResponse) => {
  return new Promise((resolve, reject) => {
    return NiSdk.executeThreeDSTwo(paymentResponse, (status, error) => {
      switch (status) {
        case "Success":
          resolve({ status });
          break;
        case "Failed":
        case "Aborted":
        default:
          reject(paymentFailure(status, error));
      }
    });
  })
}

// export * from './apple-pay-constants';
export {
  initiateCardPayment,
  initiateSamsungPay,
  initiateApplePay,
  initiateGooglePay,
  isSamsungPaySupported,
  isApplePaySupported,
  isGooglePaySupported,
  configureSDK,
  executeThreeDSTwo
};
