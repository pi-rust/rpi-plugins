// Link against the exact AppKit panel implementation used by the desktop under test.
#import "panel_mac.m"

typedef struct {
    bool failed;
    int requests;
    void *raw;
    bool received;
    bool verified;
    __unsafe_unretained NSDictionary *contract;
    __unsafe_unretained NSMutableDictionary *storage;
} Fixture;

// Optional second pass with instrumentation and replies captured from a disposable project.
static id replay(Fixture *fixture, NSString *action, NSDictionary *args) {
    if ([action isEqual:@"receipt"]) {
        NSString *phase = args[@"value"][@"phase"];
        if ([phase isEqual:@"mounted"]) fixture->received = true;
        else if ([phase isEqual:@"verified"] && fixture->received) fixture->verified = true;
        else {
            NSLog(@"Panel diagnostic failed: %@", args[@"value"][@"reason"]);
            fixture->failed = true;
        }
        return @{@"stored":@YES};
    }
    if ([action isEqual:@"get"]) {
        id value = fixture->storage[args[@"key"]];
        return value ? @{@"found":@YES, @"value":value} : @{@"found":@NO};
    }
    if ([action isEqual:@"set"]) {
        fixture->storage[args[@"key"]] = args[@"value"];
        return @{@"stored":@YES};
    }
    for (NSDictionary *response in fixture->contract[action]) {
        if ([response[@"arguments"] isEqual:args]) return response[@"value"];
    }
    NSLog(@"No contract for %@ %@", action, args);
    fixture->failed = true;
    return nil;
}

static void request(const void *opaque, const uint8_t *bytes, size_t count) {
    Fixture *fixture = (Fixture *)opaque;
    if (!bytes || !count) {
        fixture->failed = true;
        return;
    }
    NSData *data = [NSData dataWithBytes:bytes length:count];
    NSDictionary *body = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    if (![body[@"action"] isKindOfClass:NSString.class] || !body[@"id"]) {
        fixture->failed = true;
        return;
    }
    fixture->requests++;
    id value = fixture->contract ? replay(fixture,body[@"action"],body[@"arguments"]) : nil;
    NSDictionary *response = value ? @{@"id":body[@"id"],@"value":value}
                                   : @{@"id":body[@"id"],@"error":@"Test denial"};
    NSData *reply = [NSJSONSerialization dataWithJSONObject:response options:0 error:NULL];
    work_panel_reply(fixture->raw, reply.bytes, reply.length);
}

static bool check(NSView *parent, NSData *bridge, NSString *path, NSDictionary *contracts) {
    NSData *html = [NSData dataWithContentsOfFile:path];
    if (!html.length || html.length > 65536) return false;
    Fixture fixture = {0};
    __attribute__((objc_precise_lifetime)) NSMutableDictionary *storage = [NSMutableDictionary dictionary];
    if (contracts) {
        NSString *plugin = path.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent.lastPathComponent;
        fixture.contract = contracts[plugin];
        fixture.storage = storage;
        if (!fixture.contract) return false;
    }
    void *host = (__bridge void *)parent;
    fixture.raw = work_panel_create(host, html.bytes, html.length, bridge.bytes, bridge.length, &fixture, request);
    if (!fixture.raw) return false;
    WorkInspectorPanel *panel = (__bridge WorkInspectorPanel *)fixture.raw;
    work_panel_mount(fixture.raw, host, 0, 0, 360, 720);
    NSData *theme = [@"{\"mode\":\"dark\",\"values\":{}}" dataUsingEncoding:NSUTF8StringEncoding];
    work_panel_theme(fixture.raw, theme.bytes, theme.length);
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:12];
    while (!fixture.failed && !panel.bridgeReady && deadline.timeIntervalSinceNow > 0)
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
    if (contracts) {
        while (!fixture.failed && !fixture.verified && deadline.timeIntervalSinceNow > 0)
            [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
    } else {
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.4]];
    }
    bool ok = panel.superview == parent && panel.bridgeReady && !fixture.failed && !panel.hidden &&
        panel.page.bounds.size.width == 360 && panel.page.bounds.size.height == 720;
    if (contracts) ok &= fixture.verified;
    else if ([path containsString:@"/project-runner/"] || [path containsString:@"/file-compare/"])
        ok &= fixture.requests == 1;
    work_panel_destroy(fixture.raw);
    ok &= !panel.superview && !panel.page && !panel.callback && !panel.bridgeReady;
    printf("%s native mount %s (%d initial requests)\n", path.UTF8String, ok ? "OK" : "FAILED", fixture.requests);
    fflush(stdout);
    return ok;
}

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc < 3) return 2;
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
        [NSApp finishLaunching];
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 360, 720)
            styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
        NSData *bridge = [NSData dataWithContentsOfFile:@(argv[1])];
        if (!bridge.length) return 2;
        NSDictionary *contracts = nil;
        if ([@(argv[2]) isEqual:@"--contract"]) {
            if (argc < 5) return 2;
            NSData *json = [NSData dataWithContentsOfFile:@(argv[3])];
            if (!json || !(contracts = [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL])) return 2;
        }
        bool ok = true;
        for (int i=contracts?4:2; i<argc; i++) @autoreleasepool {
            ok &= check(window.contentView, bridge, @(argv[i]), contracts);
        }
        return ok ? 0 : 1;
    }
}
