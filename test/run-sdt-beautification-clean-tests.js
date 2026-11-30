/**
 * Regression tests for SDT beautification / HTML / Base64 / MVU stripping,
 * contextCount=3 default & migration, currentMessage deduplication,
 * characterCardInfo constant/cleaning rules (without truncating real lore),
 * memory payload deduplication, and token usage breakdown.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, '../plugins/smart-draw-trigger.js'), 'utf8');
const pluginsJson = fs.readFileSync(path.join(__dirname, '../plugins.json'), 'utf8');

function slice(startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    assert.ok(start >= 0, `Start marker not found: ${startMarker}`);
    const end = source.indexOf(endMarker, start);
    assert.ok(end > start, `End marker not found: ${endMarker}`);
    return source.slice(start, end);
}

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log('PASS', name);
}

test('DEFAULTS.contextCount is 3 and one-time contextCount3Migrated migrates legacy default 5 without overriding custom values', () => {
    const version = source.match(/const PLUGIN_VERSION = '([\d.]+)'/)[1];
    assert.ok(pluginsJson.includes(`"version": "${version}"`));
    assert.ok(pluginsJson.includes(`smart-draw-trigger.js?v=${version}`));

    const mkCtx = (initial) => {
        const settings = { _smartDrawTrigger: initial };
        const ctx = vm.createContext({
            RBQ: { api: { getSettings: () => settings } },
            STORAGE_KEY: '_smartDrawTrigger', ALT_STORAGE_KEY: '_smartDrawTriggerSettings',
            DEFAULT_SYSTEM_PROMPT_VERSION: 46, DEFAULT_SYSTEM_PROMPT_PRESET: 'rbq_v23', DEFAULT_SYSTEM_PROMPT: 'v23',
            DEFAULT_POST_PROCESS_PROMPT: 'pp', DEFAULT_JAILBREAK_PRESET: 'sandbox', JAILBREAK_PRESETS: {},
            V40_SPEC_97_OPTIMIZED_SYSTEM_PROMPT: 'v40', V5_SPEC_97_SYSTEM_PROMPT: 'v5',
            RBQ_V23_FIRST_PERSON_SYSTEM_PROMPT: 'v23',
        });
        vm.runInContext(slice('    const DEFAULTS = {', '    const pendingTimers =') + '\nthis.DEFAULTS = DEFAULTS;', ctx);
        vm.runInContext(slice('    function getStore() {', '    function save() {'), ctx);
        return ctx;
    };

    const fresh = mkCtx({});
    assert.equal(fresh.DEFAULTS.contextCount, 3);
    assert.equal(fresh.getStore().contextCount, 3);

    const legacy5 = mkCtx({ contextCount: 5, rbqV23Migrated: 1 });
    const s5 = legacy5.getStore();
    assert.equal(s5.contextCount, 3);
    assert.equal(s5.contextCount3Migrated, 1);
    s5.contextCount = 5;
    assert.equal(legacy5.getStore().contextCount, 5, 'user can explicitly set 5 again after one-time migration');

    const custom8 = mkCtx({ contextCount: 8, rbqV23Migrated: 1 });
    assert.equal(custom8.getStore().contextCount, 8, 'custom contextCount is preserved');
});

test('cleanSdtStoryText strips HTML/CSS/JS status bars, Base64 images, MVU blocks, and details while keeping real prose', () => {
    const ctx = vm.createContext({});
    vm.runInContext(slice('    const SDT_TEXT_FILTER = Object.freeze(', '    function buildRequestPayload('), ctx);

    const fakeB64 = 'A'.repeat(2000);
    const storyWithHud = [
        '<cot>内部思考不该发送</cot>',
        '<div class="novel-wrap" style="background:url(data:image/png;base64,' + fakeB64 + ');padding:12px"><p>她推开教室的门，午后的阳光斜斜洒在桌面上。</p></div>',
        '<UpdateVariable>\n_.set("好感度", 85);\n_.set("穿着", "校服");\n</UpdateVariable>',
        '<StatusPlaceHolderImpl/>',
        '<details><summary>状态栏</summary><div style="color:red">NPC：张三、李四、王五</div></details>',
        '```html\n<!DOCTYPE html><html><head><style>.hud{background:url(data:image/webp;base64,' + fakeB64 + ')}</style></head><body><div class="hud">HP 100/100</div><script>renderHud()</script></body></html>\n```',
    ].join('\n');

    const cleaned = ctx.cleanSdtStoryText(storyWithHud);
    assert.equal(cleaned, '她推开教室的门，午后的阳光斜斜洒在桌面上。');

    // Pure HTML greeting card (no prose outside ```html fence): extracts ONLY visible prose
    const pureHtmlGreeting = '```html\n<style>.bg{background:url(data:image/jpeg;base64,' + fakeB64 + ')}</style><script>boot()</script><div class="box"><h1>序章</h1><p>雨夜里的咖啡馆亮着暖黄的灯光。</p></div>\n```';
    assert.equal(ctx.cleanSdtStoryText(pureHtmlGreeting), '序章\n雨夜里的咖啡馆亮着暖黄的灯光。');

    // Pure CSS/JS message yields empty string (never returns raw 50KB CSS)
    assert.equal(ctx.cleanSdtStoryText('<style>.x{color:red}</style><script>alert(1)</script><!-- comment -->'), '');

    // Plain text with math < > and Chinese brackets stays untouched
    assert.equal(ctx.cleanSdtStoryText('如果 a < b 且 c > d，她轻声说：《走吧》。'), '如果 a < b 且 c > d，她轻声说：《走吧》。');

    // Literal <script> mention inside prose must NOT wipe the rest of the story
    assert.equal(ctx.cleanSdtStoryText('他在黑板上写下 <script> 两个字，然后转身继续讲课。'), '他在黑板上写下 <script> 两个字，然后转身继续讲课。');

    // Unlabeled ``` html/style status block and extra Chinese meta tags are stripped
    const bareFenceStory = [
        '<thinking_process>推演</thinking_process>',
        '<mvu_update>hp=99</mvu_update>',
        '她拉开窗帘望向街角。',
        '```\n<style>.panel{color:#fff}</style><div class="panel">地点：公寓</div>\n```',
        '<small_summary>本楼摘要</small_summary>',
    ].join('\n');
    assert.equal(ctx.cleanSdtStoryText(bareFenceStory), '她拉开窗帘望向街角。');
});

test('collectCharacterCardInfo also supports keyed-object character_book.entries', () => {
    const cleanSlice = slice('    const SDT_TEXT_FILTER = Object.freeze(', '    function buildRequestPayload(');
    const cardSlice = slice('    function collectCharacterCardInfo(', '    // References for standalone manga');
    const card = {
        name: 'Mei',
        description: '黑发红瞳少女。',
        data: {
            character_book: {
                entries: {
                    '0': { keys: [], constant: false, enabled: true, content: '绿灯无词条备注不注入' },
                    '1': { keys: [], constant: true, enabled: true, content: '校服为水手服。' },
                    '2': { keys: ['图书馆'], constant: false, enabled: true, content: '戴金丝眼镜。' },
                },
            },
        },
    };
    const ctx = vm.createContext({
        RBQ: { api: { getContext: () => ({ characterId: 0, characters: [card], name1: '你', powerUserSettings: {} }) } },
        getStore: () => ({ injectCharacterCard: true, characterMemoryEnabled: true }),
        getActiveChatCharacters: c => [c.characters[0]],
        getCharacterProfile: () => null,
        debugInfo() {},
    });
    vm.runInContext(cleanSlice, ctx);
    vm.runInContext(cardSlice, ctx);
    const list = ctx.collectCharacterCardInfo('两人在图书馆自习。', []);
    assert.equal(list.length, 1);
    assert.deepEqual([...list[0].characterBookEntries.map(e => e.content)], ['校服为水手服。', '戴金丝眼镜。']);
});

test('collectCharacterCardInfo strips beautification without truncating real lore and honors ST constant flag', () => {
    const cleanSlice = slice('    const SDT_TEXT_FILTER = Object.freeze(', '    function buildRequestPayload(');
    const cardSlice = slice('    function collectCharacterCardInfo(', '    // References for standalone manga');
    const longRealDesc = '银发红瞳少女。' + '详细设定描写。'.repeat(1500);
    const hugeB64 = 'B'.repeat(4000);
    const card = {
        name: 'Aria',
        description: `<style>.card{background:url(data:image/png;base64,${hugeB64})}</style><!-- note -->${longRealDesc}`,
        data: {
            character_book: {
                entries: [
                    // Green-dot empty-key frontend/comment entry -> MUST NOT inject
                    { keys: [], constant: false, enabled: true, content: '```html\n<style>.hud{}</style><script>mvu()</script>\n```\n作者备注不应注入' },
                    // Blue-dot constant entry containing ONLY beautification/MVU script -> cleans to empty, MUST NOT inject
                    { keys: [], constant: true, enabled: true, content: '<% const x = getvar("a"); %><style>.a{}</style><UpdateVariable>_.set("a",1)</UpdateVariable>{{// st comment}}' },
                    // Blue-dot constant entry with real visual lore -> MUST keep verbatim without truncation
                    { keys: [], constant: true, enabled: true, content: '<details><summary>外观补充</summary>耳后有一颗小痣，常戴银色发夹。</details>' },
                    // Keyword-matched entry with inline HTML -> cleans tags, keeps real text
                    { keys: ['天台'], constant: false, enabled: true, content: '<div style="font-size:12px">穿白色针织开衫与深蓝百褶裙。</div>' },
                    // Unmatched entry -> skipped
                    { keys: ['地下室'], constant: false, enabled: true, content: '不应出现的地下室设定。' },
                ],
            },
        },
    };
    const ctx = vm.createContext({
        RBQ: { api: { getContext: () => ({ characterId: 0, characters: [card], name1: '你', powerUserSettings: { persona_description: '' } }) } },
        getStore: () => ({ injectCharacterCard: true, characterMemoryEnabled: true }),
        getActiveChatCharacters: c => [c.characters[0]],
        getCharacterProfile: () => null,
        debugInfo() {},
    });
    vm.runInContext(cleanSlice, ctx);
    vm.runInContext(cardSlice, ctx);

    const list = ctx.collectCharacterCardInfo('两人在天台吹风。', []);
    assert.equal(list.length, 1);
    assert.equal(list[0].description, longRealDesc, 'real description preserved without truncation and without style/base64');
    assert.equal(list[0].characterBookEntries.length, 2);
    assert.equal(list[0].characterBookEntries[0].content, '外观补充\n耳后有一颗小痣，常戴银色发夹。');
    assert.equal(list[0].characterBookEntries[1].content, '穿白色针织开衫与深蓝百褶裙。');
});

test('buildRequestPayload deduplicates currentMessage from recentMessages, matches lorebook on cleaned text, deduplicates OpenAI memory payload, and computes usage summary', () => {
    const ecSlice = slice('    function getEnhancedContextPayload(', '    function splitTurnsByColon(');
    const settings = {
        _smartDrawTrigger: {
            systemPromptPreset: 'rbq_v23',
            enhancedContext: 'v13',
            characterMemoryEnabled: true,
            characterProfiles: {},
            lorebookBase64: false,
            lorebookEnabled: true,
            injectCharacterCard: true,
            provider: 'openai',
            contextCount: 3,
        },
    };
    const seenLoreMatchInputs = [];
    const seenCardMatchInputs = [];
    const ctx = vm.createContext({
        RBQ: {
            api: {
                getSettings: () => settings,
                // Simulates ST returning [id-2, id-1, id] including current message #5 and a pure-HTML message #3
                getRecentMessages: () => [
                    { id: 3, is_user: false, name: 'Sys', mes: '<style>.x{}</style><script>init()</script>' },
                    { id: 4, is_user: true, name: '你', mes: '推开门。<details><summary>状态</summary>地下室</details>' },
                    { id: 5, is_user: false, name: 'Aria', mes: '她站在窗边。<UpdateVariable>秘密关键词</UpdateVariable>' },
                ],
            },
        },
        getStore: () => settings._smartDrawTrigger,
        isMangaRequest: () => false,
        isMangaContextPreset: () => false,
        isLayeredMangaRequest: () => false,
        getRequestEnhancedContext: s => s.enhancedContext,
        getMangaProtocol: () => ({ systemPrompt: () => '', planningPrompt: () => '', planningContext: () => ({}) }),
        getMessageSnapshot: id => ({ id, is_user: false, name: 'Aria', mes: '她站在窗边。<UpdateVariable>秘密关键词</UpdateVariable>' }),
        collectMatchedLorebookEntries: (cur) => { seenLoreMatchInputs.push(cur); return []; },
        collectCharacterCardInfo: (cur) => { seenCardMatchInputs.push(cur); return []; },
        getCharacterProfiles: () => ({
            Aria: { displayName: 'Aria', nameTag: 'Aria (original)', baseTags: 'girl, silver hair', currentOutfit: 'white shirt', wardrobe: [{ name: '日常', outfit: 'white shirt', triggers: [] }] },
        }),
        isJunkCharacterName: () => false,
        captureMangaRequestContext: () => ({ manga: false }),
        getActiveSystemPrompt: () => 'BASE_RULE',
    });
    vm.runInContext(ecSlice, ctx);

    const { payload, rawCurrentLen } = ctx.buildRequestPayload(5, { type: 'auto' });
    assert.equal(payload.currentMessage.content, '她站在窗边。');
    assert.equal(payload.recentMessages.length, 1, 'current message #5 and pure-HTML message #3 excluded from recentMessages');
    assert.equal(payload.recentMessages[0].id, 4);
    assert.equal(payload.recentMessages[0].content, '推开门。');
    assert.equal(seenLoreMatchInputs[0], '她站在窗边。', 'lorebook matching uses cleaned text');
    assert.equal(seenCardMatchInputs[0], '她站在窗边。', 'characterCardInfo matching uses cleaned text');
    assert.equal(payload.characterMemory, undefined, 'OpenAI ordinary payload omits duplicate characterMemory already in systemPrompt');
    assert.equal(payload.characterWardrobes, undefined, 'OpenAI ordinary payload omits duplicate characterWardrobes already in systemPrompt');

    const usage = ctx.buildSdtUsageSummary('SYS', payload, { messages: [{ role: 'system', content: 'SYS' }, { role: 'user', content: JSON.stringify(payload) }] }, rawCurrentLen);
    assert.ok(usage.strippedChars > 0, 'usage summary tracks stripped beautification chars');
    assert.ok(usage.line.includes('已净化-'), 'usage summary displays stripped delta');

    // Custom HTTP provider still keeps payload.characterMemory & payload.characterWardrobes
    settings._smartDrawTrigger.provider = 'custom';
    const customRes = ctx.buildRequestPayload(5, { type: 'auto' });
    assert.equal(customRes.payload.characterMemory.length, 1);
    assert.equal(customRes.payload.characterWardrobes.length, 1);
});

console.log(`\nAll ${passed} SDT beautification & payload hygiene tests passed!`);
