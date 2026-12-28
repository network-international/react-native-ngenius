#import "NiSdk.h"
#import <PassKit/PassKit.h>
#import <React/RCTInvalidating.h>

@class NiPaymentAttempt;

@interface NiSdk () <RCTInvalidating>
// The one payment in progress. NISdk presents every payment over the root view controller, so
// they all share this slot. It is only touched on the main queue (see methodQueue), which is also
// where NISdk calls its delegate.
@property (nonatomic, strong, nullable) NiPaymentAttempt *activeAttempt;
- (void)finishAttempt:(NiPaymentAttempt *)attempt status:(NSString *)status;
@end

// The delegate of a single payment. NISdk holds its delegate weakly and creates one payment page
// per launch, so a result can only reach the attempt that launched that page, and a page that
// outlives its attempt has nothing left to report to.
@interface NiPaymentAttempt : NSObject <CardPaymentDelegate>
@property (nonatomic, weak) NiSdk *bridge;
@property (nonatomic, copy) RCTResponseSenderBlock callback;
@property (nonatomic, weak) UIViewController *paymentPage;
@property (nonatomic) BOOL hasPresentedPage;
@end

@implementation NiPaymentAttempt

// Outcomes other than success, failure and cancellation keep their own names: funds may already
// be held, so the merchant has to check the order before offering a retry.
- (void)paymentDidCompleteWith:(enum PaymentStatus)status {
    NSString *result = @"Failed";
    switch (status) {
        case PaymentStatusPaymentSuccess: result = @"Success"; break;
        case PaymentStatusPaymentFailed: result = @"Failed"; break;
        case PaymentStatusPaymentCancelled: result = @"Aborted"; break;
        case PaymentStatusInValidRequest: result = @"InvalidRequest"; break;
        case PaymentStatusPaymentPostAuthReview: result = @"PostAuthReview"; break;
        case PaymentStatusPartialAuthDeclined: result = @"PartialAuthDeclined"; break;
        case PaymentStatusPartialAuthDeclineFailed: result = @"PartialAuthDeclineFailed"; break;
        case PaymentStatusPartiallyAuthorised: result = @"PartiallyAuthorised"; break;
    }
    [self.bridge finishAttempt:self status:result];
}

@end

// How long a payment waits for another screen, such as a closing React Native Modal, to go away.
static const NSInteger NiMaxPresentationChecks = 20;
static const NSTimeInterval NiPresentationCheckInterval = 0.1;

@implementation NiSdk

RCT_EXPORT_MODULE()

- (dispatch_queue_t)methodQueue {
    return dispatch_get_main_queue();
}

- (void)invalidate {
    self.activeAttempt = nil;
}

/// Reserves the payment slot, or reports busy to `callback` and returns nil if it is taken.
- (nullable NiPaymentAttempt *)beginAttemptWithCallback:(RCTResponseSenderBlock)callback {
    NiPaymentAttempt *current = self.activeAttempt;
    if (current.hasPresentedPage && current.paymentPage.presentingViewController == nil) {
        // The app dismissed the payment page itself, so NISdk will not report a result for it.
        [self finishAttempt:current status:@"Failed"];
    }
    if (self.activeAttempt) {
        callback(@[@"Busy", @"Another payment is already in progress"]);
        return nil;
    }
    NiPaymentAttempt *attempt = [NiPaymentAttempt new];
    attempt.bridge = self;
    attempt.callback = callback;
    self.activeAttempt = attempt;
    return attempt;
}

/// Releases the slot and reports the result to JS. Does nothing for an attempt that has finished.
- (void)finishAttempt:(NiPaymentAttempt *)attempt status:(NSString *)status {
    if (attempt == nil || self.activeAttempt != attempt) {
        return;
    }
    RCTResponseSenderBlock callback = attempt.callback;
    self.activeAttempt = nil;
    callback(@[status]);
}

/// Presents a payment page. UIKit silently drops a presentation over a parent that is already
/// presenting, which would leave the attempt without a result, so wait for the parent to be free
/// and fail the attempt if the page still does not appear.
- (void)presentAttempt:(NiPaymentAttempt *)attempt
                checks:(NSInteger)checks
                 using:(void (^)(UIViewController *parent))present {
    if (self.activeAttempt != attempt) {
        return;
    }
    UIViewController *parent = [[[[UIApplication sharedApplication] delegate] window] rootViewController];
    if (parent == nil || parent.presentedViewController != nil) {
        if (parent == nil || checks >= NiMaxPresentationChecks) {
            NSLog(@"[NiSdk] payment page not presented: %@", parent ? @"another screen is open" : @"no root view controller");
            [self finishAttempt:attempt status:@"Failed"];
            return;
        }
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(NiPresentationCheckInterval * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            [self presentAttempt:attempt checks:checks + 1 using:present];
        });
        return;
    }
    present(parent);
    // NISdk queues the presentation on the main queue, so it has happened once this block runs.
    dispatch_async(dispatch_get_main_queue(), ^{
        UIViewController *page = parent.presentedViewController;
        if (self.activeAttempt != attempt) {
            // NISdk rejected the payment before its page opened, then opened the page anyway. The
            // shopper cannot close it and it would block every later payment, so close it here.
            // UIKit ignores a dismissal while the page is still being presented.
            if (page.transitionCoordinator) {
                [page.transitionCoordinator animateAlongsideTransition:nil completion:^(id<UIViewControllerTransitionCoordinatorContext> context) {
                    [page dismissViewControllerAnimated:NO completion:nil];
                }];
            } else {
                [page dismissViewControllerAnimated:NO completion:nil];
            }
            return;
        }
        attempt.paymentPage = page;
        attempt.hasPresentedPage = page != nil;
        if (!attempt.hasPresentedPage) {
            [self finishAttempt:attempt status:@"Failed"];
        }
    });
}

+ (BOOL)requiresMainQueueSetup {
  // The native SDK underneath this bridge is the same binary a native integration uses, so
  // it cannot tell on its own that it is running inside React Native. Declare it here, once,
  // before any request can be made.
  [NISdk sharedInstance].platform = NIPlatformIOSReactNative;
  return YES;
}

RCT_EXPORT_METHOD(initiateCardPaymentUI:(NSDictionary *)orderResponse cardPayResponse:(RCTResponseSenderBlock)cardPayResponse) {
    NiPaymentAttempt *attempt = [self beginAttemptWithCallback:cardPayResponse];
    if (!attempt) {
        return;
    }

    NSError *error;
    NSData *orderResponseJsonData = [NSJSONSerialization dataWithJSONObject: orderResponse options: 0 error:&error];
    if (!orderResponseJsonData) {
        NSLog(@"Got an error: %@", error);
        [self finishAttempt:attempt status:@"Failed"];
    } else {
        NSError *decodeError = nil;
        OrderResponse *orderResponse = [OrderResponse decodeFromData: orderResponseJsonData error: &decodeError];
        // Guard: decoding the order can fail (e.g. an unexpected field type). The
        // SDK's `order` param is non-optional, so passing a nil order crashed with
        // EXC_BAD_ACCESS (0x0) inside PaymentViewController. Log the real reason and
        // surface a failure to JS instead of crashing.
        if (!orderResponse) {
            NSLog(@"[NiSdk] initiateCardPaymentUI: OrderResponse decode FAILED: %@", decodeError);
            [self finishAttempt:attempt status:@"PaymentFailed"];
            return;
        }
        [self presentAttempt:attempt checks:0 using:^(UIViewController *parent) {
            NISdk *sdkInstance = [NISdk sharedInstance];
            [sdkInstance showCardPaymentViewWithCardPaymentDelegate: attempt overParent:parent for: orderResponse];
        }];
    }
}

RCT_EXPORT_METHOD(initiateApplePay:(NSDictionary *)orderResponse applePayConfig:(NSDictionary *)applePayConfig applePayResponse:(RCTResponseSenderBlock)applePayResponse) {
    NiPaymentAttempt *attempt = [self beginAttemptWithCallback:applePayResponse];
    if (!attempt) {
        return;
    }

    NSError *error;
    NSData *orderResponseJsonData = [NSJSONSerialization dataWithJSONObject: orderResponse options: 0 error:&error];
    if (!orderResponseJsonData) {
        NSLog(@"Got an error: %@", error);
        [self finishAttempt:attempt status:@"Failed"];
    } else {
        NSError *decodeError = nil;
        OrderResponse *orderResponse = [OrderResponse decodeFromData: orderResponseJsonData error: &decodeError];
        // Guard: decoding the order can fail (e.g. an unknown payment-method value
        // such as a new wallet/card scheme). The SDK's `for:` param is non-optional,
        // so passing a nil order crashes with EXC_BAD_ACCESS (0x0) inside the native
        // Apple Pay flow. Log the real reason and surface a failure to JS instead of
        // crashing — matching initiateCardPaymentUI above.
        if (!orderResponse) {
            NSLog(@"[NiSdk] initiateApplePay: OrderResponse decode FAILED: %@", decodeError);
            [self finishAttempt:attempt status:@"PaymentFailed"];
            return;
        }
        PKPaymentRequest *applePayRequest = [[PKPaymentRequest alloc] init];
        
        applePayRequest.merchantIdentifier = applePayConfig[@"merchantIdentifier"];
        applePayRequest.countryCode = applePayConfig[@"countryCode"];
        applePayRequest.currencyCode = applePayConfig[@"currencyCode"];
        applePayRequest.requiredShippingContactFields = [[NSSet alloc] initWithObjects: PKContactFieldPostalAddress, PKContactFieldEmailAddress, PKContactFieldPhoneNumber, nil];
        applePayRequest.merchantCapabilities = PKMerchantCapabilityDebit | PKMerchantCapabilityCredit | PKMerchantCapability3DS;
        applePayRequest.requiredBillingContactFields = [[NSSet alloc] initWithObjects: PKContactFieldPostalAddress, PKContactFieldName, nil];
        
        NSMutableArray<PKPaymentSummaryItem *> *summaryItems = [[NSMutableArray alloc] initWithCapacity: 1];
        [summaryItems addObject: [PKPaymentSummaryItem
                                         summaryItemWithLabel: applePayConfig[@"merchantName"]
                                         amount: [[NSDecimalNumber alloc] initWithFloat: [applePayConfig[@"totalAmount"] floatValue]]]];
        applePayRequest.paymentSummaryItems = summaryItems;
    
        [self presentAttempt:attempt checks:0 using:^(UIViewController *parent) {
            NISdk *sdkInstance = [NISdk sharedInstance];
            
            [sdkInstance initiateApplePayWithApplePayDelegate: self
            cardPaymentDelegate: attempt
                     overParent: parent
                            for: orderResponse
                           with: applePayRequest];
        }];
    }
}

RCT_EXPORT_METHOD(isApplePaySupported:(RCTResponseSenderBlock)sendResponse) {
    NISdk *sdkInstance = [NISdk sharedInstance];
    Boolean isApplyPaySupportedOnDevice = [sdkInstance deviceSupportsApplePay];
    sendResponse(@[[NSNumber numberWithBool:isApplyPaySupportedOnDevice]]);
}

RCT_EXPORT_METHOD(configureSDK:(NSDictionary *)config) {
    NISdk *sdkInstance = [NISdk sharedInstance];
    if (config[@"shouldShowOrderAmount"] != nil) {
        sdkInstance.shouldShowOrderAmount = [config[@"shouldShowOrderAmount"] boolValue];
    }
    if (config[@"shouldShowCancelAlert"] != nil) {
        sdkInstance.shouldShowCancelAlert = [config[@"shouldShowCancelAlert"] boolValue];
    }
}

RCT_EXPORT_METHOD(setLocale:(NSString *) language) {
    NISdk *sdkInstance = [NISdk sharedInstance];
    [sdkInstance setSDKLanguageWithLanguage: language];
}

RCT_EXPORT_METHOD(executeThreeDSTwo:(NSDictionary *)paymentResponseDict
                  threeDSTwoResponse:(RCTResponseSenderBlock)threeDSTwoResponse) {
    NiPaymentAttempt *attempt = [self beginAttemptWithCallback:threeDSTwoResponse];
    if (!attempt) {
        return;
    }

    NSError *error;
    NSData *paymentResponseJsonData = [NSJSONSerialization dataWithJSONObject: paymentResponseDict options: 0 error:&error];
    if (!paymentResponseJsonData) {
        NSLog(@"Got an error: %@", error);
        [self finishAttempt:attempt status:@"Failed"];
    } else {
        NSError *decodeError = nil;
        PaymentResponse *paymentResponse = [PaymentResponse decodeFromData: paymentResponseJsonData error: &decodeError];
        if (!paymentResponse) {
            NSLog(@"[NiSdk] executeThreeDSTwo: PaymentResponse decode FAILED: %@", decodeError);
            [self finishAttempt:attempt status:@"Failed"];
            return;
        }
        [self presentAttempt:attempt checks:0 using:^(UIViewController *parent) {
            NISdk *sdkInstance = [NISdk sharedInstance];
            [sdkInstance executeThreeDSTwoWithCardPaymentDelegate:attempt overParent:parent for:paymentResponse];
        }];
    }

}

@end
