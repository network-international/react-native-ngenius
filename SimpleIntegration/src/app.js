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
import SavedCardFrame from './save-card-frame';

const SAVE_CARD_KEY = 'SAVE_CARD_KEY';

// The backend decides what this product costs; the app never sends an amount.
const SAMPLE_PRODUCT_ID = 'sample-1-aed';

const showCheckoutError = (err) => {
  Alert.alert(err.title, err.message, [{ text: 'OK' }], { cancelable: false });
};

const storeData = async (key, value) => {
  try {
    const jsonValue = JSON.stringify(value);
    await AsyncStorage.setItem(key, jsonValue);
    return 1;
  } catch (e) {
    return 0;
  }
};

const getStoredData = async (key) => {
  try {
    const jsonValue = await AsyncStorage.getItem(key);
    return jsonValue != null ? JSON.parse(jsonValue) : null;
  } catch (e) {
    return null;
  }
};

const App = () => {
  const [isEnglish, setIsEnglish] = useState(true);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [walletStart, setWalletStart] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [showGooglePay, setShowGooglePay] = useState(false);
  const [showAmount, setShowAmount] = useState(true);
  const [shouldSaveCard, setShouldSaveCard] = useState(false);
  const [savedCard, setSavedCard] = useState(null);

  useEffect(() => {
    configureSDK({
      language: isEnglish ? 'en' : 'ar',
      shouldShowOrderAmount: showAmount,
    });
  }, [isEnglish, showAmount]);

  const fetchOnAppBoot = async () => {
    const savedCardDetailsFromStorage = await getStoredData(SAVE_CARD_KEY);
    if (savedCardDetailsFromStorage !== null) {
      setSavedCard(savedCardDetailsFromStorage);
      setShouldSaveCard(true);
    }
  };

  useEffect(() => {
    fetchOnAppBoot();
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
      if (savedCard !== null) {
        throw new CheckoutError('SAVED_CARD_UNAVAILABLE');
      }
      const { order } = await createCheckout(SAMPLE_PRODUCT_ID);
      await initiateCardPayment(order);

      Alert.alert(
        'Success',
        'Payment was successful',
        [{ text: 'OK' }],
        { cancelable: false },
      );
    } catch (err) {
      // Log only redacted diagnostics: the error name and the HTTP status. Response bodies,
      // request URLs and query strings are not logged or shown to the user.
      const status = err?.response?.status ?? err?.httpStatus;
      console.log('[Payment error]', { name: err?.name ?? 'Error', status: status ?? null });
      if (err instanceof CheckoutError) {
        showCheckoutError(err);
        return;
      }
      Alert.alert(
        'Error',
        'Payment was not successful. Please try again.',
        [{ text: 'OK' }],
        { cancelable: false },
      );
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
    } catch (err) {
      setCreatingOrder(false);
      if (err instanceof CheckoutError) {
        showCheckoutError(err);
      }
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
    } catch (err) {
      setCreatingOrder(false);
      if (err instanceof CheckoutError) {
        showCheckoutError(err);
      }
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

      const resp = await initiateGooglePay(order, googlePay);
      
      if (!resp.token) {
        throw new Error('Google Pay token not received');
      }
      
      // Ensure token is a string (it should be JSON string from Google Pay)
      const tokenString = typeof resp.token === 'string' ? resp.token : JSON.stringify(resp.token);
      
      await submitGooglePay(order.reference, tokenString);
      
      Alert.alert(
        'Success',
        'Google Pay payment was successful',
        [{ text: 'OK' }],
        { cancelable: false },
      );
    } catch (err) {
      if (err instanceof CheckoutError) {
        showCheckoutError(err);
        return;
      }
      Alert.alert(
        'Error',
        `Google Pay payment failed: ${err.error || err.message || err.status || 'Unknown error'}`,
        [{ text: 'OK' }],
        { cancelable: false },
      );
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

  const toggleSaveCard = () => {
    if (!shouldSaveCard) {
      showCheckoutError(new CheckoutError('SAVE_CARD_UNAVAILABLE'));
      return;
    }
    setSavedCard(null);
    storeData(SAVE_CARD_KEY, null);
    setShouldSaveCard(false);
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
      {savedCard && <SavedCardFrame cardDetails={savedCard} />}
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
      <Text style={{ paddingVertical: 20 }}>
        {shouldSaveCard ? 'Saving card' : 'Not saving card'}
      </Text>
      <Switch
        trackColor={{ false: '#808080', true: '#000000' }}
        thumbColor={shouldSaveCard ? '#FFFFFF' : '#FFFFFF'}
        onValueChange={toggleSaveCard}
        value={shouldSaveCard}
      />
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
  loader: {
    marginVertical: 0,
  },
  loadingText: {
    fontSize: 20,
    marginVertical: 25,
  },
});

export default App;
