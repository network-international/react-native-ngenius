import React, { useCallback, useState, useMemo, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableHighlight,
  ActivityIndicator,
  Switch,
  Alert,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  initiateCardPayment,
  initiateSamsungPay,
  initiateApplePay,
  initiateGooglePay,
  isApplePaySupported,
  isSamsungPaySupported,
  isGooglePaySupported,
  configureSDK,
} from '@network-international/react-native-ngenius';

import { CheckoutError, createCheckout, submitGooglePay } from './merchant-backend';

const SAVE_CARD_KEY = 'SAVE_CARD_KEY';

// The backend decides what this product costs; the app never sends an amount.
const SAMPLE_PRODUCT_ID = 'sample-1-aed';

const showCheckoutError = (err) => {
  Alert.alert(err.title, err.message, [{ text: 'OK' }], { cancelable: false });
};

// What a rejected SDK call says about the payment. Any other status leaves the result unknown.
const SDK_FAILURES = {
  Aborted: 'CANCELLED',
  Failed: 'FAILED',
  // The SDK refused the request before sending a payment.
  PaymentFailed: 'NOT_STARTED',
  Error: 'NOT_STARTED',
  'Not Supported': 'NOT_STARTED',
};

const showPaymentProblem = (err) => {
  // Log only redacted diagnostics: the error name and the HTTP status. Response bodies,
  // request URLs and query strings are not logged or shown to the user.
  const status = err?.response?.status ?? err?.httpStatus;
  console.log('[Payment error]', { name: err?.name ?? 'Error', status: status ?? null });
  showCheckoutError(
    err instanceof CheckoutError ? err : new CheckoutError(SDK_FAILURES[err?.status] ?? 'UNCONFIRMED'),
  );
};

// Neither the SDK's "Success" nor an accepted Google Pay request proves that the money was taken.
// Only the merchant backend can confirm that. See "Payment status" in BACKEND.md.
const showPaymentSubmitted = () => {
  Alert.alert('Payment submitted', 'Awaiting confirmation', [{ text: 'OK' }], { cancelable: false });
};

// Earlier versions kept a saved card here in plain text, including its reusable payment token.
// Delete it without reading it. If that fails, the next launch tries again.
const removeLegacySavedCard = async () => {
  try {
    await AsyncStorage.removeItem(SAVE_CARD_KEY);
  } catch (err) {
    console.log('[Saved card cleanup error]', { name: err?.name ?? 'Error' });
  }
};

const App = () => {
  const [isEnglish, setIsEnglish] = useState(true);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [walletStart, setWalletStart] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [showGooglePay, setShowGooglePay] = useState(false);
  const [showAmount, setShowAmount] = useState(true);

  useEffect(() => {
    configureSDK({
      language: isEnglish ? 'en' : 'ar',
      shouldShowOrderAmount: showAmount,
    });
  }, [isEnglish, showAmount]);

  useEffect(() => {
    removeLegacySavedCard();
  }, []);

  // Use this effect to get the status of Samsung Pay, Apple Pay, and Google Pay availability
  const getWalletStatus = useCallback(async () => {
    if (Platform.OS === 'ios') {
      const isApplePayEnabled = await isApplePaySupported();
      setShowWallet(isApplePayEnabled);
    } else if (Platform.OS === 'android') {
      try {
        const isSamsungPayEnabled = await isSamsungPaySupported("61458396ab0c44738b7670");
        setShowWallet(isSamsungPayEnabled);
      } catch {
        setShowWallet(false);
      }
      // Check Google Pay availability
      try {
        const isGooglePayEnabled = await isGooglePaySupported({ environment: 'PRODUCTION' });
        setShowGooglePay(isGooglePayEnabled);
      } catch (e) {
        setShowGooglePay(false);
      }
    }
  }, []);

  useEffect(() => {
    getWalletStatus();
  }, [getWalletStatus]);

  // When card is selected as mode of payment
  const onClickPay = async () => {
    try {
      setCreatingOrder(true);
      const { order } = await createCheckout(SAMPLE_PRODUCT_ID);
      await initiateCardPayment(order);
      showPaymentSubmitted();
    } catch (err) {
      showPaymentProblem(err);
    } finally {
      setCreatingOrder(false);
    }
  };

  // When Samsung pay is selected as mode of payment
  const onClickSamsungPay = useCallback(async () => {
    // Create order
    try {
      setCreatingOrder(true);
      const { order } = await createCheckout(SAMPLE_PRODUCT_ID);
      setWalletStart(true);
      // Attempt Samsung Pay
      await initiateSamsungPay(
        order,
        '', // Merchant name here
        '', //Your service id here
      );
      showPaymentSubmitted();
    } catch (err) {
      setCreatingOrder(false);
      showPaymentProblem(err);
    } finally {
      setCreatingOrder(false);
      setWalletStart(false);
    }
  }, []);

  // When Apple pay is selected as mode of payment
  const onClickApplePay = useCallback(async () => {
    // Create order
    try {
      setCreatingOrder(true);
      const { order } = await createCheckout(SAMPLE_PRODUCT_ID);
      setWalletStart(true);
      // Attempt Apple Pay
      await initiateApplePay(order, {
        merchantIdentifier: 'com.xyz.a', // Merchant ID created in Apple's portal
        countryCode: 'AE', // Country code of the order
        merchantName: 'Test Merchant', // name of the merchant to be shown in Apple Pay button
      });
      showPaymentSubmitted();
    } catch (err) {
      setCreatingOrder(false);
      showPaymentProblem(err);
    } finally {
      setCreatingOrder(false);
      setWalletStart(false);
    }
  }, []);

  // When Google Pay is selected as mode of payment
  const onClickGooglePay = useCallback(async () => {
    try {
      setCreatingOrder(true);
      const { order, googlePay } = await createCheckout(SAMPLE_PRODUCT_ID);
      if (!googlePay) {
        throw new CheckoutError('GOOGLE_PAY_UNAVAILABLE');
      }
      setWalletStart(true);

      // Google Pay only returns a token here, so a failure at this step cannot have charged anyone.
      const resp = await initiateGooglePay(order, googlePay).catch((err) => {
        throw new CheckoutError(err?.status === 'Aborted' ? 'CANCELLED' : 'NOT_STARTED');
      });
      
      if (!resp?.token) {
        throw new CheckoutError('NOT_STARTED');
      }
      
      // Ensure token is a string (it should be JSON string from Google Pay)
      const tokenString = typeof resp.token === 'string' ? resp.token : JSON.stringify(resp.token);
      
      await submitGooglePay(order.reference, tokenString);
      showPaymentSubmitted();
    } catch (err) {
      showPaymentProblem(err);
    } finally {
      setCreatingOrder(false);
      setWalletStart(false);
    }
  }, []);

  const disabledStyle = useMemo(
    () => ({ backgroundColor: creatingOrder ? 'gray' : 'black' }),
    [creatingOrder],
  );

  const toggleSwitch = () => {
    setIsEnglish((prev) => {
      configureSDK({ language: !prev ? 'en' : 'ar' });
      return !prev;
    });
  };

  const toggleAmount = () => {
    setShowAmount((prev) => {
      configureSDK({ shouldShowOrderAmount: !prev });
      return !prev;
    });
  };

  const walletStartMessage = useMemo(() => {
    if (Platform.OS === 'android') {
      return 'Starting Wallet Payment...';
    }
    return 'Starting Apple Pay...';
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.welcome} testID="Label">
        NGenius React native SDK
      </Text>
      <TouchableHighlight
        disabled={creatingOrder}
        style={StyleSheet.compose(styles.button, disabledStyle)}
        onPressOut={onClickPay}>
        <Text style={styles.buttonLabel}>Pay 1 AED using Card</Text>
      </TouchableHighlight>
      {showWallet && (
        <TouchableHighlight
          disabled={creatingOrder}
          style={StyleSheet.compose(styles.button, disabledStyle)}
          onPressOut={
            Platform.OS === 'android' ? onClickSamsungPay : onClickApplePay
          }>
          <Text style={styles.buttonLabel}>
            {`Pay 1 AED using ${Platform.OS === 'android' ? 'Samsung' : 'Apple'
              } Pay`}
          </Text>
        </TouchableHighlight>
      )}
      {showGooglePay && Platform.OS === 'android' && (
        <TouchableHighlight
          disabled={creatingOrder}
          style={StyleSheet.compose(styles.button, disabledStyle)}
          onPressOut={onClickGooglePay}>
          <Text style={styles.buttonLabel}>Pay 1 AED using Google Pay</Text>
        </TouchableHighlight>
      )}
      <Text style={styles.savedCardsNotice}>
        Saved cards are unavailable until a merchant backend is connected.
      </Text>
      {Platform.OS === 'ios' && (
        <>
          <Text style={{ paddingVertical: 20 }}>
            {isEnglish ? 'English' : 'Arabic'}
          </Text>
          <Switch
            trackColor={{ false: '#FFFFFF', true: '#000000' }}
            thumbColor={isEnglish ? '#FFFFFF' : '#FFFFFF'}
            ios_backgroundColor="#FFFFFF"
            onValueChange={toggleSwitch}
            value={isEnglish}
          />
        </>
      )}
      {Platform.OS === 'android' && (
        <>
          <Text style={{ paddingVertical: 20 }}>
            {showAmount
              ? 'Show amount in pay button'
              : 'Hide amount in pay button'}
          </Text>
          <Switch
            trackColor={{ false: '#808080', true: '#000000' }}
            thumbColor={showAmount ? '#FFFFFF' : '#FFFFFF'}
            onValueChange={toggleAmount}
            value={showAmount}
          />
        </>
      )}
      <Text style={styles.loadingText}>
        {creatingOrder
          ? walletStart
            ? walletStartMessage
            : 'Creating Order...'
          : ''}
      </Text>
      <ActivityIndicator
        size="large"
        color="black"
        style={styles.loader}
        animating={creatingOrder}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5FCFF',
  },
  welcome: {
    fontSize: 30,
    textAlign: 'center',
    marginVertical: 50,
  },
  buttonLabel: { color: 'white', fontWeight: '700' },
  button: {
    width: '80%',
    height: 50,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
    marginVertical: 20,
  },
  savedCardsNotice: {
    width: '80%',
    textAlign: 'center',
    paddingVertical: 20,
  },
  loader: {
    marginVertical: 0,
  },
  loadingText: {
    fontSize: 20,
    marginVertical: 25,
  },
});

export default App;
