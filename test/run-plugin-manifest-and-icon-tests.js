/**
 * 插件清单 (plugins.json)、内置守卫与摸鱼悬浮球回归测试
 * 覆盖：
 *  1) plugins.json 结构完整性：入口文件存在、requires 指向有效插件、rbq-core-hello 已移出正式商店、3 个内置基础插件带 deprecatedInCore: '0.3.129'
 *  2) 3 个已内置基础插件（save-downloads-fix / multi-char-composer / image-privacy-mode）在 RBQ.builtinFeatures 存在时自动静默跳过
 *  3) custom-floating-icon.js v1.1.4：体积 < 30KB（WebP 压缩）、同时隐藏 .st-scene-trigger-kite-icon 与 .st-scene-trigger-fluff-icon、registerCleanup 准确清理样式表与设置项
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const PLUGINS_DIR = path.join(ROOT, 'plugins');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.json'), 'utf8'));

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log('PASS ' + name);
}

test('plugins.json 结构、文件存在性、依赖声明与下架/内置标记校验', () => {
    assert.ok(Array.isArray(MANIFEST) && MANIFEST.length >= 10);
    const ids = new Set(MANIFEST.map((p) => p.id));
    assert.equal(ids.has('rbq-core-hello'), false, 'example-hello 不应出现在正式商店 plugins.json');

    for (const p of MANIFEST) {
        assert.ok(p.id && p.name && p.version && p.main, `插件条目字段缺失: ${JSON.stringify(p)}`);
        const relFile = p.main.split('?')[0];
        const absFile = path.join(ROOT, relFile);
        assert.ok(fs.existsSync(absFile), `入口文件不存在: ${relFile}`);
        if (Array.isArray(p.requires)) {
            for (const dep of p.requires) {
                assert.ok(ids.has(dep), `插件 ${p.id} 声明了不存在的依赖 ${dep}`);
            }
        }
    }

    const byId = new Map(MANIFEST.map((p) => [p.id, p]));
    assert.deepEqual(byId.get('rbq-manga-mode').requires, ['rbq-smart-draw-trigger']);
    assert.deepEqual(byId.get('rbq-character-workshop').requires, ['rbq-smart-draw-trigger']);
    assert.deepEqual(byId.get('rbq-prompt-market').requires, ['rbq-prompt-presets']);
    assert.equal(byId.get('rbq-save-downloads-fix').deprecatedInCore, '0.3.129');
    assert.equal(byId.get('rbq-multi-char').deprecatedInCore, '0.3.129');
    assert.equal(byId.get('rbq-image-privacy').deprecatedInCore, '0.3.129');
    assert.equal(byId.get('rbq-custom-floating-icon').version, '1.1.4');
    assert.equal(fs.existsSync(path.join(PLUGINS_DIR, 'exacg.js')), false, '废弃 exacg.js 应归档移出 plugins/');
    assert.equal(fs.existsSync(path.join(PLUGINS_DIR, 'archive', 'exacg.js')), true);
});

test('3 个已内置旧子插件在宿主声明 RBQ.builtinFeatures 时静默跳过零副作用', () => {
    const cases = [
        { file: 'save-downloads-fix.js', flag: 'saveDownloadsFix' },
        { file: 'multi-char-composer.js', flag: 'multiChar' },
        { file: 'image-privacy-mode.js', flag: 'imagePrivacy' },
    ];
    for (const c of cases) {
        const code = fs.readFileSync(path.join(PLUGINS_DIR, c.file), 'utf8');
        let hookCalled = 0;
        let cleanupRegistered = 0;
        const sandbox = {
            console: { info() {}, warn() {}, error() {}, log() {} },
            navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
            localStorage: { getItem: () => null, setItem() {} },
            document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} },
            RBQ: {
                builtinFeatures: { [c.flag]: true },
                on: () => { hookCalled++; },
                registerCleanup: () => { cleanupRegistered++; },
                api: { getSettings: () => ({}), saveSettings() {} },
            },
            jQuery: () => {},
            toastr: { success() {}, error() {}, info() {}, warning() {} },
        };
        sandbox.window = sandbox;
        vm.runInContext(code, vm.createContext(sandbox));
        assert.equal(hookCalled, 0, `${c.file} 在内置特性启用时不应注册 Hook`);
        assert.equal(cleanupRegistered, 0, `${c.file} 在内置特性启用时不应初始化实例`);
    }
});

test('custom-floating-icon.js v1.1.4：WebP 轻量化 (<30KB)、隐藏新旧悬浮球图标、热卸载准确清理真实 DOM ID', () => {
    const filePath = path.join(PLUGINS_DIR, 'custom-floating-icon.js');
    const code = fs.readFileSync(filePath, 'utf8');
    assert.ok(code.length < 30 * 1024, `摸鱼悬浮球压缩后应 < 30KB，实际 ${code.length}B`);
    assert.ok(code.includes('data:image/webp;base64,'), '图标应已转为 WebP');
    assert.ok(code.includes('.st-scene-trigger-fluff-icon'), '必须隐藏新版 .st-scene-trigger-fluff-icon 避免图标重叠');
    assert.ok(code.includes('.st-scene-trigger-kite-icon'), '仍应兼容隐藏旧版 .st-scene-trigger-kite-icon');

    const removedIds = [];
    const elements = new Map();
    let cleanupFn = null;
    const head = {
        appendChild(el) { elements.set(el.id, el); },
    };
    const fakeField = {
        parentNode: {
            insertBefore(el) { elements.set(el.id, el); },
        },
        nextSibling: null,
    };
    const makeEl = (tag) => ({
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        textContent: '',
        innerHTML: '',
        querySelector: () => ({ addEventListener() {}, value: 'cat' }),
        remove() { removedIds.push(this.id); elements.delete(this.id); },
    });

    const hooks = {};
    const sandbox = {
        console: { info() {}, warn() {}, error() {} },
        localStorage: { getItem: () => 'cat', setItem() {} },
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: () => 1,
        clearTimeout() {},
        document: {
            head,
            createElement: (tag) => makeEl(tag),
            getElementById: (id) => elements.get(id) || null,
            querySelector: (sel) => (sel.includes('showFloatingButton') ? fakeField : null),
        },
        RBQ: {
            uiReady: true,
            on: (ev, cb) => { hooks[ev] = cb; },
            off: (ev) => { delete hooks[ev]; },
            registerCleanup: (_id, fn) => { cleanupFn = fn; },
        },
        jQuery: () => {},
        toastr: { success() {} },
    };
    sandbox.window = sandbox;
    vm.runInContext(code, vm.createContext(sandbox));

    assert.ok(elements.has('rbq-sdt-custom-float-style'), '应挂载样式表 #rbq-sdt-custom-float-style');
    assert.ok(elements.has('rbq-custom-floating-icon-setting'), '应挂载设置项 #rbq-custom-floating-icon-setting');
    assert.equal(typeof cleanupFn, 'function');

    cleanupFn();
    assert.ok(removedIds.includes('rbq-sdt-custom-float-style'), '清理器必须移除 #rbq-sdt-custom-float-style');
    assert.ok(removedIds.includes('rbq-custom-floating-icon-setting'), '清理器必须移除 #rbq-custom-floating-icon-setting');
    assert.equal(hooks['core:ui-ready'], undefined, '清理器必须解绑 core:ui-ready');
});

console.log(`\nALL ${passed} plugin-manifest-and-icon tests PASSED`);
