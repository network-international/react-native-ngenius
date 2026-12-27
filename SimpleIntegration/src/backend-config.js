// Client-safe settings. Everything in this file ships inside the app and can be read by anyone who
// has it, so never add an API key, a gateway access token or any other merchant credential.
// See ../BACKEND.md for what the backend has to provide.

// HTTPS base URL of your merchant backend, e.g. 'https://shop.example.com'.
export const MERCHANT_BACKEND_URL = '';

// Returns the signed-in shopper's session token for your backend, or null when nobody is signed in.
// This sample has no sign-in: connect your app's own session here. Do not hardcode a token.
export const getShopperSession = async () => null;
