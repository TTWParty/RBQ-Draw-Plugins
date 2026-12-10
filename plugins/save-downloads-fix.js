/**
 * 安卓保存修复 (Save Downloads Fix)
 *
 * 修复 TauriTavern 安卓端报「Error invoking saveFileToDownloads: Java exception was raised
 * during method invocation」导致图片/文件无法保存到下载目录的问题。
 *
 * 背景:TauriTavern 安卓端会把所有 <a download> 保存请求劫持到原生桥 saveFileToDownloads,
 * 该 Kotlin 方法内部任一校验失败(暂存文件不存在/路径越界/文件名含路径分隔符/
 * MediaStore 写入失败等)都会以 Chromium 的通用报错抛出,JS 侧看不到具体原因。
 *
 * 本插件在不动主程序与主插件的前提下,从子插件层接管保存流程:
 *   1. 包一层原生桥:调用前自动修正非法文件名,失败时自动用 ASCII 文件名重试;
 *   2. 接管 <a download> 点击(合成 click 与真实点击两条路),自己走完整保存链:
 *      原生直存(原名) → 原生直存(ASCII 名) → 系统另存为(SAF 文档选择器)兜底;
 *   3. 每一步尝试都写入控制台日志,并在 window.__RBQ_SAVE_FIX__.diag 里留档,
 *      方便定位到底是哪一层校验炸了。
 *
 * 桌面端 / 网页端 / iOS 环境下本插件完全静默,不改变任何行为。
 *
 * 兼容:RBQ 子插件加载器以 new Function("RBQ","jQuery","toastr", code) 执行本文件。
 */
(function (RBQ, $, toastr) {
    if (!RBQ) return console.error('安卓保存修复: RBQ Core API 缺失!');
    if (RBQ?.builtinFeatures?.saveDownloadsFix || (typeof window !== 'undefined' && window.__RBQ_SAVE_FIX__?.builtin)) {
        console.info('[RBQ SaveFix] 主插件已内置安卓保存修复，旧子插件自动跳过（可在扩展插件页安全卸载）。');
        return;
    }

    const TAG = '[RBQ SaveFix]';
    const PLUGIN_VERSION = '1.0.3';
    const BRIDGE_NAME = 'TauriTavernAndroidPublicDownloadBridge';
    const STAGING_ROOT_NAME = 'tauritavern-export-staging';
    const PICKER_RECEIVER = '__TAURITAVERN_PUBLIC_DOWNLOAD_PICKER__';
    const SAF_TIMEOUT_MS = 180000; // 系统另存为窗口最长等待 3 分钟
    const FS_CHUNK_BYTES = 4 * 1024 * 1024; // 与主程序 file-export.js 保持一致的分片大小

    // ---------------------------------------------------------------- 运行环境

    function getTauri() {
        const t = (typeof window !== 'undefined' && window.__TAURI__) || null;
        return (t && t.core && typeof t.core.invoke === 'function') ? t : null;
    }

    function getBridge() {
        return (typeof window !== 'undefined' && window[BRIDGE_NAME]) || null;
    }

    function isAndroidRuntime() {
        return typeof navigator !== 'undefined' && /android/i.test(String(navigator.userAgent || ''));
    }

    // 需要安卓 UA + 原生保存桥 + Tauri(path/fs 可用) 三者齐备才接管
    function supported() {
        if (!isAndroidRuntime()) return false;
        const bridge = getBridge();
        if (!bridge || typeof bridge.saveFileToDownloads !== 'function') return false;
        const t = getTauri();
        if (!t || !t.path) return false;
        return typeof t.path.appCacheDir === 'function' || typeof t.path.tempDir === 'function';
    }

    if (!supported()) {
        console.info(`${TAG} 非 Android/Tauri 环境(或缺原生保存桥),插件保持静默。`);
        return;
    }

    // ------------------------------------------------------------ 诊断留档

    const diagState = {
        version: PLUGIN_VERSION,
        installedAt: new Date().toISOString(),
        lastSaved: null,
        attempts: [],
    };
    window.__RBQ_SAVE_FIX__ = {
        version: PLUGIN_VERSION,
        diag: diagState,
        // 手动兜底入口: window.__RBQ_SAVE_FIX__.saveBlob(blob, '文件名.png')
        saveBlob: null,
    };

    function msgOf(error) {
        if (!error) return '未知错误';
        if (typeof error === 'string') return error;
        if (error.message) return error.message;
        return String(error);
    }

    function extFromMime(mime) {
        const t = String(mime || '');
        if (/png/i.test(t)) return 'png';
        if (/jpe?g/i.test(t)) return 'jpg';
        if (/webp/i.test(t)) return 'webp';
        if (/gif/i.test(t)) return 'gif';
        if (/mp4/i.test(t)) return 'mp4';
        if (/webm/i.test(t)) return 'webm';
        if (/quicktime|mov/i.test(t)) return 'mov';
        if (/zip/i.test(t)) return 'zip';
        if (/json/i.test(t)) return 'json';
        return 'bin';
    }

    // 与主程序 file-export.js 相同的文件名清洗规则
    const INVALID_FILENAME_CHARS = /[\\/:*?"<>|]+/g;
    const TRAILING_DOTS_OR_SPACES = /[. ]+$/g;
    // 安卓 MediaStore 对同名文件仅有 32 次自动编号上限，超过即报 Failed to build unique file；遇到泛用名直接换成唯一时间戳名
    const GENERIC_FILENAME_RE = /^(?:download|image|photo|video|file|blob|untitled)(?:\s*\(\d+\))?(?:\.[a-z0-9]{1,10})?$/i;

    function sanitizeName(value) {
        const raw = String(value || '').trim();
        const candidate = raw.replace(INVALID_FILENAME_CHARS, '_').replace(TRAILING_DOTS_OR_SPACES, '').trim();
        return candidate || `rbq-draw-${Date.now()}`;
    }

    // 纯 ASCII 兜底名,规避部分 ROM 对非 ASCII 文件名写入 MediaStore 的兼容问题
    function asciiName(mime) {
        return `rbq-draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${extFromMime(mime)}`;
    }

    function ensureUniqueDownloadName(rawFileName, mime) {
        const trimmed = String(rawFileName || '').trim();
        if (!trimmed || GENERIC_FILENAME_RE.test(trimmed)) return asciiName(mime);
        let name = sanitizeName(trimmed);
        if (GENERIC_FILENAME_RE.test(name)) return asciiName(mime);
        if (!/\.[a-z0-9]{1,10}$/i.test(name)) name = `${name}.${extFromMime(mime)}`;
        return name;
    }

    const MIME_TYPE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$/;
    const EXT_MIME_MAP = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
        gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
        zip: 'application/zip', json: 'application/json', txt: 'text/plain', naiv4vibe: 'application/json',
    };

    function resolveMime(blob, fileName) {
        const declared = String((blob && blob.type) || '').split(';')[0].trim().toLowerCase();
        if (MIME_TYPE_PATTERN.test(declared)) return declared;
        const extMatch = /\.([a-z0-9]{1,8})$/i.exec(String(fileName || ''));
        if (extMatch) {
            const mapped = EXT_MIME_MAP[extMatch[1].toLowerCase()];
            if (mapped) return mapped;
        }
        return 'application/octet-stream';
    }

    // ------------------------------------------------------------ Tauri fs 暂存

    let invokeApi = null;
    function fsInvoke() {
        if (!invokeApi) {
            const t = getTauri();
            if (!t) throw new Error('Tauri invoke API 不可用');
            invokeApi = t.core.invoke;
        }
        return invokeApi;
    }

    async function resolveStagingBase() {
        const t = getTauri();
        const candidates = [t.path.appCacheDir, t.path.tempDir].filter(
            (fn) => typeof fn === 'function',
        );
        let lastError = null;
        for (const resolver of candidates) {
            try {
                const dir = await resolver.call(t.path);
                if (typeof dir === 'string' && dir.trim()) return dir;
            } catch (error) {
                lastError = error;
            }
        }
        throw (lastError || new Error('无法解析安卓导出暂存目录'));
    }

    async function createStagingDir() {
        const base = (await resolveStagingBase()).replace(/[\\/]+$/, '');
        const dir = `${base}/${STAGING_ROOT_NAME}/rbqfix-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
        await fsInvoke()('plugin:fs|mkdir', { path: dir, options: { recursive: true } });
        return dir;
    }

    async function writeChunk(path, bytes, append) {
        await fsInvoke()('plugin:fs|write_file', bytes, {
            headers: {
                path: encodeURIComponent(path),
                options: JSON.stringify({ append: !!append, create: true }),
            },
        });
    }

    async function stageBlob(dir, name, blob) {
        if (!(blob instanceof Blob)) throw new Error('保存载荷不是 Blob');
        const path = `${dir.replace(/[\\/]+$/, '')}/${name}`;
        if (blob.size === 0) {
            await writeChunk(path, new Uint8Array(0), false);
            return path;
        }
        let append = false;
        let offset = 0;
        while (offset < blob.size) {
            const end = Math.min(offset + FS_CHUNK_BYTES, blob.size);
            const bytes = new Uint8Array(await blob.slice(offset, end).arrayBuffer());
            await writeChunk(path, bytes, append);
            append = true;
            offset = end;
        }
        return path;
    }

    async function cleanupDir(dir) {
        try {
            await fsInvoke()('plugin:fs|remove', { path: dir, options: { recursive: true } });
        } catch (error) {
            console.warn(`${TAG} 清理暂存目录失败(不影响保存结果):`, msgOf(error));
        }
    }

    // ------------------------------------------------------------ 原生桥调用

    async function supportsDirectDownloads() {
        const bridge = getBridge();
        try {
            if (typeof bridge.supportsDirectPublicDownloads === 'function') {
                return bridge.supportsDirectPublicDownloads() === true;
            }
        } catch (error) {
            console.warn(`${TAG} 读取直存能力失败,按不支持处理:`, msgOf(error));
        }
        return false;
    }

    function nativeSave(stagedPath, name, mime) {
        const bridge = getBridge();
        const raw = String(origBridgeSave.call(bridge, stagedPath, name, mime) || '').trim();
        if (!raw) throw new Error('原生保存桥返回空结果');
        let result;
        try {
            result = JSON.parse(raw);
        } catch (error) {
            throw new Error(`原生保存桥返回非法结果: ${raw.slice(0, 120)}`);
        }
        const savedPath = String((result && result.saved_path) || '').trim();
        if (!savedPath) throw new Error('原生保存桥未返回保存路径');
        return result;
    }

    // ------------------------------------------------------------ SAF 系统另存为

    /**
     * 等待系统 ACTION_CREATE_DOCUMENT 的结果。
     * 接收器只在本插件等待期间顶替全局位置,结束后立即还原,
     * 主程序自己发起的另存为不受影响。
     * (注:若主程序与本插件同时各开一个另存为窗口,结果可能被串收,
     *  但系统同一时刻只有一个文档选择器,实际不会发生。)
     */
    function createPickerWaiter(timeoutMs) {
        let cancelFn = () => {};
        const promise = new Promise((resolve, reject) => {
            const existing = window[PICKER_RECEIVER] || null;
            let timer = null;
            let settled = false;

            const cleanup = () => {
                if (timer) {
                    clearTimeout(timer);
                    timer = null;
                }
                try {
                    if (window[PICKER_RECEIVER] === receiverObj) {
                        window[PICKER_RECEIVER] = existing;
                    }
                } catch (_error) {
                    /* 只读场景忽略 */
                }
            };

            const waiter = (payload) => {
                if (settled) return;
                settled = true;
                cleanup();
                const error = String((payload && payload.error) || '').trim();
                if (error) {
                    reject(new Error(error));
                    return;
                }
                const uri = String((payload && payload.content_uri) || '').trim();
                if (!uri) {
                    reject(new Error('系统另存为未返回目标位置'));
                    return;
                }
                resolve(uri);
            };

            const receiverObj = {
                __rbqSaveFix: true,
                onNativeResult: waiter,
            };
            window[PICKER_RECEIVER] = receiverObj;

            cancelFn = (reason) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(reason instanceof Error ? reason : new Error(String(reason || '系统另存为已取消')));
            };

            timer = setTimeout(() => {
                cancelFn(new Error('系统另存为窗口超时(3 分钟未选择)'));
            }, timeoutMs);
        });
        return { promise, cancel: cancelFn };
    }

    async function saveViaPicker(stagedPath, suggestName, mime) {
        const bridge = getBridge();
        if (typeof bridge.requestCreateDocumentPicker !== 'function') {
            throw new Error('系统另存为桥不可用');
        }
        if (typeof bridge.copyFileToContentUri !== 'function') {
            throw new Error('系统另存为复制桥不可用');
        }
        // 先装好接收器再唤起选择器,保证原生回调不丢;同步抛错时立即取消等待,不再死等 3 分钟超时
        const pickerWaiter = createPickerWaiter(SAF_TIMEOUT_MS);
        try {
            bridge.requestCreateDocumentPicker(suggestName, mime);
        } catch (error) {
            pickerWaiter.cancel(error);
            await pickerWaiter.promise.catch(() => {});
            throw error;
        }
        const contentUri = await pickerWaiter.promise;
        const savedTarget = String(bridge.copyFileToContentUri(stagedPath, contentUri) || '').trim();
        return savedTarget || contentUri;
    }

    // ------------------------------------------------------------ 主保存链

    /**
     * 弹性保存:原生直存(原名) → 原生直存(ASCII 名) → 系统另存为(SAF)兜底。
     * 成功返回 { ok: true, savedPath, attempts };失败抛错并把 attempts 挂在 error 上。
     */
    async function saveBlobResilient(blob, rawFileName) {
        const attempts = [];
        const mime = resolveMime(blob, rawFileName);
        const nameOriginal = ensureUniqueDownloadName(rawFileName, mime);
        const nameAscii = asciiName(mime);
        const direct = await supportsDirectDownloads();
        const stagingDir = await createStagingDir();

        try {
            if (direct) {
                const stagedPath = await stageBlob(stagingDir, nameOriginal, blob);
                try {
                    const result = nativeSave(stagedPath, nameOriginal, mime);
                    attempts.push({ mode: '原生直存(原名)', ok: true, saved: result.saved_path });
                    return succeed(attempts, result.saved_path);
                } catch (error) {
                    attempts.push({ mode: '原生直存(原名)', ok: false, err: msgOf(error) });
                    console.warn(`${TAG} 原生直存(原名)失败,准备用 ASCII 文件名重试:`, msgOf(error));
                }

                const asciiPath = await stageBlob(stagingDir, nameAscii, blob);
                try {
                    const result = nativeSave(asciiPath, nameAscii, mime);
                    attempts.push({ mode: '原生直存(ASCII名)', ok: true, saved: result.saved_path });
                    return succeed(attempts, result.saved_path);
                } catch (error) {
                    attempts.push({ mode: '原生直存(ASCII名)', ok: false, err: msgOf(error) });
                    console.warn(`${TAG} 原生直存(ASCII名)仍失败,降级到系统另存为:`, msgOf(error));
                }

                // SAF 兜底:直接复用第一次暂存的文件作为数据源
                const saved = await saveViaPicker(stagedPath, nameOriginal, mime);
                attempts.push({ mode: '系统另存为', ok: true, saved });
                return succeed(attempts, saved);
            }

            // Android < 10 或直存能力不可用:直接走系统另存为
            attempts.push({ mode: '原生直存', ok: false, err: 'Android 版本低于 10 或直存能力不可用,跳过' });
            const stagedPath = await stageBlob(stagingDir, nameAscii, blob);
            const saved = await saveViaPicker(stagedPath, nameOriginal, mime);
            attempts.push({ mode: '系统另存为', ok: true, saved });
            return succeed(attempts, saved);
        } catch (error) {
            attempts.push({ mode: '兜底', ok: false, err: msgOf(error) });
            console.error(`${TAG} 所有保存方式均失败,尝试明细:`, attempts);
            error.attempts = attempts;
            throw error;
        } finally {
            await cleanupDir(stagingDir);
        }

        function succeed(list, savedPath) {
            diagState.attempts = list;
            diagState.lastSaved = savedPath;
            console.info(`${TAG} 保存成功: ${savedPath}`, list);
            return { ok: true, savedPath, attempts: list };
        }
    }
    window.__RBQ_SAVE_FIX__.saveBlob = saveBlobResilient;

    // ------------------------------------------------- 1) 包一层原生桥(直调兜底)

    // 有些版本的主插件会直接调 saveFileToDownloads(报错前缀「Error invoking ...」),
    // 这里在桥上做一层透明修正:非法文件名先修正,失败后用 ASCII 名原地重试
    // (此刻暂存文件仍存在,同步重试来得及)。
    let wrappedBridgeSave = null;
    const origBridgeSave = (function wrapDirectBridge() {
        const bridge = getBridge();
        if (!bridge || typeof bridge.saveFileToDownloads !== 'function') return null;
        const orig = bridge.saveFileToDownloads.__rbqSaveFixOrig || bridge.saveFileToDownloads;
        wrappedBridgeSave = function (sourcePath, displayName, mimeType) {
            const safeName = ensureUniqueDownloadName(displayName, mimeType);
            if (safeName !== String(displayName || '')) {
                console.warn(`${TAG} 检测到非法或泛用重名文件名,已自动修正: ${displayName} → ${safeName}`);
            }
            try {
                return orig.call(bridge, sourcePath, safeName, mimeType);
            } catch (error) {
                console.error(`${TAG} 原生 saveFileToDownloads 失败: ${msgOf(error)}`, {
                    sourcePath: String(sourcePath || ''),
                    displayName: String(displayName || ''),
                    mimeType: String(mimeType || ''),
                    userAgent: navigator.userAgent,
                });
                const ascii = asciiName(mimeType);
                try {
                    const raw = orig.call(bridge, sourcePath, ascii, mimeType);
                    console.warn(`${TAG} 已用 ASCII 文件名重试成功: ${ascii}`);
                    return raw;
                } catch (retryError) {
                    console.error(`${TAG} ASCII 文件名重试仍失败: ${msgOf(retryError)},原始异常抛回调用方`);
                    throw error;
                }
            }
        };
        wrappedBridgeSave.__rbqSaveFixOrig = orig;
        bridge.saveFileToDownloads = wrappedBridgeSave;
        return orig;
    })();

    // ------------------------------------------------- 1b) 保护正在读取的 blob: 不被同步 revokeObjectURL 提前吊销

    const pendingBlobUrls = new Map();
    const inFlightAnchors = new WeakSet();
    const origRevokeObjectURL = (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function')
        ? (URL.revokeObjectURL.__rbqSaveFixOrig || URL.revokeObjectURL) : null;
    let patchedRevokeObjectURL = null;
    if (origRevokeObjectURL) {
        patchedRevokeObjectURL = function (url) {
            const key = String(url || '');
            if (key && pendingBlobUrls.get(key) > 0) {
                const t = setTimeout(() => {
                    try { origRevokeObjectURL.call(URL, url); } catch (_e) {}
                }, 15000);
                if (t && typeof t.unref === 'function') t.unref();
                return;
            }
            return origRevokeObjectURL.call(URL, url);
        };
        patchedRevokeObjectURL.__rbqSaveFixOrig = origRevokeObjectURL;
        URL.revokeObjectURL = patchedRevokeObjectURL;
    }

    // ------------------------------------------------- 2) 接管 <a download> 保存

    function isViewerDownloadAnchor(anchor) {
        return !!(anchor && anchor.classList && anchor.classList.contains('st-scene-trigger-viewer-download'));
    }

    function getActiveViewerItem(anchor) {
        try {
            if (!isViewerDownloadAnchor(anchor)) return null;
            const state = typeof RBQ?.api?.getViewerState === 'function' ? RBQ.api.getViewerState() : null;
            if (!state || !Array.isArray(state.items)) return null;
            return state.items[state.index] || null;
        } catch (_e) {
            return null;
        }
    }

    function resolveAnchorCacheId(anchor, viewerItem) {
        const fromDataset = String((anchor && anchor.dataset && anchor.dataset.cacheId) || '').trim();
        if (fromDataset) return fromDataset;
        return String((viewerItem && viewerItem.cacheId) || '').trim();
    }

    function resolveAnchorPayload(anchor) {
        if (!anchor || (anchor.hasAttribute && !anchor.hasAttribute('download'))) return null;
        const href = String(anchor.getAttribute('href') || anchor.href || '').trim();
        const isViewerDownload = isViewerDownloadAnchor(anchor);
        const viewerItem = getActiveViewerItem(anchor);
        const cacheId = resolveAnchorCacheId(anchor, viewerItem);
        if (!href) {
            return cacheId ? { href: '', cacheId, viewerItem, isViewerDownload } : null;
        }
        if (href.startsWith('blob:') || href.startsWith('data:')) {
            return { href, cacheId, viewerItem, isViewerDownload };
        }
        try {
            const url = new URL(href, window.location.href);
            if (url.protocol === 'http:' || url.protocol === 'https:') {
                return { href: url.href, cacheId, viewerItem, isViewerDownload };
            }
        } catch (_error) {
            /* 非法 href,若有 cacheId 仍可走本地缓存救回 */
            if (cacheId) return { href: '', cacheId, viewerItem, isViewerDownload };
        }
        return null;
    }

    async function fetchBlobFromUrl(url) {
        const response = await fetch(url);
        if (!response || !response.ok) {
            throw new Error(`读取下载数据失败 (HTTP ${response ? response.status : 'N/A'})`);
        }
        return await response.blob();
    }

    async function resolveBlobWithFallback(payload) {
        const errors = [];
        // 1. 优先尝试从链接本身读取
        if (payload.href) {
            try {
                return await fetchBlobFromUrl(payload.href);
            } catch (err) {
                errors.push(`href: ${msgOf(err)}`);
                console.warn(`${TAG} 直接读取下载链接失败,尝试从本地缓存/备选地址恢复:`, msgOf(err));
            }
        }
        // 2. blob: 被缓存池(40张上限)吊销或跨源受阻时,直接从 RBQ IndexedDB 取原始无损 Blob
        if (payload.cacheId && typeof RBQ?.api?.getCachedImageRecord === 'function') {
            try {
                const record = await RBQ.api.getCachedImageRecord(payload.cacheId);
                if (record && record.blob instanceof Blob && record.blob.size > 0) {
                    console.info(`${TAG} 已从本地 IndexedDB 缓存直取原图 Blob (${payload.cacheId})`);
                    return record.blob;
                }
            } catch (err) {
                errors.push(`cache: ${msgOf(err)}`);
            }
        }
        // 3. 备选从查看器记录的服务端原图或正在展示的 <img> src 读取
        const fallbacks = [];
        if (payload.viewerItem) {
            for (const cand of [payload.viewerItem.serverOriginalUrl, payload.viewerItem.serverUrl, payload.viewerItem.displayUrl, payload.viewerItem.serverPreviewUrl]) {
                if (cand && cand !== payload.href && !fallbacks.includes(cand)) fallbacks.push(cand);
            }
        }
        if (payload.isViewerDownload && typeof document !== 'undefined') {
            const liveImg = document.querySelector('#st-scene-trigger-image-viewer img.st-scene-trigger-viewer-image');
            const liveSrc = String((liveImg && liveImg.getAttribute && liveImg.getAttribute('src')) || (liveImg && liveImg.src) || '').trim();
            if (liveSrc && liveSrc !== payload.href && !fallbacks.includes(liveSrc)) fallbacks.push(liveSrc);
        }
        for (const fallbackUrl of fallbacks) {
            try {
                return await fetchBlobFromUrl(fallbackUrl);
            } catch (err) {
                errors.push(`fallback: ${msgOf(err)}`);
            }
        }
        throw new Error(errors.length ? `读取图片数据失败(${errors.join('; ')})` : '未找到可保存的图片数据');
    }

    function takeOverAnchor(anchor) {
        try {
            if (!supported()) return false;
            const payload = resolveAnchorPayload(anchor);
            if (!payload) return false;
            if (inFlightAnchors.has(anchor)) return true;
            inFlightAnchors.add(anchor);
            const fileName = anchor.getAttribute('download') || '';
            const isBlobHref = !!(payload.href && payload.href.startsWith('blob:'));
            if (isBlobHref) pendingBlobUrls.set(payload.href, (pendingBlobUrls.get(payload.href) || 0) + 1);

            void (async () => {
                try {
                    const blob = await resolveBlobWithFallback(payload);
                    const result = await saveBlobResilient(blob, fileName);
                    const viaSaf = (result.attempts || []).some((a) => a.mode === '系统另存为' && a.ok);
                    toastr.success(
                        viaSaf ? '已通过系统另存为保存' : `已导出到: ${result.savedPath}`,
                        '导出完成',
                    );
                } catch (error) {
                    console.error(`${TAG} 保存失败(含降级尝试明细):`, error && error.attempts, error);
                    toastr.error(
                        `保存失败(已尝试降级修复): ${msgOf(error)}`,
                        '导出失败',
                        { timeOut: 12000 },
                    );
                } finally {
                    inFlightAnchors.delete(anchor);
                    if (isBlobHref) {
                        const left = (pendingBlobUrls.get(payload.href) || 1) - 1;
                        if (left <= 0) pendingBlobUrls.delete(payload.href);
                        else pendingBlobUrls.set(payload.href, left);
                    }
                }
            })();
            return true;
        } catch (error) {
            console.warn(`${TAG} 接管保存请求时出错,回落原逻辑:`, msgOf(error));
            return false;
        }
    }

    // 2a. 合成 click() 路径:主插件普遍用「建 <a> → a.click()」保存,
    //     包住原型上的 click(主程序已打过补丁,这里再包一层,只处理未挂载的临时 <a>)。
    const anchorProto = window.HTMLAnchorElement && window.HTMLAnchorElement.prototype;
    let prevClick = null;
    let patchedAnchorClick = null;
    if (anchorProto && typeof anchorProto.click === 'function') {
        prevClick = anchorProto.click;
        patchedAnchorClick = function (...args) {
            if (!this.isConnected && takeOverAnchor(this)) {
                return undefined;
            }
            return prevClick.apply(this, args);
        };
        anchorProto.click = patchedAnchorClick;
    }

    // 2b. 真实点击路径:window 捕获阶段先于主程序 document 上的监听器,
    //     能解析出下载载荷才拦截,否则放行原逻辑。
    const onWindowCaptureClick = function (event) {
        if (!supported()) return;
        const target = event.target;
        if (!target || !(target instanceof window.Element)) return;
        const anchor = target.closest && target.closest('a');
        if (!anchor || (anchor.hasAttribute && !anchor.hasAttribute('download'))) return;
        if (!takeOverAnchor(anchor)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    window.addEventListener('click', onWindowCaptureClick, true);

    if (typeof RBQ?.registerCleanup === 'function') {
        RBQ.registerCleanup('rbq-save-downloads-fix', function () {
            const bridge = getBridge();
            if (bridge && wrappedBridgeSave && bridge.saveFileToDownloads === wrappedBridgeSave && origBridgeSave) {
                bridge.saveFileToDownloads = origBridgeSave;
            }
            if (patchedRevokeObjectURL && typeof URL !== 'undefined' && URL.revokeObjectURL === patchedRevokeObjectURL && origRevokeObjectURL) {
                URL.revokeObjectURL = origRevokeObjectURL;
            }
            if (anchorProto && patchedAnchorClick && anchorProto.click === patchedAnchorClick && prevClick) {
                anchorProto.click = prevClick;
            }
            window.removeEventListener('click', onWindowCaptureClick, true);
        });
    }

    console.info(`${TAG} 安卓保存修复 v${PLUGIN_VERSION} 已就绪(原生桥包装 + <a download> 接管 + SAF 兜底)。`);
})(RBQ, jQuery, toastr);
