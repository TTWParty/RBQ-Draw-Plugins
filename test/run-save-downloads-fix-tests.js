/**
 * 安卓保存修复 (save-downloads-fix.js v1.0.2) 回归测试
 * 覆盖：
 *  1) 死 blob: 链接（生成几十张图被缓存池淘汰后）点击下载自动从 RBQ.api.getCachedImageRecord 救回无损原图 Blob
 *     - 支持 dataset.cacheId 与老版本核心无 dataset.cacheId 时回落 RBQ.api.getViewerState()
 *  2) 同步 URL.revokeObjectURL 竞态保护：接管期间延迟释放正在读取的 blob:，非下载 blob: 照常立即释放
 *  3) SAF 选择器同步抛错：requestCreateDocumentPicker 同步抛错时立即失败（不卡死 3 分钟）并还原全局接收器
 *  4) 非查看器下载失败时绝不误抓查看器 <img> 冒充下载内容
 *  5) 视频扩展名(.mp4/.webm)、无后缀文件名自动补后缀、跨源链接接管、防连点去重
 *  6) 卸载清理：RBQ.registerCleanup 完整还原 bridge.saveFileToDownloads / URL.revokeObjectURL / HTMLAnchorElement.prototype.click / window click 监听
 *  7) 版本号与 plugins.json 同步一致 (1.0.2)
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const PLUGIN_PATH = path.join(__dirname, '..', 'plugins', 'save-downloads-fix.js');
const PLUGINS_JSON_PATH = path.join(__dirname, '..', 'plugins.json');
const CODE = fs.readFileSync(PLUGIN_PATH, 'utf8');

let passed = 0;
async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS ' + name);
}

function createHarness(opts = {}) {
    const logs = { success: [], toastError: [], consoleError: [], warn: [], info: [] };
    const stagedFiles = new Map();
    const removedDirs = [];
    const bridgeCalls = [];
    const revokedUrls = [];
    const windowListeners = new Map();
    let cleanupFn = null;

    class MockElement {
        constructor(tag = 'a') {
            this.tagName = tag.toUpperCase();
            this.attrs = {};
            this.dataset = {};
            this.isConnected = false;
            this._classes = new Set();
            this.classList = {
                add: (...cls) => cls.forEach((c) => this._classes.add(c)),
                contains: (c) => this._classes.has(c),
            };
        }
        setAttribute(k, v) { this.attrs[k] = String(v); }
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
        closest(sel) { return sel === 'a' && this.tagName === 'A' ? this : null; }
    }
    class MockAnchor extends MockElement {
        constructor() { super('a'); }
    }
    let origClickCalls = 0;
    MockAnchor.prototype.click = function () { origClickCalls++; };

    const origBridgeSave = opts.bridgeSave || ((stagedPath, name, mime) => {
        bridgeCalls.push({ stagedPath, name, mime });
        return JSON.stringify({ saved_path: `/storage/emulated/0/Download/${name}` });
    });

    const bridge = {
        supportsDirectPublicDownloads: opts.supportsDirect || (() => true),
        saveFileToDownloads: origBridgeSave,
        requestCreateDocumentPicker: opts.requestCreateDocumentPicker || ((name, mime) => {
            bridgeCalls.push({ picker: true, name, mime });
        }),
        copyFileToContentUri: opts.copyFileToContentUri || ((stagedPath, uri) => uri),
    };

    const origRevoke = (u) => { revokedUrls.push(u); };
    const MockURL = class extends URL {};
    MockURL.revokeObjectURL = origRevoke;

    const liveViewerImg = opts.liveViewerImg || null;
    const sandbox = {
        console: {
            info: (...a) => logs.info.push(a.join(' ')),
            warn: (...a) => logs.warn.push(a.join(' ')),
            error: (...a) => logs.consoleError.push(a.join(' ')),
            log: () => {},
        },
        navigator: { userAgent: opts.ua || 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36' },
        Blob,
        Uint8Array,
        URL: MockURL,
        setTimeout,
        clearTimeout,
        Promise,
        WeakSet,
        Map,
        Set,
        fetch: opts.fetch || (async () => { throw new TypeError('Failed to fetch'); }),
        document: {
            querySelector: (sel) => (sel === '#st-scene-trigger-image-viewer img.st-scene-trigger-viewer-image' ? liveViewerImg : null),
        },
        toastr: {
            success: (m, t) => logs.success.push({ m, t }),
            error: (m, t) => logs.toastError.push({ m, t }),
            warning: () => {},
            info: () => {},
        },
        jQuery: () => {},
        RBQ: {
            api: {
                getViewerState: opts.getViewerState || (() => null),
                getCachedImageRecord: opts.getCachedImageRecord || (async () => null),
            },
            registerCleanup: (_id, fn) => { cleanupFn = fn; },
        },
    };

    sandbox.window = sandbox;
    sandbox.Element = MockElement;
    sandbox.HTMLAnchorElement = MockAnchor;
    sandbox.location = { href: 'http://127.0.0.1:8000/' };
    sandbox.TauriTavernAndroidPublicDownloadBridge = bridge;
    sandbox.__TAURI__ = {
        path: { appCacheDir: async () => '/data/user/0/app/cache' },
        core: {
            invoke: async (cmd, payload, options) => {
                if (cmd === 'plugin:fs|mkdir') return null;
                if (cmd === 'plugin:fs|write_file') {
                    const p = decodeURIComponent(options.headers.path);
                    const prev = stagedFiles.get(p) || [];
                    prev.push(Buffer.from(payload));
                    stagedFiles.set(p, prev);
                    return null;
                }
                if (cmd === 'plugin:fs|remove') {
                    removedDirs.push(payload.path);
                    return null;
                }
                throw new Error('Unexpected invoke: ' + cmd);
            },
        },
    };
    sandbox.addEventListener = (type, fn, capture) => {
        windowListeners.set(`${type}:${!!capture}`, fn);
    };
    sandbox.removeEventListener = (type, fn, capture) => {
        const key = `${type}:${!!capture}`;
        if (windowListeners.get(key) === fn) windowListeners.delete(key);
    };

    const ctx = vm.createContext(sandbox);
    vm.runInContext(CODE, ctx);

    return {
        sandbox,
        logs,
        bridge,
        bridgeCalls,
        stagedFiles,
        removedDirs,
        revokedUrls,
        windowListeners,
        MockAnchor,
        origBridgeSave,
        origRevoke,
        getOrigClickCalls: () => origClickCalls,
        cleanup: () => cleanupFn && cleanupFn(),
    };
}

async function flushAsync(ms = 40) {
    await new Promise((r) => setTimeout(r, ms));
}

(async () => {
    await test('version sync: save-downloads-fix.js 与 plugins.json 均为 1.0.3', () => {
        const manifest = JSON.parse(fs.readFileSync(PLUGINS_JSON_PATH, 'utf8'));
        const entry = manifest.find((p) => p.id === 'rbq-save-downloads-fix');
        assert.ok(entry, 'plugins.json 中缺少 rbq-save-downloads-fix');
        assert.equal(entry.version, '1.0.3');
        assert.match(entry.main, /\?v=1\.0\.3$/);
        const h = createHarness();
        assert.equal(h.sandbox.__RBQ_SAVE_FIX__.version, '1.0.3');
    });

    await test('泛用重名防撞（Failed to build unique file: download.png）：自动将 download.png/download (32).png/image.png 改写为唯一时间戳名', async () => {
        const h = createHarness();
        const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });

        // 1) saveBlobResilient 遇到 download.png / download (32).png
        await h.sandbox.__RBQ_SAVE_FIX__.saveBlob(blob, 'download.png');
        await h.sandbox.__RBQ_SAVE_FIX__.saveBlob(blob, 'download (32).png');
        // 2) 直调原生桥遇到 download.png / image.png
        h.bridge.saveFileToDownloads('/tmp/a.png', 'download.png', 'image/png');
        h.bridge.saveFileToDownloads('/tmp/b.png', 'image.png', 'image/png');

        assert.equal(h.bridgeCalls.length, 4);
        const names = h.bridgeCalls.map((c) => c.name);
        for (const n of names) {
            assert.match(n, /^rbq-draw-\d+-[a-z0-9]{4}\.png$/, `泛用名必须改写为唯一名，实际: ${n}`);
            assert.notEqual(n.toLowerCase(), 'download.png');
        }
        assert.equal(new Set(names).size, 4, '连续保存 4 次的文件名必须全部唯一');
    });

    await test('死 blob: 救回（带 dataset.cacheId）：fetch 报 TypeError 时直接从 IndexedDB 读回原图并保存成功', async () => {
        const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
        const h = createHarness({
            fetch: async () => { throw new TypeError('Failed to fetch'); },
            getCachedImageRecord: async (id) => (id === 'cid-42' ? { blob: new Blob([pngBytes], { type: 'image/png' }) } : null),
        });

        const a = new h.MockAnchor();
        a.isConnected = true;
        a.classList.add('st-scene-trigger-viewer-download');
        a.setAttribute('href', 'blob:http://127.0.0.1:8000/dead-revoked-42');
        a.setAttribute('download', 'rbq_nai_20261209.png');
        a.dataset.cacheId = 'cid-42';

        let prevented = false;
        let stopped = false;
        const clickHandler = h.windowListeners.get('click:true');
        assert.equal(typeof clickHandler, 'function');
        clickHandler({
            target: a,
            preventDefault: () => { prevented = true; },
            stopImmediatePropagation: () => { stopped = true; },
        });
        assert.equal(prevented, true);
        assert.equal(stopped, true);

        await flushAsync();
        assert.equal(h.logs.toastError.length, 0, '不应报保存失败: ' + JSON.stringify(h.logs.toastError));
        assert.equal(h.logs.success.length, 1);
        assert.equal(h.bridgeCalls.length, 1);
        assert.equal(h.bridgeCalls[0].name, 'rbq_nai_20261209.png');
        assert.equal(h.bridgeCalls[0].mime, 'image/png');
        const savedBuf = Buffer.concat(h.stagedFiles.get(h.bridgeCalls[0].stagedPath));
        assert.deepEqual(new Uint8Array(savedBuf), pngBytes);
    });

    await test('老版本核心兼容（无 dataset.cacheId）：通过 RBQ.api.getViewerState() 反查当前图片 cacheId 救回死 blob:', async () => {
        const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9]);
        const h = createHarness({
            fetch: async () => { throw new TypeError('Failed to fetch'); },
            getViewerState: () => ({ index: 1, items: [{ cacheId: 'other' }, { cacheId: 'cid-legacy-99' }] }),
            getCachedImageRecord: async (id) => (id === 'cid-legacy-99' ? { blob: new Blob([pngBytes], { type: 'image/png' }) } : null),
        });

        const a = new h.MockAnchor();
        a.isConnected = true;
        a.classList.add('st-scene-trigger-viewer-download');
        a.setAttribute('href', 'blob:http://127.0.0.1:8000/dead-legacy');
        a.setAttribute('download', 'legacy.png');

        h.windowListeners.get('click:true')({ target: a, preventDefault() {}, stopImmediatePropagation() {} });
        await flushAsync();

        assert.equal(h.logs.success.length, 1);
        assert.equal(h.bridgeCalls[0].name, 'legacy.png');
    });

    await test('同步 URL.revokeObjectURL 竞态保护：a.click() 后立刻 revokeObjectURL 会被推迟，读取完照常保存', async () => {
        const jsonBytes = Buffer.from('{"ok":true}');
        const liveBlobs = new Map([['blob:temp-json', new Blob([jsonBytes], { type: 'application/json' })]]);
        const h = createHarness({
            fetch: async (url) => {
                await new Promise((r) => setTimeout(r, 15));
                const b = liveBlobs.get(url);
                if (!b) throw new TypeError('blob revoked too early');
                return { ok: true, status: 200, blob: async () => b };
            },
        });
        const realOrigRevoke = h.sandbox.URL.revokeObjectURL.__rbqSaveFixOrig;
        // 包装底层 origRevoke 观察：只有真正释放时才删 liveBlobs
        h.sandbox.URL.revokeObjectURL = ((wrapped) => function (u) {
            return wrapped.call(this, u);
        })(h.sandbox.URL.revokeObjectURL);

        const a = new h.MockAnchor();
        a.isConnected = false;
        a.setAttribute('href', 'blob:temp-json');
        a.setAttribute('download', 'preset.json');
        a.click();
        // 模拟调用方紧接着同步吊销 blob:
        h.sandbox.URL.revokeObjectURL('blob:temp-json');
        assert.equal(h.revokedUrls.includes('blob:temp-json'), false, '下载读取中的 blob: 绝不能被同步吊销');
        // 非下载中的普通 blob: 应照常立即释放
        h.sandbox.URL.revokeObjectURL('blob:unrelated');
        assert.equal(h.revokedUrls.includes('blob:unrelated'), true);
        assert.equal(typeof realOrigRevoke, 'function');

        await flushAsync(60);
        assert.equal(h.logs.success.length, 1);
        assert.equal(h.bridgeCalls[0].name, 'preset.json');
        assert.equal(h.bridgeCalls[0].mime, 'application/json');
    });

    await test('SAF 选择器同步抛错：requestCreateDocumentPicker 同步抛错时立即结束（<200ms），不卡 3 分钟并还原接收器', async () => {
        const h = createHarness({
            supportsDirect: () => false,
            requestCreateDocumentPicker: () => { throw new Error('ActivityNotFoundException'); },
        });
        const prevReceiver = { onNativeResult: () => {} };
        h.sandbox.__TAURITAVERN_PUBLIC_DOWNLOAD_PICKER__ = prevReceiver;

        const t0 = Date.now();
        await assert.rejects(
            () => h.sandbox.__RBQ_SAVE_FIX__.saveBlob(new Blob([new Uint8Array([1, 2])], { type: 'image/png' }), 'test.png'),
            /ActivityNotFoundException/,
        );
        const elapsed = Date.now() - t0;
        assert.ok(elapsed < 200, `应立即失败，实际耗时 ${elapsed}ms`);
        assert.equal(h.sandbox.__TAURITAVERN_PUBLIC_DOWNLOAD_PICKER__, prevReceiver, '必须还原原有 SAF 接收器');
        assert.equal(h.removedDirs.length, 1, 'finally 必须清理暂存目录');
    });

    await test('非查看器下载失败时绝不误抓查看器 <img> 冒充下载内容', async () => {
        const h = createHarness({
            liveViewerImg: { getAttribute: () => 'https://cdn.example/viewer-pic.png', src: 'https://cdn.example/viewer-pic.png' },
            fetch: async (url) => {
                if (url === 'https://cdn.example/viewer-pic.png') {
                    return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([1])], { type: 'image/png' }) };
                }
                throw new TypeError('Failed to fetch');
            },
        });

        const a = new h.MockAnchor();
        a.isConnected = false;
        a.setAttribute('href', 'blob:dead-json');
        a.setAttribute('download', 'settings.json');
        a.click();
        await flushAsync();

        assert.equal(h.bridgeCalls.length, 0, '非查看器链接绝不能错存查看器图片');
        assert.equal(h.logs.toastError.length, 1);
    });

    await test('视频 MIME、无后缀自动补后缀、跨源链接接管、防连点去重', async () => {
        let fetchCount = 0;
        const h = createHarness({
            fetch: async (url) => {
                fetchCount++;
                await new Promise((r) => setTimeout(r, 20));
                if (url === 'https://cdn.other-host.com/video') {
                    return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([0, 0, 0, 1])], { type: 'video/mp4' }) };
                }
                throw new TypeError('unexpected url ' + url);
            },
        });

        const a = new h.MockAnchor();
        a.isConnected = true;
        a.setAttribute('href', 'https://cdn.other-host.com/video');
        a.setAttribute('download', 'clip_without_ext');

        const clickHandler = h.windowListeners.get('click:true');
        clickHandler({ target: a, preventDefault() {}, stopImmediatePropagation() {} });
        clickHandler({ target: a, preventDefault() {}, stopImmediatePropagation() {} }); // 连点第二次应被去重
        await flushAsync(60);

        assert.equal(fetchCount, 1, '防连点去重应只触发一次读取');
        assert.equal(h.logs.success.length, 1);
        assert.equal(h.bridgeCalls[0].name, 'clip_without_ext.mp4');
        assert.equal(h.bridgeCalls[0].mime, 'video/mp4');
    });

    await test('RBQ.registerCleanup 完整卸载：还原 bridge / URL.revokeObjectURL / HTMLAnchorElement.click / window 监听', () => {
        const h = createHarness();
        assert.notEqual(h.bridge.saveFileToDownloads, h.origBridgeSave);
        assert.notEqual(h.sandbox.URL.revokeObjectURL, h.origRevoke);
        assert.equal(h.windowListeners.has('click:true'), true);

        h.cleanup();

        assert.equal(h.bridge.saveFileToDownloads, h.origBridgeSave, 'bridge.saveFileToDownloads 必须还原');
        assert.equal(h.sandbox.URL.revokeObjectURL, h.origRevoke, 'URL.revokeObjectURL 必须还原');
        assert.equal(h.windowListeners.has('click:true'), false, 'window click 监听必须移除');
        const a = new h.MockAnchor();
        a.click();
        assert.equal(h.getOrigClickCalls(), 1, 'HTMLAnchorElement.prototype.click 必须还原');
    });

    console.log(`\nALL ${passed} save-downloads-fix tests PASSED`);
})();
