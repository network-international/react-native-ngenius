#import <UIKit/UIKit.h>
#import <XCTest/XCTest.h>
#import <objc/runtime.h>

#import <React/RCTInvalidating.h>
#import <react-native-ni-sdk/NiSdk.h>

// Methods the bridge exports to JS; RCT_EXPORT_METHOD does not declare them in the header.
@interface NiSdk (Exported) <RCTInvalidating>
- (void)initiateCardPaymentUI:(NSDictionary *)order cardPayResponse:(RCTResponseSenderBlock)callback;
- (void)initiateApplePay:(NSDictionary *)order applePayConfig:(NSDictionary *)config applePayResponse:(RCTResponseSenderBlock)callback;
- (void)executeThreeDSTwo:(NSDictionary *)paymentResponse threeDSTwoResponse:(RCTResponseSenderBlock)callback;
@end

// A payment page NISdk would have opened. Like NISdk, it holds the delegate weakly and reports
// after it is dismissed.
@interface FakePaymentPage : UIViewController
@property (nonatomic, weak) id<CardPaymentDelegate> cardDelegate;
@end
@implementation FakePaymentPage
@end

static NSMutableArray<FakePaymentPage *> *openedPages;

static void OpenPage(id<CardPaymentDelegate> delegate, UIViewController *parent) {
    FakePaymentPage *page = [FakePaymentPage new];
    page.cardDelegate = delegate;
    [openedPages addObject:page];
    dispatch_async(dispatch_get_main_queue(), ^{
        [parent presentViewController:page animated:NO completion:nil];
    });
}

// Stands in for the gateway: answers every request with a rejection, once the page has opened.
@interface RejectingGateway : NSURLProtocol
@end
@implementation RejectingGateway
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return YES; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)startLoading {
    [NSThread sleepForTimeInterval:1];
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:self.request.URL statusCode:401
                                                            HTTPVersion:@"HTTP/1.1" headerFields:@{}];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading {}
@end

// Runs the bridge with NISdk's launch methods replaced, so the tests decide when and how each
// payment completes. No gateway is contacted.
@interface NiSdkTests : XCTestCase
@property (nonatomic, strong) NiSdk *bridge;
@property (nonatomic, strong) UIViewController *root;
@property (nonatomic, strong) UIViewController *appRoot;
@property (nonatomic, strong) NSMutableArray<dispatch_block_t> *restores;
@end

@implementation NiSdkTests

- (void)replace:(SEL)selector with:(id)block {
    [self replaceMethod:class_getInstanceMethod([NISdk class], selector) with:block];
}

- (void)replaceMethod:(Method)method with:(id)block {
    XCTAssertTrue(method != NULL);
    IMP original = method_setImplementation(method, imp_implementationWithBlock(block));
    [self.restores addObject:^{ method_setImplementation(method, original); }];
}

- (void)setUp {
    self.continueAfterFailure = NO;
    openedPages = [NSMutableArray new];
    self.restores = [NSMutableArray new];
    self.appRoot = self.window.rootViewController;
    self.root = [UIViewController new];
    self.window.rootViewController = self.root;
    // UIKit refuses to present over a view that has not reached the window yet.
    [self settleMainQueue];
    self.bridge = [NiSdk new];

    [self replace:@selector(showCardPaymentViewWithCardPaymentDelegate:overParent:for:)
             with:^(id sdk, id delegate, UIViewController *parent, id order) { OpenPage(delegate, parent); }];
    [self replace:@selector(executeThreeDSTwoWithCardPaymentDelegate:overParent:for:)
             with:^(id sdk, id delegate, UIViewController *parent, id response) { OpenPage(delegate, parent); }];
    [self replace:@selector(initiateApplePayWithApplePayDelegate:cardPaymentDelegate:overParent:for:with:)
             with:^(id sdk, id applePay, id delegate, UIViewController *parent, id order, id request) { OpenPage(delegate, parent); }];
}

- (void)tearDown {
    [self restoreNISdk];
    [self.root dismissViewControllerAnimated:NO completion:nil];
    self.window.rootViewController = self.appRoot;
}

- (void)restoreNISdk {
    for (dispatch_block_t restore in self.restores) {
        restore();
    }
    [self.restores removeAllObjects];
}

- (UIWindow *)window {
    return UIApplication.sharedApplication.delegate.window;
}

- (void)waitUntil:(BOOL (^)(void))condition {
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:20];
    while (!condition() && deadline.timeIntervalSinceNow > 0) {
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
    }
    XCTAssertTrue(condition());
}

- (void)settleMainQueue {
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.2]];
}

- (NSDictionary *)order {
    return @{@"type": @"SINGLE", @"action": @"SALE", @"reference": @"order", @"outletId": @"outlet", @"amount": @{@"currencyCode": @"AED", @"value": @100},
             @"_links": @{@"payment": @{@"href": @"https://127.0.0.1:1/?code=auth-code"},
                          @"payment-authorization": @{@"href": @"https://127.0.0.1:1/authorize"}}};
}

- (NSDictionary *)paymentResponse {
    return @{@"_id": @"payment", @"reference": @"payment", @"state": @"AWAIT_3DS",
             @"amount": @{@"currencyCode": @"AED", @"value": @100}, @"outletId": @"outlet", @"orderReference": @"order"};
}

// Each result list records every call, so a callback invoked twice is visible.
- (NSMutableArray *)payByCard {
    NSMutableArray *results = [NSMutableArray new];
    [self.bridge initiateCardPaymentUI:self.order cardPayResponse:^(NSArray *result) { [results addObject:result]; }];
    return results;
}

- (NSMutableArray *)payByApplePay {
    NSMutableArray *results = [NSMutableArray new];
    NSDictionary *config = @{@"merchantIdentifier": @"merchant.test", @"countryCode": @"AE", @"currencyCode": @"AED",
                             @"merchantName": @"Merchant", @"totalAmount": @1};
    [self.bridge initiateApplePay:self.order applePayConfig:config applePayResponse:^(NSArray *result) { [results addObject:result]; }];
    return results;
}

- (NSMutableArray *)payByThreeDS {
    NSMutableArray *results = [NSMutableArray new];
    [self.bridge executeThreeDSTwo:self.paymentResponse threeDSTwoResponse:^(NSArray *result) { [results addObject:result]; }];
    return results;
}

- (FakePaymentPage *)waitForPage:(NSUInteger)count {
    [self waitUntil:^BOOL{
        return openedPages.count == count && openedPages.lastObject.presentingViewController != nil;
    }];
    [self settleMainQueue];
    return openedPages.lastObject;
}

- (void)complete:(FakePaymentPage *)page with:(PaymentStatus)status {
    [page dismissViewControllerAnimated:NO completion:^{ [page.cardDelegate paymentDidCompleteWith:status]; }];
    [self waitUntil:^BOOL{ return page.presentingViewController == nil; }];
    [self settleMainQueue];
}

- (void)testOverlappingRequestsAreBusyForEveryMethodAndLeaveTheActivePaymentAlone {
    NSArray *busy = @[@[@"Busy", @"Another payment is already in progress"]];
    NSArray<NSMutableArray *(^)(void)> *methods = @[
        ^{ return [self payByCard]; }, ^{ return [self payByApplePay]; }, ^{ return [self payByThreeDS]; },
    ];
    for (NSUInteger i = 0; i < methods.count; i++) {
        NSMutableArray *active = methods[i]();
        for (NSMutableArray *(^other)(void) in methods) {
            XCTAssertEqualObjects(other(), busy);
        }
        FakePaymentPage *page = [self waitForPage:i + 1];
        for (NSMutableArray *(^other)(void) in methods) {
            XCTAssertEqualObjects(other(), busy);
        }
        XCTAssertEqualObjects(active, @[]);
        [self complete:page with:PaymentStatusPaymentSuccess];
        XCTAssertEqualObjects(active, @[@[@"Success"]]);
    }
    XCTAssertEqual(openedPages.count, methods.count);
}

- (void)testLateAndDuplicateResultsNeverSettleALaterAttempt {
    NSMutableArray *first = [self payByCard];
    FakePaymentPage *firstPage = [self waitForPage:1];
    // Kept alive on purpose, so its late result does reach the bridge.
    id<CardPaymentDelegate> firstAttempt = firstPage.cardDelegate;
    [self complete:firstPage with:PaymentStatusPaymentCancelled];
    XCTAssertEqualObjects(first, @[@[@"Aborted"]]);

    NSMutableArray *second = [self payByThreeDS];
    FakePaymentPage *secondPage = [self waitForPage:2];
    [firstAttempt paymentDidCompleteWith:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(second, @[]);

    id<CardPaymentDelegate> secondAttempt = secondPage.cardDelegate;
    [self complete:secondPage with:PaymentStatusPaymentFailed];
    [secondAttempt paymentDidCompleteWith:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(second, @[@[@"Failed"]]);
    XCTAssertEqualObjects(first, @[@[@"Aborted"]]);
}

- (void)testAFinishedAttemptIsReleased {
    [self payByCard];
    FakePaymentPage *page = [self waitForPage:1];
    @autoreleasepool {
        [self complete:page with:PaymentStatusPaymentSuccess];
    }
    XCTAssertNil(page.cardDelegate);
}

- (void)testEveryNativeStatusIsReported {
    NSArray<NSArray *> *statuses = @[
        @[@(PaymentStatusInValidRequest), @"InvalidRequest"],
        @[@(PaymentStatusPaymentPostAuthReview), @"PostAuthReview"],
        @[@(PaymentStatusPartialAuthDeclined), @"PartialAuthDeclined"],
        @[@(PaymentStatusPartialAuthDeclineFailed), @"PartialAuthDeclineFailed"],
        @[@(PaymentStatusPartiallyAuthorised), @"PartiallyAuthorised"],
    ];
    for (NSUInteger i = 0; i < statuses.count; i++) {
        NSMutableArray *results = [self payByCard];
        [self complete:[self waitForPage:i + 1] with:[statuses[i][0] integerValue]];
        XCTAssertEqualObjects(results, @[@[statuses[i][1]]]);
    }
}

- (void)testLaunchFailuresFailAndReleaseTheSlot {
    NSMutableArray *badOrder = [NSMutableArray new];
    [self.bridge initiateCardPaymentUI:@{@"amount": @"invalid"} cardPayResponse:^(NSArray *result) { [badOrder addObject:result]; }];
    XCTAssertEqualObjects(badOrder, @[@[@"PaymentFailed"]]);

    NSMutableArray *badResponse = [NSMutableArray new];
    [self.bridge executeThreeDSTwo:@{@"state": @1} threeDSTwoResponse:^(NSArray *result) { [badResponse addObject:result]; }];
    XCTAssertEqualObjects(badResponse, @[@[@"Failed"]]);

    self.window.rootViewController = nil;
    XCTAssertEqualObjects([self payByCard], @[@[@"Failed"]]);
    self.window.rootViewController = self.root;

    NSMutableArray *next = [self payByCard];
    [self complete:[self waitForPage:1] with:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(next, @[@[@"Success"]]);
}

- (void)testAPaymentWaitsForAClosingScreenAndFailsBehindAnOpenOne {
    UIViewController *screen = [UIViewController new];
    [self.root presentViewController:screen animated:NO completion:nil];
    NSMutableArray *behindOpenScreen = [self payByCard];
    [self waitUntil:^BOOL{ return behindOpenScreen.count > 0; }];
    XCTAssertEqualObjects(behindOpenScreen, @[@[@"Failed"]]);
    XCTAssertEqual(openedPages.count, 0);

    [screen dismissViewControllerAnimated:YES completion:nil];
    NSMutableArray *afterClosing = [self payByCard];
    [self complete:[self waitForPage:1] with:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(afterClosing, @[@[@"Success"]]);
}

- (void)testAPageDismissedByTheAppDoesNotBlockTheNextPayment {
    NSMutableArray *dismissed = [self payByCard];
    FakePaymentPage *page = [self waitForPage:1];
    [self.root dismissViewControllerAnimated:NO completion:nil];
    [self waitUntil:^BOOL{ return page.presentingViewController == nil; }];

    NSMutableArray *next = [self payByCard];
    XCTAssertEqualObjects(dismissed, @[@[@"Failed"]]);
    [self complete:[self waitForPage:2] with:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(next, @[@[@"Success"]]);
    XCTAssertEqualObjects(dismissed, @[@[@"Failed"]]);
}

- (void)testTeardownDropsThePaymentWithoutCallingItsBridge {
    NSMutableArray *results = [self payByCard];
    FakePaymentPage *page = [self waitForPage:1];
    id<CardPaymentDelegate> attempt = page.cardDelegate;
    [self.bridge invalidate];
    [attempt paymentDidCompleteWith:PaymentStatusPaymentSuccess];
    XCTAssertEqualObjects(results, @[]);
}

// Unmodified NISdk: it rejects a 3DS response without an authentication code before its page opens.
- (void)testAPaymentRejectedBeforeItsPageOpensLeavesNoPageBehind {
    [self restoreNISdk];
    for (int i = 0; i < 2; i++) {
        NSMutableArray *results = [self payByThreeDS];
        [self settleMainQueue];
        [self waitUntil:^BOOL{ return self.root.presentedViewController == nil; }];
        XCTAssertEqualObjects(results, @[@[@"Failed"]]);
    }
}

// The unmodified NISdk card page, with a gateway that rejects the authorization.
- (void)testTheRealCardPageReportsItsFailureAndReleasesTheSlot {
    [self restoreNISdk];
    NSURLSessionConfiguration *configuration = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    configuration.protocolClasses = @[RejectingGateway.class];
    [self replaceMethod:class_getClassMethod(NSURLSessionConfiguration.class, @selector(defaultSessionConfiguration))
                   with:^(id cls) { return configuration; }];
    for (int i = 0; i < 2; i++) {
        NSMutableArray *results = [self payByCard];
        XCTAssertEqualObjects([self payByCard], (@[@[@"Busy", @"Another payment is already in progress"]]));
        [self waitUntil:^BOOL{ return results.count > 0; }];
        [self settleMainQueue];
        XCTAssertEqualObjects(results, @[@[@"Failed"]]);
    }
}

@end
