// Compile with the real desktop implementation, using only a disposable server.
#import "workspace_mac.m"

static void pump(void) {
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.05]];
}
static BOOL waitFor(WorkWorkspaceView *view, NSString *expression) {
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:20];
    while (deadline.timeIntervalSinceNow > 0 && !view.failed) {
        __block BOOL done = NO, passed = NO;
        [view evaluateJavaScript:expression completionHandler:^(id value, NSError *error){
            passed = !error && [value isEqual:@YES];done = YES;
        }];
        while (!done && deadline.timeIntervalSinceNow > 0) pump();
        if (passed) return YES;
        pump();
    }
    return NO;
}
// Local QA only. Capture the actual WKWebView, never another application or desktop window.
static BOOL capture(WorkWorkspaceView *view, NSString *name) {
    NSString *folder = NSProcessInfo.processInfo.environment[@"WORKSPACE_QA_OUTPUT"];
    if (!folder.length) return YES;
    __block BOOL done = NO, ok = NO;
    [view takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *image, NSError *error) {
        if (image && !error) {
            NSBitmapImageRep *bitmap = [NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
            NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            ok = [png writeToFile:[folder stringByAppendingPathComponent:name] options:NSDataWritingWithoutOverwriting error:NULL];
        }
        done = YES;
    }];
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:6];
    while (!done && deadline.timeIntervalSinceNow>0) pump();
    return ok;
}
static BOOL received;
static NSString *response;
static void reply(void *unused, const char *bytes, size_t len) {
    (void)unused;
    response = bytes ? [[NSString alloc] initWithBytes:bytes length:len encoding:NSUTF8StringEncoding] : nil;
    received = YES;
}
static NSString *pull(void *raw, int kind) {
    received = NO;
    response = nil;
    work_workspace_read(raw, kind, kind == 5 ? "prices.ts" : NULL, NULL, reply);
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:5];
    while (!received && deadline.timeIntervalSinceNow>0) pump();
    if (!received) exit(21);
    return response;
}
// Two actual AppKit windows. Edits and blur are synthetic. Never activate
// the application or grant a foreground-only permission from this fixture.
static int runPair(BOOL linked) {
    NSWindow *windows[2];
    WorkWorkspaceView *views[2];
    void *handles[2]={NULL,NULL};
    @try {
        for (int i=0;i<2;i++) {
            char secret[129];unsigned short port;
            if (scanf("%hu %128s", &port, secret)!=2) return 101;
            windows[i]=[[NSWindow alloc] initWithContentRect:NSMakeRect(i*100,i*60,900,760)
                styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
            void *host=(__bridge void *)windows[i].contentView;
            handles[i]=work_workspace_create(host,port,"openidea_token",secret);
            if (!handles[i]) return 102;
            views[i]=(__bridge WorkWorkspaceView *)handles[i];
            work_workspace_mount(handles[i],host,0,0,900,760);
            [windows[i] orderFront:nil];
            if (!waitFor(views[i],@"(() => { const trust=[...document.querySelectorAll('button')].find(b=>/^(Trust Project|Trust|信任项目|信任)$/i.test(b.textContent.trim()));trust?.click();return window.workrpiWorkspace?.()==='ready' })()")) return 103;
            if (!waitFor(views[i],@"!document.cookie.includes('openidea_token') && !location.search && !window.webkit?.messageHandlers?.workInspectorPanel")) return 104;
            work_workspace_context(handles[i],"{\"locale\":\"en-US\",\"theme\":\"light\"}");
            work_workspace_event(handles[i],"{\"path\":\"shared.txt\",\"kind\":\"file\",\"line\":1}");
            if (!waitFor(views[i],@"document.documentElement.lang.startsWith('en') && document.querySelector('.cm-content[contenteditable=true]')?.textContent.includes('original text')")) return 105;
        }
        if (views[0].window==views[1].window || views[0].configuration.websiteDataStore==views[1].configuration.websiteDataStore) return 106;
        for (int i=0;i<2;i++) {
            if (views[i].window!=windows[i] || !windows[i].visible) return 107;
            printf("AppKit window %d active=%d key=%d occluded=%d\n",i,NSApp.active,windows[i].keyWindow,
                   !(windows[i].occlusionState & NSWindowOcclusionStateVisible));
            NSString *edit=[NSString stringWithFormat:@"(() => {const el=document.querySelector('.cm-content[contenteditable=true]'); if (!el || window.pairEdited) return false; window.pairEdited=true; el.focus(); const r=document.createRange();r.selectNodeContents(el.querySelector('.cm-line'));const s=getSelection();s.removeAllRanges();s.addRange(r);return document.execCommand('insertText',false,'%@')})()",i?@"linked edit":@"primary edit"];
            if (!waitFor(views[i],edit)) return 108;
            if (!waitFor(views[i],@"window.workrpiWorkspace()==='dirty'")) return 109;
        }
        for (int i=0;i<2;i++) {
            for (int j=0;j<40 && work_workspace_state(handles[i])!=3;j++) pump();
            if (work_workspace_state(handles[i])!=3) return 110;
        }
        NSString *blur=@"(() => { window.dispatchEvent(new Event('blur')); return true; })()";
        if (!waitFor(views[0],blur) || !waitFor(views[0],@"window.workrpiWorkspace()==='ready'")) return 111;
        if (!waitFor(views[1],blur)) return 112;
        if (linked) {
            if (!waitFor(views[1],@"window.workrpiWorkspace()==='ready'")) return 113;
        } else {
            if (!waitFor(views[1],@"document.body.innerText.includes('shared.txt changed on disk') && window.workrpiWorkspace()==='dirty' && document.querySelector('.cm-content[contenteditable=true]')?.textContent.includes('linked edit')")) return 114;
        }
        for (int i=0;i<2;i++) {
            NSString *snapshot=pull(handles[i],0);
            if (![snapshot containsString:@"shared.txt"] || [snapshot containsString:@"primary edit"] || [snapshot containsString:@"linked edit"]) return 115;
        }
    } @finally {
        for (int i=0;i<2;i++) {
            if (handles[i]) work_workspace_destroy(handles[i]);
            [windows[i] orderOut:nil];
        }
    }
    for (int i=0;i<2;i++) if (views[i].superview || !views[i].retired) return 116;
    puts(linked ? "Native windows saved separate worktrees" : "Native windows preserved conflict and unsaved edits");
    return 0;
}
int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSArray<NSString *> *arguments=NSProcessInfo.processInfo.arguments;
        if (arguments.count==3 && [arguments[1] isEqualToString:@"pair"])
            return runPair([arguments[2] isEqualToString:@"linked"]);
        char secret[129];unsigned short port;
        if (scanf("%hu %128s", &port, secret) != 2) return 2;
        NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,900,760) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        void *host = (__bridge void *)window.contentView;
        void *raw = work_workspace_create(host,port,"openidea_token",secret);
        if (!raw) return 3;
        WorkWorkspaceView *view = (__bridge WorkWorkspaceView*)raw;
        work_workspace_mount(raw,host,0,0,900,760);
        [window orderFront:nil];
        BOOL ready = waitFor(view,@"(() => { const trust=[...document.querySelectorAll('button')].find(b=>/^(Trust Project|Trust|信任项目|信任)$/i.test(b.textContent.trim()));trust?.click();return window.workrpiWorkspace?.()==='ready' })()");
        if (!ready) {fprintf(stderr,"IDE not ready, started %d loaded %d failed %d\n",view.started,view.loaded,view.failed);return 4;}
        if (!waitFor(view,@"!window.webkit?.messageHandlers?.workInspectorPanel && !document.cookie.includes('openidea_token') && !location.search")) return 9;
        for (int i=0; i<40 && work_workspace_state(raw)!=2; ++i) pump();
        if (work_workspace_state(raw)!=2) return 10;
        if (view.dropMonitor || pull(raw,6)) return 80;
        work_workspace_watch_drop(raw);
        id monitor=view.dropMonitor;
        work_workspace_watch_drop(raw);
        if (!monitor || monitor!=view.dropMonitor || pull(raw,6)) return 81;
        // Exercise geometry and expiry separately from the physical foreground gesture.
        NSRect input=NSMakeRect(20,40,80,20);
        view.inputArea=input;
        view.dropPoint=NSMakePoint(45,55);
        view.dropTime=1;
        if (!consumeWorkspaceDrop(view,input,3.5) || consumeWorkspaceDrop(view,input,3.5)) return 82;
        view.dropTime=1;
        if (consumeWorkspaceDrop(view,input,3.6)) return 83;
        view.dropTime=1;
        if (consumeWorkspaceDrop(view,NSOffsetRect(input,1,0),2)) return 84;
        view.dropPoint=NSMakePoint(160,70);
        view.inputArea=input;
        view.dropTime=1;
        if (consumeWorkspaceDrop(view,input,2)) return 85;
        view.trackingDrop=YES;
        view.dropTime=1;
        work_workspace_context(raw,"{\"locale\":\"zh-CN\",\"theme\":\"dark\",\"resume\":null}");
        if (!waitFor(view,@"document.documentElement.lang==='zh-CN' && document.documentElement.dataset.theme==='dark'")) return 22;
        if (view.trackingDrop || view.dropTime || pull(raw,6)) return 86;
        puts("Native draft drop bounds, single consumption, context reset and expiry verified");
        work_workspace_event(raw,"{\"path\":\"prices.ts\",\"kind\":\"file\",\"line\":2}");
        if (!waitFor(view,@"document.querySelector('.cm-content')?.textContent.includes('price * 2')")) return 5;
        if (!waitFor(view,@"document.querySelector('.cm-activeLine')?.textContent.includes('total')")) return 11;
        NSString *snapshot = pull(raw,0);
        if (![snapshot containsString:@"prices.ts"] || [snapshot containsString:@"subtotal"]) return 23;
        if (@available(macOS 14.0,*)) {
            if (!work_workspace_sleep_supported() || view.configuration.preferences.inactiveSchedulingPolicy!=WKInactiveSchedulingPolicySuspend) return 65;
            if (!waitFor(view,@"(() => {window.idleVisit='same';window.workrpiIdleReady().then(ok=>window.idleProbe=ok);return true;})()")) return 66;
            if (!waitFor(view,@"window.idleProbe===true")) return 67;
            work_workspace_mount(raw,NULL,0,0,0,0);
            work_workspace_check_idle(raw);
            if (view.checkingIdle || view.sleeping) return 68;
            // Trigger the deadline, then remount before the reply can commit.
            view.hiddenSince-=workspaceIdleDelay;
            work_workspace_check_idle(raw);
            if (!view.checkingIdle) return 69;
            work_workspace_mount(raw,host,0,0,900,760);
            for (int i=0;i<100 && view.checkingIdle;i++) pump();
            if (view.checkingIdle || view.sleeping || !view.superview) return 70;
            work_workspace_mount(raw,NULL,0,0,0,0);
            BOOL realDelay=NSProcessInfo.processInfo.arguments.count==3;
            if (realDelay) {
                NSTimeInterval started=NSProcessInfo.processInfo.systemUptime;
                while (NSProcessInfo.processInfo.systemUptime-started < workspaceIdleDelay) {
                    if (work_workspace_state(raw)<0 || view.sleeping) return 75;
                    work_workspace_check_idle(raw);
                    for (int i=0;i<20;i++) pump();
                }
            } else view.hiddenSince-=workspaceIdleDelay;
            work_workspace_check_idle(raw);
            for (int i=0;i<120 && view.checkingIdle;i++) pump();
            if (!work_workspace_sleeping(raw) || view.superview || work_workspace_state(raw)!=1 || pull(raw,0) || pull(raw,5)) return 71;
            if (realDelay) {
                NSDate *end=[NSDate dateWithTimeIntervalSinceNow:48];
                while (end.timeIntervalSinceNow>0) {
                    if (!view.sleeping || work_workspace_state(raw)!=1 || pull(raw,0)) return 76;
                    for (int i=0;i<20;i++) pump();
                }
                puts("Real 45 second hidden threshold and 48 second sleep passed");
            } else for (int i=0;i<30;i++) pump();
            work_workspace_mount(raw,host,0,0,900,760);
            if (work_workspace_sleeping(raw) || !view.superview) return 72;
            if (!waitFor(view,@"window.idleVisit==='same' && window.workrpiWorkspace()==='ready' && JSON.parse(window.workrpiSnapshot()).active==='prices.ts'")) return 73;
            for (int i=0;i<50 && work_workspace_state(raw)!=2;i++) pump();
            if (work_workspace_state(raw)!=2) return 74;
            puts("Verified WebKit suspension policy, hidden delay, stale response refusal and same page wake");
        }
        if (!capture(view,@"editor.png")) return 14;
        if (work_workspace_toggle_window(raw,NULL,"Fixture")) return 40;
        if (!work_workspace_toggle_window(raw,host,"Fixture") || !work_workspace_detached(raw)) return 41;
        NSWindow *other = view.detached;
        if (other == window || other != view.window || ![other.title isEqual:@"Fixture"]) return 42;
        if (work_workspace_toggle_window(raw,(__bridge void *)other.contentView,"Other")) return 43;
        work_workspace_mount(raw,host,0,0,720,620);
        if (view.window != other) return 44;
        [other setContentSize:NSMakeSize(600,500)];
        if (!NSEqualSizes(view.frame.size,other.contentView.bounds.size)) return 45;
        [other performClose:nil];
        if (work_workspace_detached(raw) || view.window != window || view.frame.size.width!=720) return 46;
        if (!waitFor(view,@"document.querySelector('.cm-content')?.textContent.includes('price * 2')")) return 56;
        work_workspace_mount(raw,host,0,0,900,760);
        if (!work_workspace_toggle_window(raw,host,"Fixture")) return 47;
        [view.detached setFrameOrigin:NSMakePoint(20000,20000)];
        [view screenListChanged:nil];
        if (!NSIntersectsRect(view.detached.frame,window.screen.visibleFrame)) return 48;
        work_workspace_mount(raw,NULL,0,0,0,0);
        if (!view.hidden || view.detached || work_workspace_toggle_window(raw,host,"Fixture")) return 49;
        work_workspace_mount(raw,host,0,0,900,760);
        puts("Verified detach, resize, dock, wrong owner, simulated display removal and hide");
        if (!waitFor(view,@"(() => { const el=document.querySelector('.cm-content'); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',metaKey:true,bubbles:true,cancelable:true}));return window.workrpiExcerpt('selection')?.includes('price * 2') })()")) return 24;
        if (![pull(raw,1) containsString:@"price * 2"] || pull(raw,9)) return 25;
        NSString *buffer = pull(raw,5);
        if (buffer) {
            if (![buffer containsString:@"prices.ts"] || ![buffer containsString:@"\"clean\":true"] || [buffer containsString:@"subtotal"]) return 38;
        } else if (!waitFor(view,@"document.hidden")) return 39;
        NSString *position = pull(raw,4);
        if (position) {
            if (![position containsString:@"prices.ts"] || [position containsString:@"subtotal"]) return 36;
        } else if (!waitFor(view,@"document.hidden")) return 37;
        work_workspace_context(raw,"{\"locale\":\"en-US\",\"theme\":\"light\"}");
        if (!waitFor(view,@"document.documentElement.lang.startsWith('en') && document.documentElement.dataset.theme==='light'")) return 26;
        work_workspace_mount(raw,NULL,0,0,0,0);
        if (!view.hidden || pull(raw,1) || pull(raw,3) || pull(raw,4) || pull(raw,5)) return 6;
        work_workspace_mount(raw,host,0,0,900,760);
        work_workspace_event(raw,"{\"kind\":\"review\",\"verifiedSnapshots\":true,\"path\":\"prices.ts\",\"line\":1,\"ticket\":\"d73b74d8-a74a-430d-b88b-60a629c3ce87\",\"before\":\"reviewed previous value\",\"after\":\"reviewed current value\"}");
        if (!waitFor(view,@"[...document.querySelectorAll('.cm-content')].some(e=>e.offsetWidth && e.textContent.includes('reviewed previous value')) && [...document.querySelectorAll('.cm-content')].some(e=>e.offsetWidth && e.textContent.includes('reviewed current value'))")) return 31;
        if (waitFor(view,@"document.hidden || !!window.workrpiReview()")) {
            NSString *current = pull(raw,3);
            if (current && ![current isEqual:@"d73b74d8-a74a-430d-b88b-60a629c3ce87"]) return 32;
            if (!current && !waitFor(view,@"document.hidden")) return 33;
            puts(current ? "Native review identity verified" : "Occluded native review refused its ticket");
        } else return 34;
        work_workspace_event(raw,"{\"kind\":\"reviewClose\",\"ticket\":\"d73b74d8-a74a-430d-b88b-60a629c3ce87\"}");
        if (!waitFor(view,@"![...document.querySelectorAll('.cm-content')].some(e=>e.offsetWidth && e.textContent.includes('reviewed previous value'))") || pull(raw,3)) return 35;
        work_workspace_mount(raw,host,0,0,900,760);
        work_workspace_event(raw,"{\"path\":\"prices.ts\",\"kind\":\"diff\"}");
        if (!waitFor(view,@"document.body.innerText.includes('HEAD') && [...document.querySelectorAll('.cm-content')].some(e=>e.offsetWidth && e.textContent.includes('return subtotal;')) && [...document.querySelectorAll('.cm-content')].some(e=>e.offsetWidth && e.textContent.includes('return subtotal - discount;'))")) return 7;
        NSDate *paint = [NSDate dateWithTimeIntervalSinceNow:0.45];
        while (paint.timeIntervalSinceNow>0) pump();
        __block BOOL checked = NO, hidden = NO;
        [view evaluateJavaScript:@"document.hidden" completionHandler:^(id value, NSError *error) {
            hidden = !error && [value isEqual:@YES]; checked = YES;
        }];
        while (!checked) pump();
        if (!hidden) {
            if (!waitFor(view,@"[...document.querySelectorAll('.cm-mergeViewEditors')].some(e=>e.offsetWidth && getComputedStyle(e).opacity==='1')")) return 15;
            if (!capture(view,@"changes.png")) return 16;
        } else puts("Native view occluded. Verify visible paint separately with --web.");
        if (!waitFor(view,@"(() => { const el=document.querySelector('.cm-content[contenteditable=true]'); if(!el)return false; el.focus(); return document.execCommand('insertText',false,'//') })()")) return 12;
        for (int i=0; i<40 && work_workspace_state(raw)!=3; ++i) pump();
        if (work_workspace_state(raw)!=3) return 13;
        NSString *source = NSProcessInfo.processInfo.arguments[1];
        NSData *baseline=[NSData dataWithContentsOfFile:source];
        if (!baseline.length) return 57;
        if (!waitFor(view,@"(() => {window.transfers=0; window.addEventListener('workrpi-presentation',()=>window.transfers++);return true;})()")) return 58;
        if (!work_workspace_toggle_window(raw,host,"Fixture")) return 50;
        if (!waitFor(view,@"window.workrpiWorkspace()==='dirty'")) return 51;
        if (!work_workspace_toggle_window(raw,host,"Fixture")) return 52;
        // Simulate the focus loss a live AppKit window sends while reparenting.
        if (!waitFor(view,@"(() => {document.querySelector('.cm-content[contenteditable=true]')?.blur(); window.dispatchEvent(new Event('blur')); return true;})()")) return 60;
        for (int i=0;i<18;i++) pump();
        if (!waitFor(view,@"window.transfers===2")) return 64;
        if (![baseline isEqual:[NSData dataWithContentsOfFile:source]]) return 59;
        if (!waitFor(view,@"window.workrpiWorkspace()==='dirty'")) return 53;
        puts("Dirty editor retained across two window transfers");
        if (!waitFor(view,@"(() => {window.dispatchEvent(new Event('blur'));return true;})()")) return 61;
        if (!waitFor(view,@"window.workrpiWorkspace()==='ready'")) return 62;
        if ([baseline isEqual:[NSData dataWithContentsOfFile:source]]) return 63;
        puts("Normal blur saved after transfer");
        // Exercise the same typed native excerpt request used by the draft preview.
        for (NSString *file in @[@"check.ts", @"check.py"]) {
            NSString *payload = [NSString stringWithFormat:@"{\"path\":\"%@\",\"kind\":\"file\",\"line\":1}",file];
            work_workspace_event(raw, payload.UTF8String);
            NSString *condition = [NSString stringWithFormat:@"(() => {const d=window.workrpiExcerpt('diagnostics');return d?.startsWith('%@ · ') && d.includes('L1 error:')})()",file];
            if (!waitFor(view,condition)) {
                BOOL active = [pull(raw,0) containsString:file];
                fprintf(stderr,"Diagnostic timeout for %s, active=%d state=%d sleeping=%d\n",file.UTF8String,active,work_workspace_state(raw),work_workspace_sleeping(raw));
                return 27;
            }
            NSString *report = pull(raw,2);
            if (![report hasPrefix:file] || ![report containsString:@"L1 error:"]) return 28;
            work_workspace_mount(raw,NULL,0,0,0,0);
            if (pull(raw,2)) return 29;
            work_workspace_mount(raw,host,0,0,900,760);
        }
        puts("Native TypeScript and Python diagnostic excerpts passed; hidden views denied");
        if (!work_workspace_toggle_window(raw,host,"Fixture")) return 54;
        NSWindow *last=view.detached;
        work_workspace_destroy(raw);
        if (view.detached || last.visible || last.delegate) return 55;
        if (view.superview || !view.retired || view.dropMonitor) return 8;
        puts("OpenIDEA native mount, editor, hide/restore, Git diff content, dirty state and teardown passed");
    }
}
