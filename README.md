# RBQ-Draw Plugins

这是 [`SillyTavern-RBQ-Draw`](https://github.com/TTWParty/SillyTavern-RBQ-Draw) 的官方子插件仓库。

本仓库主 [`README.md`](README.md) 只维护插件生态的**开发规范、API 文档、发布流程与目录约定**。每个具体插件都应拥有自己的独立说明文档，写清功能、配置项、使用方式和接口格式。

---

## 目录规范

```text
RBQ-Draw-Plugins/
├── plugins.json
├── README.md
├── docs/
│   └── plugins/
│       └── <plugin-id>.md
└── plugins/
    └── <plugin-file>.js
```

约定：

- [`plugins.json`](plugins.json)：插件市场索引，宿主通过它发现、安装、更新插件。
- [`plugins/`](plugins/)：插件脚本目录，每个插件原则上一个入口文件。
- [`docs/plugins/`](docs/plugins/)：每个插件的独立说明文档目录。
- 主 README 只写生态规则，不写某个插件的长篇使用说明。

---

## 当前插件索引

### 正式上架插件

| 插件 ID | 名称 | 依赖 (`requires`) | 入口 | 文档 |
|---|---|---|---|---|
| `rbq-smart-draw-trigger` | 智能生图触发器 | 无 | [`plugins/smart-draw-trigger.js`](plugins/smart-draw-trigger.js) | [`docs/plugins/rbq-smart-draw-trigger.md`](docs/plugins/rbq-smart-draw-trigger.md) |
| `rbq-character-workshop` | 角色工坊 | `rbq-smart-draw-trigger` | [`plugins/character-workshop.js`](plugins/character-workshop.js) | [`docs/plugins/rbq-character-workshop.md`](docs/plugins/rbq-character-workshop.md) |
| `rbq-manga-mode` | 漫画模式 | `rbq-smart-draw-trigger` | [`plugins/manga-mode.js`](plugins/manga-mode.js) | [`docs/plugins/rbq-manga-mode.md`](docs/plugins/rbq-manga-mode.md) |
| `rbq-prompt-presets` | 提示词预设 | 无 | [`plugins/prompt-presets.js`](plugins/prompt-presets.js) | [`docs/plugins/rbq-prompt-presets.md`](docs/plugins/rbq-prompt-presets.md) |
| `rbq-prompt-market` | 提示词预设工坊 | `rbq-prompt-presets` | [`plugins/prompt-market.js`](plugins/prompt-market.js) | [`docs/plugins/rbq-prompt-market.md`](docs/plugins/rbq-prompt-market.md) |
| `rbq-png-metadata` | NAI 图片信息提取器 | 无 | [`plugins/png-metadata-extractor.js`](plugins/png-metadata-extractor.js) | [`docs/plugins/rbq-png-metadata.md`](docs/plugins/rbq-png-metadata.md) |
| `rbq-gallery-sync` | 图库云同步与存储管理 | 无 | [`plugins/server-storage-sync.js`](plugins/server-storage-sync.js) | [`docs/plugins/rbq-gallery-sync.md`](docs/plugins/rbq-gallery-sync.md) |
| `rbq-grok-draw` | Grok 生图插件 | 无 | [`plugins/grok-draw.js`](plugins/grok-draw.js) | [`docs/plugins/rbq-grok-draw.md`](docs/plugins/rbq-grok-draw.md) |
| `rbq-custom-floating-icon` | 摸鱼悬浮球 | 无 | [`plugins/custom-floating-icon.js`](plugins/custom-floating-icon.js) | [`docs/plugins/rbq-custom-floating-icon.md`](docs/plugins/rbq-custom-floating-icon.md) |
| `rbq-fish-tts` | (xh)Fish语音 (Fish Audio TTS) | 无 | [`plugins/fish-tts.js`](plugins/fish-tts.js) | [`docs/plugins/rbq-fish-tts.md`](docs/plugins/rbq-fish-tts.md) |

### 已合入主插件的基础插件（仅旧版核心 `< v0.3.129` 兼容保留）

以下 3 个基础设施插件已从主插件 `v0.3.129` 起原生内置；在 `plugins.json` 中通过 `deprecatedInCore: "0.3.129"` 标记，新版核心会自动隐藏安装入口并跳过重复加载，老用户可在「扩展插件」页安全一键卸载清理，旧版核心用户仍可照常安装更新：

| 插件 ID | 名称 | 内置起始核心版本 | 入口 | 文档 |
|---|---|---|---|---|
| `rbq-multi-char` | NAI 多角色模式 | `0.3.129` | [`plugins/multi-char-composer.js`](plugins/multi-char-composer.js) | [`docs/plugins/rbq-multi-char.md`](docs/plugins/rbq-multi-char.md) |
| `rbq-image-privacy` | 图片隐私模式 | `0.3.129` | [`plugins/image-privacy-mode.js`](plugins/image-privacy-mode.js) | [`docs/plugins/rbq-image-privacy-mode.md`](docs/plugins/rbq-image-privacy-mode.md) |
| `rbq-save-downloads-fix` | 安卓保存修复 | `0.3.129` | [`plugins/save-downloads-fix.js`](plugins/save-downloads-fix.js) | [`docs/plugins/rbq-save-downloads-fix.md`](docs/plugins/rbq-save-downloads-fix.md) |

### 开发者模板（未上架正式商店）

| 模板 ID | 名称 | 入口 | 文档 |
|---|---|---|---|
| `rbq-core-hello` | Hello World 开发者模板 | [`plugins/example-hello.js`](plugins/example-hello.js) | [`docs/plugins/rbq-core-hello.md`](docs/plugins/rbq-core-hello.md) |

---

## 插件加载机制

1. 插件市场读取 [`plugins.json`](plugins.json)（宿主支持 `main` / `main (jsDelivr CDN)` / `beta` / `beta (jsDelivr CDN)` 通道并持久化仓库源地址）。
2. 用户点击安装时，宿主先按 `requires` 拓扑顺序自动连带安装缺失的前置依赖，再下载目标插件脚本并**立即串行持久化**至 `_plugins` 字段（保存完成前离开页面有防丢提醒）。
3. 宿主启动时按 `requires` 依赖拓扑顺序加载所有已启用插件，并自动跳过已被核心内置的旧插件（`BUILTIN_REPLACED_PLUGINS`）。
4. 每个插件在由宿主 `Proxy` 包装的 `scopedRbq` 中运行：通过 `RBQ.on` / `RBQ.ui.addSettingPanel` / `RBQ.ui.registerTestAction` / `RBQ.api.registerMode` / `RBQ.registerCleanup` 注册的资源会自动归属到该插件 ID，在更新或卸载时一键自动回收；同时所有对 `RBQ.api.*` 的跨插件扩展写入均直接透传回共享 `window.RBQ.api`（宿主 `v0.3.128+`）。

```javascript
const runner = new Function('RBQ', 'jQuery', 'toastr', plugin.code);
runner(scopedRbq, $, toastr);
```

插件入口推荐保持为：

```javascript
(function(RBQ, $, toastr) {
  'use strict';
  if (!RBQ) return console.error('[My Plugin] RBQ Core API missing');
  // plugin code here
})(
  (typeof RBQ !== 'undefined' ? RBQ : (window.RBQ || null)),
  (typeof jQuery !== 'undefined' ? jQuery : window.$),
  (typeof toastr !== 'undefined' ? toastr : console)
);
```

---

## `plugins.json` 规范

每个插件条目必须包含基础字段，并可按需声明 `requires` 与 `deprecatedInCore`：

```json
{
  "id": "rbq-your-plugin-id",
  "name": "插件显示名",
  "description": "插件简介",
  "version": "1.0.0",
  "author": "作者名",
  "requires": ["rbq-base-plugin-id"],
  "deprecatedInCore": "0.3.129",
  "main": "plugins/your-plugin.js?v=1.0.0"
}
```

要求：

- `id` 必须稳定，不要随版本变化。
- `version` 使用语义化版本。
- `main` 建议带 `?v=<version>`，用于刷新浏览器和宿主缓存。
- `requires`（可选，`string[]`）：声明依赖的前置插件 ID。宿主 `v0.3.129+` 会按拓扑顺序启动加载、安装时自动连带安装缺失依赖，并在前置插件热更新后自动热重载下游依赖插件。
- `deprecatedInCore`（可选，`string`）：声明该插件从哪个主插件版本起已原生内置。低于该版本的旧核心仍可正常浏览与安装；高于或等于该版本的新核心会自动隐藏安装入口，若本地留有旧版则在插件中心顶部提示一键安全卸载。
- 插件有更新时必须同时修改 `version` 和 `main` 查询参数。
- 新插件必须添加独立文档到 [`docs/plugins/`](docs/plugins/)。

---

## 宿主 API 规范 (RBQ API Reference · v1.2.0)

宿主环境通过全局对象 `window.RBQ` 向所有子插件暴露生命周期拦截器、核心设置、酒馆上下文、卡片与生图管线、画廊查看器、NAI 氛围、IndexedDB 缓存及插件管理接口。

#### 顶层元信息属性

| 属性 | 类型 | 说明 |
|---|---|---|
| `RBQ.version` | `string` | 宿主 API 契约版本（当前 `'1.2.0'`） |
| `RBQ.coreVersion` | `string` | 主插件语义化版本号（如 `'0.3.129'`，v0.3.129+） |
| `RBQ.uiReady` | `boolean` | 宿主控制台、查看器与悬浮球 DOM 是否已挂载完毕（v0.3.129+） |
| `RBQ.builtinFeatures` | `Object` | 核心已内置能力清单，如 `{ saveDownloadsFix: true, multiChar: true, imagePrivacy: true }`（v0.3.129+） |

---

### 1. 生命周期 Hook 与事件总线 (`RBQ.on` / `RBQ.off` / `RBQ.emit`)

插件可通过 `RBQ.on(event, callback)` 监听并拦截生图流程、配置切换、UI 就绪或自定义跨插件事件，也可通过 `RBQ.emit(event, payload, context)` 触发广播。

- **同步 Hook 约束（v0.3.126+）**：`RBQ.emit` 是同步管线。若回调误用 `async` 返回了 `Promise`，宿主会打印告警并忽略该 Promise，保留原 `payload` 防止破坏生图参数。
- **上下文透传（v0.3.110+）**：`RBQ.api.generationContextVersion === 1`，生图 Hook 的第 2 参数 `context` 透传本次出图上下文（`{ prompt, reason, meta, ... }`），杜绝并发出图时的全局状态串扰。

```javascript
// 1. 检查宿主版本与内置能力
console.log('RBQ API:', RBQ.version, 'Core:', RBQ.coreVersion, 'Builtins:', RBQ.builtinFeatures);

// 2. 等待宿主 UI 挂载完成再注入扩展按钮（推荐，取代永久 setInterval 轮询）
const mountMyUi = () => { /* 注入 DOM */ };
RBQ.on('core:ui-ready', mountMyUi);
if (RBQ.uiReady) mountMyUi();

// 3. 拦截 NovelAI V4.5 / V5 请求 Payload（接收第 2 参数 context）
RBQ.on('buildNaiV4Payload', (payload, context) => {
  if (context?.meta?.isolate || context?.meta?.skipPresets) return payload;
  payload.input += ', masterpiece, best quality';
  return payload;
});

// 4. 监听用户切换全局配置预设或绘图模式
RBQ.on('profile:switched', ({ profileId, profile }) => {
  console.log('Active profile changed to:', profile.name);
});
RBQ.on('mode:changed', ({ mode, prevMode }) => {
  console.log(`Draw mode switched: ${prevMode} -> ${mode}`);
});
```

#### 内置生命周期 Hook 事件：
| 事件名称 | 起始版本 | 描述 | 回调参数 | 期望返回值 |
|---|---|---|---|---|
| `core:ui-ready` | `0.3.129` | 宿主控制台、查看器、悬浮球挂载与 `syncUi` 完成后触发 | `{ coreVersion: string }` | 无需返回 |
| `mode:changed` | `0.3.129` | 控制台切换生图模式（`nai`/`comfyui`/插件模式）并保存时触发 | `{ mode: string, prevMode: string }` | 无需返回 |
| `buildNaiV4Payload` | `0.3.x` | 拦截与修改 NAI V4.5 / V5 请求 Payload（支持 `context` 透传） | `(payload: Object, context?: Object)` | 修改后的 `payload` 对象 |
| `buildGeneratePayload` | `0.3.x` | 拦截与修改传统中转、OpenAI 兼容、Free 模式 Payload | `(payload: Object, context?: Object)` | 修改后的 `payload` 对象 |
| `buildComfyUiWorkflow` | `0.3.x` | 拦截与修改 ComfyUI workflow JSON 提词结构 | `(payload: Object, context?: Object)` | 修改后的 `payload` 对象 |
| `profile:switched` | `0.3.x` | 当用户在控制台切换全局配置预设时触发 | `{ profileId: string, profile: Object }` | 无需返回 |

> 另外，大图查看器每次完成渲染时会在 `window` 上派发原生 DOM 事件 `st-scene-trigger:viewer-rendered`（`event.detail` 包含 `{ current, index, items }`）。

*注：数据修改类 Hook 回调必须同步返回修改后的 `payload`，否则请返回原对象（不要返回 `Promise`）。*

---

### 2. 设置读写、隐私展示与全局预设 API (`Global Profiles & Settings`)

```javascript
// 1. 读取与保存基础设置
const settings = RBQ.api.getSettings();
settings._myPlugin = settings._myPlugin || {};
settings._myPlugin.enabled = true;
RBQ.api.saveSettings();           // 防抖保存（适合常规输入）
await RBQ.api.saveSettingsNow();  // 立即串行保存并在写入服务器后 resolve（适合关键数据/插件状态，v0.3.123+）

// 2. 读写内置图片隐私展示模式（v0.3.129+）
const curPrivacy = RBQ.api.getImagePrivacyMode(); // 'normal' | 'gallery' | 'collapse' | 'spoiler'
RBQ.api.setImagePrivacyMode('spoiler');

// 3. 全局预设 (Global Profiles) 管理
const gp = RBQ.api.getGlobalProfiles(); // { activeProfileId, profiles: [...] }
const active = RBQ.api.getActiveGlobalProfile(); // 当前生效预设对象 { id, name, data, ... }

// 切换到指定预设（自动应用数据并重绘界面）
RBQ.api.switchGlobalProfile(targetProfileId);

// 保存当前面板配置到当前活动预设
RBQ.api.saveCurrentGlobalProfile(true); // true 代表弹出 toastr 成功提示

// 新建一个全局预设
RBQ.api.createNewGlobalProfile('小说沉浸绘图预设');
```

- `RBQ.api.getSettings()`：读取宿主设置对象（直接引用）。建议插件数据存放在 `_pluginKey` 下以防命名污染。
- `RBQ.api.saveSettings()`：触发宿主防抖存储（`saveSettingsDebounced`）。
- `RBQ.api.saveSettingsNow()`：立即将设置串行写入酒馆服务端，待 `SETTINGS_UPDATED` 确认落盘后 `resolve`，避免用户快速刷新丢失关键改动（v0.3.123+）。
- `RBQ.api.getImagePrivacyMode()` / `RBQ.api.setImagePrivacyMode(mode)`：读取或切换内置图片展示形态（`'normal'` 标准直出 / `'gallery'` 纯净画廊 / `'collapse'` 折叠 / `'spoiler'` 剧透遮罩，v0.3.129+）。
- `RBQ.api.getGlobalProfiles()`：获取所有已保存预设列表及当前活动的预设 ID。
- `RBQ.api.getActiveGlobalProfile()`：返回当前生效的活动预设元数据及快照。
- `RBQ.api.switchGlobalProfile(id)`：切换至目标预设，自动重载配置并广播 `profile:switched` 事件。
- `RBQ.api.saveCurrentGlobalProfile(notify = true)`：将当前配置项快照存入活动预设。
- `RBQ.api.createNewGlobalProfile(name)`：以当前配置为底稿创建新预设。

---

### 3. NAI 氛围与参考图控制 API (`NAI Vibe & Reference`)

用于与 NovelAI V4 的 Director Tools（Vibe Transfer 氛围参考图）深度联动，支持提示词预设、角色立绘或差分插件动态注入参考图。

```javascript
// 读取当前已挂载的 Vibe 列表副本
const vibes = RBQ.api.getNaiVibes();
// 每个 vibe 项格式: { id, name, tensor, b64, information_extracted, strength }

// 动态写入新的氛围参考图（支持最多 6 个）
RBQ.api.setNaiVibes([
  {
    id: 'vibe-1',
    name: '水彩画风',
    b64: 'data:image/png;base64,...',
    information_extracted: 1.0,
    strength: 0.7
  }
], { source: 'my-plugin' });

// 刷新控制台中的 Vibe 网格与卡片展示
RBQ.api.refreshNaiVibeUi();
```

- `RBQ.api.getNaiVibes()`：返回当前启用的 NAI Vibe 氛围图克隆数组。
- `RBQ.api.setNaiVibes(items, options)`：写入新的 Vibe 列表（自动校验规范化、自动清除旧 Precise Refs、自动保存并重绘 UI）。
- `RBQ.api.refreshNaiVibeUi()`：重新渲染控制面板 NAI 高级设置中的甲板卡片。

---

### 4. 跨平台工具与多媒体判定 API (`RBQ.utils` & `RBQ.api`)

宿主 `0.3.103+` 与 `0.3.108+` 向插件全面开放了高可靠剪贴板工具与统一多媒体/视频检测接口：

```javascript
// 1. 跨平台高可靠复制到剪贴板
const success = await RBQ.utils.copyToClipboard('1girl, solo, masterpiece');
// 亦可调用 RBQ.api.copyToClipboard(...)

// 2. 检测 URL 是否为视频格式（.mp4, .webm, .mov, .mkv, data:video/ 等）
const isVid = RBQ.utils.isVideoUrl('https://example.com/output.mp4');
// 或检测包含查询参数的链接：isVideoUrl('http://127.0.0.1:8188/view?filename=v_01.webm')

// 3. 智能检测条目或对象是否为视频媒体
const isMediaVideo = RBQ.utils.isVideoMedia(historyItem);
// 支持传入包含 { mediaType: 'video' } 或 { format: 'video/mp4' } 的结果对象或 URL

// 4. 安全 HTML 转义工具
const safeText = RBQ.utils.escapeHtml('<script>alert(1)</script>');

// 5. NovelAI 权重语法防穿透清洗（v0.3.115+）
const safeNaiPrompt = RBQ.utils.sanitizeNaiWeightSyntax('0.6::artist:foo1910::');
// => '0.6::artist:foo1910 ::'（防止尾部数字紧贴 :: 触发异常权重解析）
```

- `RBQ.utils.copyToClipboard(text)` / `RBQ.api.copyToClipboard(text)`：跨平台异步剪贴板工具。优先使用 Clipboard API；在 HTTP 局域网访问（如 `192.168.x.x:8000`）、Termux、移动端或非安全上下文下全自动平滑降级至选区沙盒（`document.execCommand('copy')`），返回 `Promise<boolean>`。
- `RBQ.utils.isVideoUrl(url)` / `RBQ.api.isVideoUrl(url)`：严格判断 URL 是否指向视频流或视频文件（支持 `.mp4`, `.webm`, `.mov`, `.mkv`, `.m4v`, `.ogv`, `data:video/*` 及 ComfyUI `filename=xxx.mp4` 查询参数）。
- `RBQ.utils.isVideoMedia(urlOrItem)` / `RBQ.api.isVideoMedia(urlOrItem)`：智能判定目标条目是否为视频媒体。支持传入 URL 字符串、包含 `mediaType: 'video'` 的结果对象、MIME `format` 对象或图片/视频条目。
- `RBQ.utils.escapeHtml(str)`：安全 HTML 转义工具，杜绝 XSS 注入。
- `RBQ.utils.sanitizeNaiWeightSyntax(prompt)`：自动为紧贴 `::` 的末尾数字插入防穿透空格，避免 NAI 权重块解析崩图（v0.3.115+）。

---

### 5. 画廊与全屏大图/大视频查看器 API (`Viewer & Gallery`)

宿主内置了全功能大图/大视频查看器（支持全屏查看、双栏分镜对比、缩略图切换与无损下载，原生支持图片与动态视频）。

```javascript
// 1. 程序化呼出全屏查看器（支持定位到指定图片或视频，支持历史联动）
await RBQ.api.openImageViewer(prompt, currentUrl, {
  messageId: 12,
  cacheId: 'cache-abc',
  fromHistory: true // true 时载入当前图库筛选的所有历史，支持左右滑动手势切图
});

// 2. 获取查看器当前运行状态
const viewerState = RBQ.api.getViewerState();
// { open: boolean, index: number, items: Array, prompt: string, modalWasOpen: boolean }

// 3. 确保历史条目具备可展示的 Display URL（支持自动从 IndexedDB 提取缓存或 Blob）
const displayUrl = await RBQ.api.ensureHistoryItemDisplayUrl(historyItem, { preferOriginal: true });

// 4. 动态热更新查看器中当前激活的条目（用于微调重绘或二次修改）
RBQ.api.updateViewerCurrentItem({
  url: 'https://...',
  displayUrl: 'blob:...',
  thumbnailUrl: 'blob:...',
  cacheId: 'cache-abc'
}, 'updated new prompt tags');
```

- `RBQ.api.openImageViewer(prompt, currentUrl, meta)`：程序化唤起全屏大图/大视频查看器。
  - `prompt`：提示词文本（可选）；
  - `currentUrl`：当前要激活的图片或视频链接/Blob（可选）；
  - `meta.fromHistory`：若为 `true`，载入当前图库筛选列表，支持切图与缩略图联动；
  - `meta.messageId`：指定消息楼层范围；
  - `meta.cacheId`：指定精确缓存记录 ID。
  - *特性*：原生适配图片与 `<video>`，支持双指捏合缩放/滚轮光标定点缩放、抓手拖拽平移、下滑退出渐隐，视频查看时关闭自动暂停并卸载音视频资源，下载按钮自动以 `.png` / `.mp4` 命名。
- `RBQ.api.getViewerState()`：获取查看器全局状态对象。
- `RBQ.api.ensureHistoryItemDisplayUrl(item, options)`：异步解析图片或视频真实地址，自动处理 IndexedDB 缓存还原。
- `RBQ.api.updateViewerCurrentItem(imageResult, updatedPrompt)`：在画廊开启时动态刷新当前展示内容。

---

### 6. 本地缓存与媒体导出 API (`Cache & Storage`)

RBQ 默认将所有生图与视频结果缓存在本地 IndexedDB（`st-scene-trigger-image-cache`），支持跨会话秒级还原与脱机访问。

```javascript
// 1. 读取当前本地媒体缓存占用
const { totalBytes, count } = await RBQ.api.getImageCacheUsage();
console.log(`当前共缓存 ${count} 个媒体，占用 ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);

// 2. 从本地缓存中读取特定记录（包含 blob、mediaType、prompt、createdAt 等）
const record = await RBQ.api.getCachedImageRecord(cacheId);

// 3. 将外部媒体 Blob 写入本地缓存
const newCacheId = await RBQ.api.saveImageBlobToCache(historyItem, blob);

// 4. 清空全部本地图像/视频缓存
await RBQ.api.clearImageCache();

// 5. 清理指定天数之前的过期本地缓存
await RBQ.api.clearCacheOlderThanDays(7);

// 6. 将当前聊天的全部历史生成图片与视频打包为 ZIP 导出下载（自动分配 .png/.mp4 语义化扩展名与 manifest.json）
await RBQ.api.exportChatImagesZip();

// 7. 重新统计并更新控制台界面的缓存占用文字
RBQ.api.updateCacheUsageUi();
```

- `RBQ.api.getImageCacheUsage()`：获取 IndexedDB 缓存占用字节数与条目数。
- `RBQ.api.getCachedImageRecord(cacheId)`：按 ID 读取单条缓存记录详情与 Blob。
- `RBQ.api.saveImageBlobToCache(item, blob)`：持久化媒体 Blob 并返回 cacheId。
- `RBQ.api.clearImageCache()`：清空 IndexedDB 缓存数据库。
- `RBQ.api.clearCacheOlderThanDays(days)`：清理过期媒体缓存。
- `RBQ.api.exportChatImagesZip()`：一键将当前会话历史生成媒体打包下载（自动兼容视频与图片）。

---

### 7. 酒馆原生事件总线桥接 (`EventBus Bridge`)

插件无需从全局作用域或复杂 DOM 中摸索 SillyTavern 事件，宿主直接桥接导出官方事件接口。

```javascript
const { eventSource, event_types } = RBQ.api;

// 监听酒馆消息接收
eventSource.on(event_types.MESSAGE_RECEIVED, (messageId) => {
  console.log('New message received:', messageId);
});

// 监听当前聊天会话切换
eventSource.on(event_types.CHAT_CHANGED, () => {
  console.log('Chat session changed');
});
```

---

### 8. 动态设置面板注册 (`RBQ.ui.addSettingPanel`)

宿主 `0.3.20+` 支持插件在控制面板中动态注册专属 Tab 页，杜绝暴力篡改 DOM。

```javascript
RBQ.ui.addSettingPanel(id, title, renderHtmlFn);
```

- `id`：面板唯一 ID（如 `'inspector'`），将作为 `data-kite-tab` 和 `data-kite-panel` 属性。
- `title`：导航按钮文字，支持带图标的 HTML，例如 `'<i class="fa-solid fa-wand-magic-sparkles"></i><span>智能生图</span>'`。
- `renderHtmlFn`：面板渲染函数，返回 HTML 字符串或已绑定事件的 `HTMLElement`。宿主在面板开启或初次加载时会自动挂载。

---

### 9. 自定义生图模式注册 (`RBQ.api.registerMode`)

```javascript
RBQ.api.registerMode('my-mode', {
  title: 'My Mode',
  accent: 'custom',
  // 可选：声明后，宿主设置面板将自动隐藏默认常规参数，并动态渲染该数组中定义的控件
  settingsFields: [
    {
      id: 'st-scene-trigger-my-select',
      key: 'mySelectKey',
      label: '选择选项',
      type: 'select',
      default: 'val1',
      options: [
        { value: 'val1', text: '选项一' },
        { value: 'val2', text: '选项二' }
      ]
    },
    {
      id: 'st-scene-trigger-my-number',
      key: 'myNumberKey',
      label: '数值设置',
      type: 'number',
      default: 10,
      min: 1,
      max: 100,
      step: 1
    },
    {
      id: 'st-scene-trigger-my-checkbox',
      key: 'myCheckboxKey',
      label: '启用功能',
      type: 'checkbox',
      default: false
    },
    {
      id: 'st-scene-trigger-my-text',
      key: 'myTextKey',
      label: '文本输入',
      type: 'text',
      default: '',
      placeholder: '请输入...'
    }
  ]
}, async ({ prompt, settings, connection, image, onProgress }) => {
  onProgress?.('正在请求自定义后端...');
  // settings 中可以直接读取声明的字段，如 settings.mySelectKey, settings.myNumberKey
  return { url: 'https://example.com/image.png' };
});
```

- `id`：模式唯一标识。
- `meta`：模式元数据（`title`, `accent`, `settingsFields` 等）。
- `generateFn`：异步生成实现，接收 `{ prompt, settings, connection, image, onProgress }`，返回 `{ url }` 或 `{ blob }`。

---

### 10. 消息读取、流式守卫与正文卡片 API

专为非侵入式智能分镜、提词卡片、自动化工作流设计：

```javascript
// 1. 读取楼层消息与容器
const ctx = RBQ.api.getContext();
const message = RBQ.api.getMessage(messageId);
const recent = RBQ.api.getRecentMessages(messageId, 5); // 返回 { id, is_user, name, mes }[]
const messageElement = RBQ.api.getMessageElement(messageId);
const textContainer = RBQ.api.getMessageTextContainer(messageId);

// 2. 检测当前是否处于流式生成或思考阶段（防重复渲染与频繁 DOM 抖动）
if (RBQ.api.isStreamingActive()) {
  return; // 思考中或流式输出中暂缓挂载卡片
}

// 3. 从文本中提取分镜提示词（支持 [img: ...], [scene: ...] 等）
const extracted = RBQ.api.extractPrompts(message.mes);

// 4. 创建 RBQ 原生内联生图卡片
const wrapper = RBQ.api.createPromptCard({
  messageId,
  prompt: '1girl, cinematic lighting, rain',
  raw: '[draw: 雨中女孩]',
  id: 'sdt-seg:12345',
  label: '窗边回眸'
});

// 将卡片挂载到正文中
RBQ.api.getMessageTextContainer(messageId)?.append(wrapper);

// 5. 判断并执行自动生图或手动渲染（支持取消信号、结构化进度与纯净隔离模式）
if (RBQ.api.shouldAutoGenerate()) {
  const controller = new AbortController();
  const result = await RBQ.api.generateImage(
    prompt,
    'my-plugin',
    {
      messageId,
      // isolate: true, // v0.3.116+ 纯净隔离生图：跳过本地前后缀、预设与 Vibe/精准参考图（适合工坊试炼/测串）
    },
    (status) => {
      console.log('Progress:', status);
    },
    {
      signal: controller.signal, // v0.3.124+ 取消后抛出 AbortError (err.code === 'aborted')
      structuredProgress: false, // v0.3.124+ 设为 true 时 onProgress 接收结构化进度对象
    }
  );
  // 渲染结果到卡片（自动识别图片与视频，自动支持内置隐私展示模式与全屏画廊查看）
  RBQ.api.renderInlineGeneratedImage(wrapper, result);
}
```

- `RBQ.api.getContext()`：返回酒馆上下文。
- `RBQ.api.getMessage(messageId)`：读取指定楼层消息。
- `RBQ.api.getRecentMessages(messageId, count)`：读取指定消息前后的上下文楼层。
- `RBQ.api.isStreamingActive()`：实时探查当前是否处于模型流式生成或思考推理阶段。
- `RBQ.api.extractPrompts(text)`：调用宿主提取器解析文本中的提示词标签。
- `RBQ.api.createPromptCard(options)`：创建符合宿主规范的 `.st-scene-trigger-inline-wrap` 节点。
- `RBQ.api.shouldAutoGenerate()`：获取宿主“自动生图”开关状态。
- `RBQ.api.generateImage(prompt, reason, meta, onProgress, options)`：调用宿主当前激活的生图渠道发起出图。
  - `meta.messageId`：绑定聊天楼层（不传或传 `null` 则不会误挂到聊天楼层 extra，适合测试/工坊/快捷生图）；
  - `meta.isolate` / `meta.skipPresets`：v0.3.116+ 纯净隔离模式，旁路本地前后缀、画师预设与参考图；
  - `options.signal`：v0.3.124+ `AbortSignal`，取消时拒绝并带有 `err.code = 'aborted'`；
  - `options.structuredProgress`：v0.3.124+ 启用结构化进度对象（含排队位置、阶段状态等）；
  - 返回对象包含 `{ url, displayUrl, cacheId, prompt, seed, durationMs, ... }`，失败错误附加 `err.code` / `err.status`。
- `RBQ.api.renderInlineGeneratedImage(wrapper, result)`：将生图或视频结果平滑原地插入卡片（自动兼容内置隐私展示模式、全屏画廊查看与视频播放控件）。

---

### 11. 聊天文件背包持久化 API (`Chat-Level Persistence`)

宿主 `0.3.51+` 支持直接读写当前消息的背包拓展字段（`message.extra`）并提供防抖存盘。存储在 `message.extra` 中的数据随酒馆服务端 `.jsonl` 聊天记录自动保存与跨端流转，换浏览器或换设备永久不丢，且不会膨胀浏览器全局 `localStorage` 设置。

```javascript
// 1. 将插件私有数据写入指定消息背包并自动防抖存盘
RBQ.api.setMessageExtra(messageId, 'rbq_my_plugin', {
  status: 'completed',
  tags: '1girl, smile',
  timestamp: Date.now()
});

// 2. 读取指定消息背包中的私有数据（不存在时返回 null）
const data = RBQ.api.getMessageExtra(messageId, 'rbq_my_plugin');

// 3. 手动触发酒馆当前聊天记录的防抖存盘或立即存盘
RBQ.api.saveChatDebounced();
RBQ.api.saveChat();
```

- `RBQ.api.setMessageExtra(messageId, key, data)`：将数据存入 `message.extra[key]` 并自动触发 `saveChatDebounced`。
- `RBQ.api.getMessageExtra(messageId, key)`：安全读取 `message.extra[key]`。若未提供 key，则返回整个 `message.extra` 对象。
- `RBQ.api.saveChatDebounced()`：触发 SillyTavern 官方聊天文件的防抖存盘。
- `RBQ.api.saveChat()`：立即将聊天数据刷盘。

---

### 12. 安全网络请求与 CSRF 鉴权头 API (`Security & CSRF Headers`)

宿主 `0.3.72+` 导出了与酒馆服务端通信的鉴权标头生成接口，供插件与酒馆后端 API 安全交互：

```javascript
// 1. 获取包含 CSRF Token 和酒馆鉴权信息的 Headers 对象
const headers = RBQ.api.getStRequestHeaders();
// 亦可传入自定义头选项: RBQ.api.getStRequestHeaders({ 'Content-Type': 'application/json' })

// 2. 发起安全请求
const response = await fetch('/api/plugins/my-endpoint', {
  method: 'POST',
  headers,
  body: JSON.stringify({ data: 'hello' })
});
```

- `RBQ.api.getStRequestHeaders(options)` / `RBQ.api.getRequestHeaders(options)`：获取与 SillyTavern 服务端通信所必需的安全请求头（包括 CSRF 令牌等），防止请求被酒馆安全过滤器拦截。

---

### 13. 测试面板通用动作扩展 API (`RBQ.ui.registerTestAction`)

宿主 `0.3.102+` 支持插件在控制台「生成测试」面板中注册自定义动作按钮（如「智能测试生成」、「仅分析审查 Tag」、「一键翻译提词」等），实现业务逻辑与宿主底座的彻底解耦。

```javascript
// 注册测试面板动作按钮
RBQ.ui.registerTestAction({
  id: 'my-smart-test',                            // 动作唯一 ID
  label: '智能测试生成',                           // 按钮展示文字
  icon: 'fa-solid fa-wand-magic-sparkles',        // FontAwesome 图标类名（可选）
  priority: 10,                                   // 排序权重（数值越大越靠前，默认 0）
  className: 'my-custom-test-btn',                // 自定义 CSS 类名（可选）
  style: 'background: rgba(100,180,255,0.12); border: 1px solid rgba(100,180,255,0.3); font-weight: 600;', // 自定义样式（可选）
  condition: () => true,                          // 显隐判断函数（可选，返回 false 时不渲染）
  onClick: async ({ prompt, getPrompt, setPrompt, setResult, renderResultImage, setLoading, toastr, RBQ }) => {
    const input = (getPrompt?.() || prompt || '').trim();
    if (!input) {
      toastr.warning('请先输入测试提示词');
      return;
    }

    try {
      setLoading(true, '<i class="fa-solid fa-spinner fa-spin"></i> 处理中...');
      setResult('<span style="color: var(--linear-text-muted); font-size: 14px;"><i class="fa-solid fa-spinner fa-spin"></i> 正在调用模型分析...</span>');

      // 执行插件自身业务（如 Tagger 分析、提示词提炼等）
      const finalPrompt = await myAnalyzeFunction(input);

      // 调用宿主生图 API 发起出图
      const result = await RBQ.api.generateImage(finalPrompt, 'my-test');
      toastr.success('生成完成');

      // 使用宿主标准预览卡片展示结果（自动支持图片与带全屏查看按钮的视频播放器）
      renderResultImage(result, finalPrompt);
    } catch (err) {
      toastr.error(err.message || String(err));
      setResult(`<span style="color: #e05252; font-size: 14px;">错误: ${err.message}</span>`);
    } finally {
      setLoading(false);
    }
  }
});

// 在插件清理钩子中注销动作
RBQ.ui.unregisterTestAction('my-smart-test');
```

#### 回调上下文 `context` 字段详解：
- `prompt: string`：当前测试输入框中的纯文本。
- `getPrompt(): string`：实时获取测试输入框中的文本。
- `setPrompt(value: string)`：修改/回填测试输入框内容并分发 input 事件。
- `setResult(htmlOrElement: string | HTMLElement)`：将 HTML 字符串或 DOM 元素渲染到测试结果容器中。
- `renderResultImage(result: Object, prompt?: string)`：以宿主官方标准带阴影与圆角的格式渲染生成的图片，并自动挂载点击进入大图查看器的事件。
- `setLoading(loading: boolean, loadingHtml?: string)`：切换按钮的 loading 状态与文案，避免重复触发。
- `button: HTMLButtonElement`：当前触发的按钮原生 DOM 元素。
- `event: MouseEvent`：点击事件原生对象。
- `toastr: Object`：酒馆 toastr 提示对象。
- `RBQ: Object`：全局 RBQ 实例。

#### 宿主辅助 API：
- `RBQ.ui.getTestPrompt()`：获取测试输入框内容。
- `RBQ.ui.setTestPrompt(text)`：设置测试输入框内容。
- `RBQ.ui.setTestResult(htmlOrElement)`：直接设置测试结果区域内容。
- `RBQ.ui.getTestResultContainer()`：获取测试结果 DOM 容器（`#st-scene-trigger-test-result`）。
- `RBQ.ui.renderTestResultImage(result, prompt)`：以标准规范渲染生成结果图片。

---

### 14. 插件生命周期、热插拔守卫与插件管理 API (`Lifecycle & Plugin Management`)

宿主 `0.3.126+` / `0.3.128+` / `0.3.129+` 提供完整的插件作用域资源自动追踪、热卸载与程序化插件管理接口：

#### 宿主生命周期与清理 API

- `RBQ.registerCleanup(pluginId, cleanupFn)`（兼容别名 `RBQ.registerPluginCleanup`，作用域内也可直接传单参数 `RBQ.registerCleanup(cleanupFn)`）：向宿主注册卸载/热重载时的清理函数。
- `RBQ.cleanupPlugin(pluginId)`：触发指定插件的清理函数，并自动回收该插件通过 `RBQ.on`、`RBQ.ui.addSettingPanel`、`RBQ.ui.registerTestAction`、`RBQ.api.registerMode` 注册的全部资源。
- `RBQ.off(event, callback)`：解绑通过 `RBQ.on` 注册的事件总线监听器。
- `RBQ.ui.removeSettingPanel(panelId)`：安全注销并移除动态设置标签页与面板 DOM。
- `RBQ.ui.unregisterTestAction(actionId)`：安全注销并移除测试面板中的自定义动作按钮。
- `RBQ.api.unregisterMode(modeId)`：安全注销并移除自定义生图模式。

#### 插件管理与能力探查 API (`v0.3.129+`)

```javascript
// 1. 探查核心版本、内置特性与插件安装状态
const coreVer = RBQ.api.getCoreVersion();                    // e.g. '0.3.129'
const hasManga = RBQ.api.isPluginInstalled('rbq-manga-mode'); // boolean
const isBuiltin = RBQ.api.isBuiltinFeature('rbq-multi-char'); // true
const installedMap = RBQ.api.getInstalledPlugins();           // 浅拷贝副本

// 2. 程序化安装插件（自动连带安装 plugins.json 中声明的 requires 前置依赖）
if (!hasManga) {
  await RBQ.api.installPluginById('rbq-manga-mode');
}

// 3. 程序化卸载插件（先执行 cleanupPlugin 再持久化移除）
await RBQ.api.uninstallPluginById('rbq-my-temp-plugin');

// 4. 触发已启用插件的安全热更新（仅升级更高版本，绝不将 beta 降级为 main，也不会重开已禁用插件）
const updatedCount = await RBQ.api.autoUpdatePlugins();
```

#### 跨插件协作约定 (`RBQ.api` Proxy 透传)

从主插件 `v0.3.128` 起，传入插件的 `RBQ` 与 `RBQ.api` 均采用 `Proxy` 透明作用域代理：
- 对 `RBQ.api.mySharedProtocol = ...` 的写入与删除会直接作用在共享的 `window.RBQ.api` 上，所有子插件立即可见；
- 若插件依赖另一个插件提供的协议（如 `rbq-manga-mode` 依赖 `rbq-smart-draw-trigger`），务必在 `plugins.json` 中声明 `"requires": ["rbq-smart-draw-trigger"]`，宿主启动时会按拓扑顺序保证前置插件先于当前插件执行。

#### 子插件标准热插拔模板范式 (Best Practice)

```javascript
(function(RBQ, $, toastr) {
  'use strict';
  if (!RBQ) return console.error('[My Plugin] RBQ Core API missing');

  const PLUGIN_ID = 'rbq-my-plugin';

  // 1. 顶部防热更新重复加载守卫：清理上一实例
  if (typeof window.__rbqMyPluginCleanup === 'function') {
    try { window.__rbqMyPluginCleanup(); } catch (e) { console.warn(e); }
  }

  // 2. 推荐通过 core:ui-ready 挂载 UI，避免永久 setInterval 轮询和 document.body 全局观察
  function mountUi() {
    if (document.getElementById('rbq-my-plugin-root')) return;
    // 在控制台或面板中挂载元素...
  }
  const onUiReady = () => mountUi();
  RBQ.on('core:ui-ready', onUiReady);
  if (RBQ.uiReady) mountUi();

  // 3. 监听生图 Hook（必须同步返回 payload，切勿使用 async）
  const onBuildNai = (payload, context) => {
    if (context?.meta?.isolate) return payload;
    return payload;
  };
  RBQ.on('buildNaiV4Payload', onBuildNai);

  // 4. 编写完整清理函数
  function cleanupInstance() {
    RBQ.off?.('core:ui-ready', onUiReady);
    RBQ.off?.('buildNaiV4Payload', onBuildNai);
    document.querySelectorAll('[id^="rbq-my-plugin-"]').forEach(el => el.remove());
    RBQ.ui?.removeSettingPanel?.('my-plugin-tab');
  }

  // 5. 注册热重载与卸载清理钩子
  window.__rbqMyPluginCleanup = cleanupInstance;
  RBQ.registerCleanup?.(PLUGIN_ID, cleanupInstance);
})(
  (typeof RBQ !== 'undefined' ? RBQ : (window.RBQ || null)),
  (typeof jQuery !== 'undefined' ? jQuery : window.$),
  (typeof toastr !== 'undefined' ? toastr : console)
);
```

---

## 插件开发规范

### 命名

- 插件 ID 使用 `rbq-` 前缀，例如 `rbq-smart-draw-trigger`。
- 私有设置字段使用 `_` 前缀，例如 `_smartDrawTrigger`。
- DOM ID / class 建议带插件短前缀，避免和宿主或其他插件冲突。

### UI 注入

- 优先注入 RBQ 设置面板中的现有区域，例如 `[data-kite-panel="prompt"]` 或 `[data-kite-panel="plugins"]`。
- 不要覆盖宿主原有 DOM。
- 所有事件监听要尽量局部绑定，避免全局误伤。

### 安全

- 动态 HTML 必须转义，或使用 `textContent`。
- 外部 API Key 应保存在宿主设置里，不应写死在插件源码。
- 网络请求应捕获错误并通过 `toastr` 提示。

### 缓存和去重

- 对消息扫描类插件，必须用 `messageId + messageHash + mode` 做去重。
- 避免刷新、滑动、消息更新时重复请求 API 或重复生图。
- 缓存建议限制数量，避免无限增长。

### 生命周期与清理守卫

- 绝不允许留下孤儿定时器（`setInterval` / `setTimeout`）与无限制的全局 `MutationObserver`。
- 如果插件挂载了 `document.body` 级监听或定时器，必须提供 `cleanupInstance` 并调用 `RBQ.registerCleanup(PLUGIN_ID, cleanup)`。
- 文件顶部建议实现 `window.__rbq<PluginName>Cleanup()` 自清理，保证热更新时旧实例被完整销毁。
- 若对宿主核心函数进行了猴子补丁（Monkey Patch），必须在清理时精准还原原始函数指针。

### 发布

发布或更新插件时需要：

1. 修改插件源码。
2. 更新独立插件文档。
3. 更新 [`plugins.json`](plugins.json) 中该插件的 `version`。
4. 同步更新 `main` 查询参数，例如 `?v=1.0.1`。
5. 执行语法检查：

```bash
node --check plugins/your-plugin.js
python3 -m json.tool plugins.json >/dev/null
```

6. 提交并推送仓库。

---

## 本地调试

可以在本仓库目录运行本地静态服务器：

```bash
python3 -m http.server 8000
```

然后在 RBQ 扩展控制台的插件仓库源地址中填写：

```text
http://127.0.0.1:8000/plugins.json
```

这样每次修改插件后，只需要刷新插件市场并重新安装/更新插件即可测试。
