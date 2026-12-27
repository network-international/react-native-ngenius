package ae.network;

import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.List;

import payment.sdk.android.core.Order;
import payment.sdk.android.core.PaymentResponse;

public class Utils {
    private static ReadableMap getMapOrNull(ReadableMap map, String key) {
        return map != null && map.hasKey(key) && map.getType(key) == ReadableType.Map ? map.getMap(key) : null;
    }

    private static PaymentResponse.Href getHrefFromLinks(ReadableMap linksMap, String urlKey) {
        ReadableMap urlMap = getMapOrNull(linksMap, urlKey);
        if (urlMap == null || !urlMap.hasKey("href") || urlMap.getType("href") != ReadableType.String) {
            return null;
        }
        PaymentResponse.Href href = new PaymentResponse.Href();
        href.setHref(urlMap.getString("href"));
        return href;
    }

    private static PaymentResponse.Href getRequiredHrefFromLinks(ReadableMap linksMap, String urlKey) {
        PaymentResponse.Href href = getHrefFromLinks(linksMap, urlKey);
        if (href == null || !isHttpsUrl(href.getHref())) {
            // Name the relation only: the URL identifies the order and payment.
            throw new IllegalArgumentException("Missing or invalid payment response link: " + urlKey);
        }
        return href;
    }

    private static boolean isHttpsUrl(String url) {
        try {
            URI uri = new URI(url);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null;
        } catch (URISyntaxException e) {
            return false;
        }
    }

    /**
     * Builds the SDK's payment response for 3-D Secure 2.
     *
     * @throws IllegalArgumentException if a link that 3-D Secure 2 needs is missing or is not an HTTPS URL
     */
    public static PaymentResponse buildPaymentResponseFromReadableMap(ReadableMap paymentResponseMap) {
        PaymentResponse paymentResponse = new PaymentResponse();
        paymentResponse.setOrderReference(paymentResponseMap.getString("orderReference"));
        paymentResponse.setAuthenticationCode(paymentResponseMap.getString("authenticationCode"));
        paymentResponse.setOutletId(paymentResponseMap.getString("outletId"));
        paymentResponse.setReference(paymentResponseMap.getString("reference"));

        // Relation names follow PaymentResponse.Links in payment-sdk-core 5.2.7. The gateway's 3DS2
        // payment response has no payment or payment-authorization link, so those two are optional.
        ReadableMap linksMap = getMapOrNull(paymentResponseMap, "_links");
        PaymentResponse.Links links = new PaymentResponse.Links();
        links.setPaymentAuthorizationUrl(getHrefFromLinks(linksMap, "payment-authorization"));
        links.setPaymentUrl(getHrefFromLinks(linksMap, "payment"));
        links.setThreeDSAuthenticationsUrl(getRequiredHrefFromLinks(linksMap, "cnp:3ds2-authentication"));
        links.setThreeDSChallengeResponseUrl(getRequiredHrefFromLinks(linksMap, "cnp:3ds2-challenge-response"));
        paymentResponse.setLinks(links);

        ReadableMap threeDSTwoMap = paymentResponseMap.getMap("3ds2");
        if(threeDSTwoMap != null) {
            PaymentResponse.ThreeDSTwo threeDSTwo = new PaymentResponse.ThreeDSTwo();
            threeDSTwo.setMessageVersion(threeDSTwoMap.getString("messageVersion"));
            threeDSTwo.setThreeDSMethodURL(threeDSTwoMap.getString("threeDSMethodURL"));
            threeDSTwo.setThreeDSServerTransID(threeDSTwoMap.getString("threeDSServerTransID"));
            threeDSTwo.setDirectoryServerID(threeDSTwoMap.getString("directoryServerID"));
            paymentResponse.setThreeDSTwo(threeDSTwo);
        }

        return paymentResponse;
    }

    public static Order constructOrderFromReadableMap(ReadableMap orderMap) {
        Order order = new Order();

        // Outlet and referenceID
        order.setOutletId(orderMap.getString("outletId"));
        order.setReference(orderMap.getString("reference"));

        // Need to revisit this and add a builder to make it look better
        Order.Amount amount = new Order.Amount();
        amount.setCurrencyCode(orderMap.getMap("amount").getString("currencyCode"));
        // payment-sdk-core 5.x changed Order.Amount.setValue to take a Double
        // (was int-compatible in 3.0.x); cast so the int amount autoboxes correctly.
        amount.setValue((double) orderMap.getMap("amount").getInt("value"));
        order.setAmount(amount);

        // Set links
        Order.Links links = new Order.Links();

        Order.Href paymentHref = new Order.Href();
        Order.Href paymentAuthHref = new Order.Href();

        paymentHref.setHref(orderMap.getMap("_links").getMap("payment").getString("href"));
        paymentAuthHref.setHref(orderMap.getMap("_links").getMap("payment-authorization").getString("href"));

        links.setPaymentAuthorizationUrl(paymentAuthHref);
        links.setPaymentUrl(paymentHref);
        order.setLinks(links);

        // Set PaymentMethods
        Order.PaymentMethods paymentMethods = new Order.PaymentMethods();

        ReadableArray cardsArray = orderMap.getMap("paymentMethods").getArray("card");
        List<String> cards = new ArrayList<>();
        for (int i = 0; i < cardsArray.size(); i++) {
            cards.add(cardsArray.getString(i));
        }
        paymentMethods.setCard(cards);

        ReadableArray walletsArray = orderMap.getMap("paymentMethods").getArray("wallet");
        List<String> wallets = new ArrayList<>();
        for (int i = 0; i < walletsArray.size(); i++) {
            wallets.add(walletsArray.getString(i));
        }
        paymentMethods.setWallet(wallets.toArray(new String[0]));

        order.setPaymentMethods(paymentMethods);

        // Set embeddedObject
        Order.PaymentLinks paymentLinks = new Order.PaymentLinks();
        Order.Href samsungPayHref = new Order.Href();
        samsungPayHref.setHref(
                orderMap.getMap("_embedded")
                        .getArray("payment")
                        .getMap(0)
                        .getMap("_links")
                        .getMap("payment:samsung_pay")
                        .getString("href")
        );

        paymentLinks.setSamsungPayLink(samsungPayHref);

        Order.Payment payment = new Order.Payment();
        payment.setLinks(paymentLinks);

        Order.Embedded embedded = new Order.Embedded();
        embedded.setPayment(new Order.Payment[]{payment});
        order.setEmbedded(embedded);
        return order;
    }
}
