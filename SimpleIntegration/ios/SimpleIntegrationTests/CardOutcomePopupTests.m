#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>
#import "NiTokenizationCard.h"
@interface NiTokenizationCard (PopupTestAccess)
- (void)prepare;
@end

static NSInteger fixtureStatus;
static NSInteger requestCount;
@interface PopupTransport : NSURLProtocol @end
@implementation PopupTransport
+ (BOOL)canInitWithRequest:(NSURLRequest *)request { return [request.URL.host isEqualToString:@"popup.test"]; }
+ (NSURLRequest *)canonicalRequestForRequest:(NSURLRequest *)request { return request; }
- (void)startLoading {
    requestCount++;
    NSDictionary *body = fixtureStatus < 300 ? @{@"advisedTokens": @[@{
        @"tokenRef": @"fixture-card", @"type": @"CARD", @"status": @"VERIFIED",
        @"cardDetails": @{@"scheme": @"VISA", @"last4": @"1111", @"expiry": @"2099-12", @"pan": @"private"},
        @"cvv": @"private"
    }]} : @{@"message": @"private upstream text"};
    NSHTTPURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:self.request.URL statusCode:fixtureStatus HTTPVersion:@"HTTP/1.1" headerFields:@{@"Content-Type": @"application/json"}];
    [self.client URLProtocol:self didReceiveResponse:response cacheStoragePolicy:NSURLCacheStorageNotAllowed];
    [self.client URLProtocol:self didLoadData:[NSJSONSerialization dataWithJSONObject:body options:0 error:nil]];
    [self.client URLProtocolDidFinishLoading:self];
}
- (void)stopLoading {}
@end

@interface CardOutcomePopupTests : XCTestCase
@property(nonatomic,strong) NiTokenizationCard *card;
@property(nonatomic,strong) NSMutableArray *results;
@end
@implementation CardOutcomePopupTests
- (void)setUp { [super setUp]; self.results = [NSMutableArray new]; requestCount = 0; }
- (void)onMain:(void (^)(void))block { if (NSThread.isMainThread) block(); else dispatch_sync(dispatch_get_main_queue(), block); }
- (void)waitFor:(BOOL (^)(void))condition {
    NSPredicate *predicate = [NSPredicate predicateWithBlock:^BOOL(id value, NSDictionary *bindings) {
        __block BOOL matches;
        [self onMain:^{ matches = condition(); }];
        return matches;
    }];
    XCTestExpectation *expectation = [self expectationForPredicate:predicate evaluatedWithObject:nil handler:nil];
    [self waitForExpectations:@[expectation] timeout:8];
}
- (void)tearDown {
    [self onMain:^{ [self.card cancel]; }];
    self.card = nil;
    [super tearDown];
}
- (void)startCard:(NSInteger)status {
    fixtureStatus = status;
    [self onMain:^{
        NSDictionary *labels = @{
            @"cardAlreadySavedTitle": @"Card already saved",
            @"cardAlreadySavedMessage": @"This card is already saved. Continue with this card.",
            @"cardAttemptsExhaustedTitle": @"Card attempt limit reached",
            @"cardAttemptsExhaustedMessage": @"You cannot add another card in this session. Choose a saved payment method or restart checkout.",
            @"acknowledge": @"OK"
        };
        __weak CardOutcomePopupTests *weakSelf = self;
        self.card = [[NiTokenizationCard alloc] initWithConfig:@{@"requestId": @"popup-check", @"labels": labels, @"maskPaymentInfo": @YES}
            ready:^(NSString *requestId) {
                XCTAssertEqualObjects(requestId, @"popup-check");
                [weakSelf.card submit:@{
                    @"url": @"https://popup.test/api/outlets/outlet/payment-tokenization-sessions/session-1/cards",
                    @"sessionRef": @"session-1", @"accessToken": @"fixture-access", @"consentData": @{@"status": @"NOT_COLLECTED"}
                }];
            } result:^(NSString *kind, NSDictionary *response) {
                [weakSelf.results addObject:@{@"kind": kind, @"response": response}];
            }];
        NSURLSessionConfiguration *transport = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        transport.protocolClasses = @[PopupTransport.class];
        [self.card setValue:transport forKey:@"sessionConfiguration"];
        UIViewController *parent = [UIApplication.sharedApplication.delegate window].rootViewController;
        [self.card presentFrom:parent];
    }];
    [self waitFor:^BOOL { return ((UIViewController *)[self.card valueForKey:@"presentationController"]).view.window != nil; }];
    [self onMain:^{
        UITextField *pan = [self.card valueForKey:@"pan"];
        [pan.delegate textField:pan shouldChangeCharactersInRange:NSMakeRange(0, 0) replacementString:@"4111111111111111"];
        ((UITextField *)[self.card valueForKey:@"expiry"]).text = @"12/99";
        ((UITextField *)[self.card valueForKey:@"cvv"]).text = @"123";
        ((UITextField *)[self.card valueForKey:@"holder"]).text = @"QA Test";
        [self.card prepare];
    }];
}
- (UIAlertController *)alert {
    UIViewController *form = [self.card valueForKey:@"presentationController"];
    return [form.presentedViewController isKindOfClass:UIAlertController.class] ? (UIAlertController *)form.presentedViewController : nil;
}
- (void)assertCleared {
    XCTAssertNil([self.card valueForKey:@"panDigits"]);
    for (NSString *key in @[@"pan", @"cvv", @"expiry", @"holder"]) XCTAssertEqual(((UITextField *)[self.card valueForKey:key]).text.length, 0);
}
- (void)acknowledge:(UIAlertController *)alert {
    UIAlertAction *action = alert.actions.firstObject;
    void (^handler)(UIAlertAction *) = [action valueForKey:@"handler"];
    XCTAssertNotNil(handler);
    if (handler) handler(action);
}
- (void)savePopup:(NSString *)name {
    UIWindow *window = [UIApplication.sharedApplication.delegate window];
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:window.bounds.size];
    UIImage *image = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
        [window drawViewHierarchyInRect:window.bounds afterScreenUpdates:YES];
    }];
    NSString *directory = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/popup-evidence"];
    [NSFileManager.defaultManager createDirectoryAtPath:directory withIntermediateDirectories:YES attributes:nil error:nil];
    [UIImagePNGRepresentation(image) writeToFile:[directory stringByAppendingPathComponent:name] atomically:YES];
}
- (void)testExistingCard200WaitsForAcknowledgementAndClearsSensitiveFields {
    [self startCard:200];
    [self waitFor:^BOOL { return [self alert] != nil; }];
    [self onMain:^{
        UIAlertController *alert = [self alert];
        XCTAssertNotNil(alert);
        XCTAssertEqualObjects(alert.title, @"Card already saved");
        XCTAssertEqualObjects(alert.actions.firstObject.title, @"OK");
        XCTAssertEqual(self.results.count, 0);
        [self assertCleared];
        [self savePopup:@"ios-card-already-saved.png"];
        [self acknowledge:alert];
    }];
    [self waitFor:^BOOL { return self.results.count == 1; }];
    NSDictionary *result = self.results.firstObject;
    XCTAssertEqualObjects(result[@"kind"], @"Response");
    XCTAssertEqualObjects(result[@"response"][@"alreadyTokenized"], @YES);
    XCTAssertNil(result[@"response"][@"tokens"][0][@"cardDetails"][@"pan"]);
    XCTAssertNil(result[@"response"][@"tokens"][0][@"cvv"]);
    XCTAssertEqual(requestCount, 1);
}
- (void)testNewCard201CompletesWithoutDuplicatePopup {
    [self startCard:201];
    [self waitFor:^BOOL { return self.results.count == 1; }];
    [self onMain:^{ XCTAssertNil([self alert]); [self assertCleared]; }];
    XCTAssertEqualObjects(self.results.firstObject[@"kind"], @"Response");
    XCTAssertNil(self.results.firstObject[@"response"][@"alreadyTokenized"]);
}
- (void)testAttemptLimit409WaitsThenReturnsOnlySafeLimitDetails {
    [self startCard:409];
    [self waitFor:^BOOL { return [self alert] != nil; }];
    [self onMain:^{
        UIAlertController *alert = [self alert];
        XCTAssertEqualObjects(alert.title, @"Card attempt limit reached");
        XCTAssertFalse([alert.message containsString:@"private"]);
        XCTAssertEqual(self.results.count, 0);
        [self assertCleared];
        [self savePopup:@"ios-card-attempt-limit.png"];
        [self acknowledge:alert];
    }];
    [self waitFor:^BOOL { return self.results.count == 1; }];
    XCTAssertEqualObjects(self.results.firstObject, (@{@"kind": @"Failed", @"response": @{@"httpStatus": @409, @"code": @"CARD_ATTEMPTS_EXHAUSTED"}}));
    XCTAssertEqual(requestCount, 1);
}
- (void)testRecoverable422DoesNotShowLimitPopup {
    [self startCard:422];
    [self waitFor:^BOOL { return self.results.count == 1; }];
    [self onMain:^{ XCTAssertNil([self alert]); [self assertCleared]; }];
    XCTAssertEqualObjects(self.results.firstObject[@"response"], (@{@"httpStatus": @422}));
}
@end
