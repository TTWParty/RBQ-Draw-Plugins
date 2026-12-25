/**
 * 负面提示词合并、H 内容去 nsfw 双字段同步与 V5 Medium 锁定回归测试
 * 覆盖：
 *  1) 普通非漫画 SDT (V5 High / V4.5)：完整保留宿主全局负面词 + prompt-presets 预设负面词，并与 SDT 场景 negative 按顶层逗号合并去重（保留 NAI 权重块 1.2::a, b:: 不被截断）
 *  2) H 内容去 nsfw：无论是正文还是角色正面词含 nsfw/sex/pussy 等，去除 nsfw 后同时回写 payload.parameters.negative_prompt 与 v4_negative_prompt.caption.base_caption，双字段严格一致
 *  3) NAI V5 Medium 算力档位保护：tag_hint_uc_preset===2 / ucPresetId==='heavy' / -medium 模型下，SDT 与 prompt-presets 均不污染官方固定 Heavy 负面预设，且单角色 uc 置空
 *  4) 漫画模式显式覆写语义保持不变：manga=true 且显式传入 negativePrompt='' 或指定负面词时仍覆写宿主旧负面词
 *  5) 版本号同步：smart-draw-trigger (6.5.58) 与 prompt-presets (1.3.28) 同 plugins.json 一致
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const SDT_SRC = fs.readFileSync(path.join(ROOT, 'plugins', 'smart-draw-trigger.js'), 'utf8');
const PRESETS_SRC = fs.readFileSync(path.join(ROOT, 'plugins', 'prompt-presets.js'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.json'), 'utf8'));

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log('PASS ' + name);
}

function loadSdtHook() {
    const start = SDT_SRC.indexOf('    function isV5MediumNaiPayload(');
    const end = SDT_SRC.indexOf("    RBQ.on('buildNaiV4Payload', onSdtNaiPayload);");
    assert.ok(start >= 0 && end > start, '未找到 onSdtNaiPayload 切片锚点');
    const slice = SDT_SRC.slice(start, end);

    const ctx = vm.createContext({
        RBQ: { api: {} },
        pendingNaiCharData: null,
        sdtParseCoord: (c) => (typeof c === 'object' && c ? c : { x: 0.5, y: 0.5 }),
        debugInfo: () => {},
    });
    vm.runInContext(`${slice}\nthis.onSdtNaiPayload = onSdtNaiPayload; this.mergeNegativePrompts = mergeNegativePrompts;`, ctx);
    return ctx;
}

function loadPromptPresetsHook(storeState) {
    const hooks = {};
    const ctx = vm.createContext({
        console: { info() {}, warn() {}, error() {}, log() {}, debug() {} },
        document: {
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, remove() {} }),
            head: { appendChild() {} },
            body: { appendChild() {} },
        },
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: () => 1,
        clearTimeout() {},
        addEventListener() {},
        removeEventListener() {},
        RBQ: {
            on: (ev, cb) => { hooks[ev] = cb; },
            off() {},
            emit() {},
            registerCleanup() {},
            utils: { sanitizeNaiWeightSyntax: (s) => s },
            api: {
                getSettings: () => ({ _promptPresets: storeState }),
                saveSettings() {},
            },
        },
        jQuery: () => {},
        toastr: { success() {}, warning() {}, error() {}, info() {} },
    });
    ctx.window = ctx;
    vm.runInContext(PRESETS_SRC, ctx);
    assert.equal(typeof hooks.buildNaiV4Payload, 'function', 'prompt-presets 应注册 buildNaiV4Payload');
    return hooks.buildNaiV4Payload;
}

function makePayload({ input = '1girl, bedroom', model = 'nai-diffusion-5-full', neg = 'lowres, bad anatomy, bad hands', medium = false } = {}) {
    return {
        input,
        model,
        parameters: {
            negative_prompt: neg,
            tag_hint_uc_preset: medium ? 2 : 0,
            ucPresetId: medium ? 'heavy' : 'none',
            v4_prompt: { caption: { base_caption: input, char_captions: [] }, use_coords: false, use_order: true, legacy_uc: false },
            v4_negative_prompt: { caption: { base_caption: neg, char_captions: [] }, use_coords: false, use_order: false, legacy_uc: false },
        },
    };
}

test('版本号同步：smart-draw-trigger 6.5.58 与 prompt-presets 1.3.28', () => {
    const sdtEntry = MANIFEST.find((p) => p.id === 'rbq-smart-draw-trigger');
    const ppEntry = MANIFEST.find((p) => p.id === 'rbq-prompt-presets');
    assert.equal(sdtEntry.version, '6.5.58');
    assert.match(sdtEntry.main, /\?v=6\.5\.58$/);
    assert.match(SDT_SRC, /const PLUGIN_VERSION = '6\.5\.58';/);
    assert.equal(ppEntry.version, '1.3.28');
    assert.match(ppEntry.main, /\?v=1\.3\.28$/);
});

test('普通非漫画 SDT (V5 High)：保留宿主全局负面与 prompt-presets 预设负面，与场景负面合并去重且不切碎权重块', () => {
    const sdt = loadSdtHook();
    const ppHook = loadPromptPresetsHook({
        activeId: 'p1',
        position: 'prepend',
        globalPositivePrefix: '',
        globalPositiveSuffix: '',
        globalNegative: 'worst quality, bad hands',
        presets: [{ id: 'p1', name: '画师串', positive: '', negative: '1.2::extra fingers, mutated hands::, lowres' }],
    });

    let p = makePayload({ input: 'sfw, 1girl, bedroom', neg: 'lowres, bad anatomy' });
    // 1) prompt-presets 先执行
    p = ppHook(p, { meta: {} });
    // 2) SDT 后执行，分镜带场景排除词（含重复项 BAD HANDS）
    const out = sdt.onSdtNaiPayload(p, {
        meta: {
            sdtCharacterData: {
                enabled: true,
                manga: false,
                useCoords: false,
                negative: '1boy, male_focus, BAD HANDS',
                characters: [{ caption: 'girl, silver hair', center: { x: 0.5, y: 0.5 }, uc: 'hat' }],
            },
        },
    });

    const finalNeg = out.parameters.v4_negative_prompt.caption.base_caption;
    assert.equal(out.parameters.negative_prompt, finalNeg, 'negative_prompt 与 v4_negative_prompt 必须完全一致');
    assert.match(finalNeg, /worst quality/);
    assert.match(finalNeg, /1\.2::extra fingers, mutated hands::/, '带逗号的 NAI 权重块必须完整保留不被拆分');
    assert.match(finalNeg, /lowres/);
    assert.match(finalNeg, /bad anatomy/);
    assert.match(finalNeg, /1boy/);
    assert.match(finalNeg, /male_focus/);
    assert.equal(finalNeg.toLowerCase().split(',').filter((x) => x.trim() === 'bad hands').length, 1, '重复项 bad hands 应去重为 1 次');
    assert.equal(out.parameters.v4_negative_prompt.caption.char_captions[0].char_caption, 'hat');
});

test('H 内容去 nsfw：正文或角色词含 nsfw/pussy 时，negative_prompt 与 v4_negative_prompt 双字段同步清除 nsfw', () => {
    const sdt = loadSdtHook();
    const p = makePayload({ input: '1girl, bedroom', neg: 'nsfw, lowres, {nsfw}, bad anatomy' });
    const out = sdt.onSdtNaiPayload(p, {
        meta: {
            sdtCharacterData: {
                enabled: true,
                manga: false,
                useCoords: false,
                negative: 'nsfw, censored',
                characters: [{ caption: '1girl, nude, pussy, blush', center: { x: 0.5, y: 0.5 }, uc: '' }],
            },
        },
    });

    const v4Neg = out.parameters.v4_negative_prompt.caption.base_caption;
    const legacyNeg = out.parameters.negative_prompt;
    assert.equal(legacyNeg, v4Neg, '清除 nsfw 后 negative_prompt 必须与 v4_negative_prompt.caption.base_caption 完全一致');
    assert.doesNotMatch(v4Neg, /\bnsfw\b/i);
    assert.doesNotMatch(legacyNeg, /\bnsfw\b/i);
    assert.match(v4Neg, /lowres/);
    assert.match(v4Neg, /bad anatomy/);
    assert.match(v4Neg, /censored/);
});

test('V5 Medium 算力档位保护：prompt-presets 与 SDT 均不污染官方固定 Heavy 负面预设，角色 uc 置空', () => {
    const sdt = loadSdtHook();
    const ppHook = loadPromptPresetsHook({
        activeId: 'p1',
        position: 'prepend',
        globalPositivePrefix: '',
        globalPositiveSuffix: '',
        globalNegative: 'custom_global_neg',
        presets: [{ id: 'p1', name: '画师串', positive: '', negative: 'custom_preset_neg' }],
    });

    const officialMediumUc = 'nsfw, lowres, artistic error, worst quality, bad quality';
    let p = makePayload({
        input: 'sfw, 1girl, park',
        model: 'nai-diffusion-5-full-medium',
        neg: officialMediumUc,
        medium: true,
    });
    p = ppHook(p, { meta: {} });
    const out = sdt.onSdtNaiPayload(p, {
        meta: {
            sdtCharacterData: {
                enabled: true,
                manga: false,
                useCoords: false,
                negative: 'sdt_scene_neg, 1boy',
                characters: [{ caption: '1girl, smile', center: { x: 0.5, y: 0.5 }, uc: 'char_specific_uc' }],
            },
        },
    });

    assert.equal(out.parameters.negative_prompt, officialMediumUc);
    assert.equal(out.parameters.v4_negative_prompt.caption.base_caption, officialMediumUc);
    assert.doesNotMatch(out.parameters.negative_prompt, /custom_global_neg|custom_preset_neg|sdt_scene_neg|1boy/);
    assert.equal(out.parameters.v4_negative_prompt.caption.char_captions[0].char_caption, '', 'V5 Medium 角色负面词必须置空');
});

test('漫画模式仍保留显式覆写与清空语义（不破坏既有漫画隔离设计）', () => {
    const sdt = loadSdtHook();
    const p = makePayload({ input: 'comic, 1girl', neg: 'stale global, monochrome' });
    const out = sdt.onSdtNaiPayload(p, {
        meta: {
            sdtCharacterData: {
                enabled: true,
                manga: true,
                useCoords: true,
                negative: '',
                characters: [{ caption: '1girl, manga', center: { x: 0.5, y: 0.5 }, uc: '' }],
            },
        },
    });
    assert.equal(out.parameters.negative_prompt, '');
    assert.equal(out.parameters.v4_negative_prompt.caption.base_caption, '');
});

console.log(`\nALL ${passed} sdt-negative-prompt tests PASSED`);
