/**
 * RBQ-Draw Sub-Plugin Developer Template: Hello World
 * 仅供插件开发者参考的最小示例（已移出正式插件商店，避免普通用户误装）。
 * 演示：标准入口签名、Hook 监听、core:ui-ready 生命周期与 registerCleanup 热卸载清理。
 */
(function (RBQ, $, toastr) {
    'use strict';
    if (!RBQ) return console.error('[RBQ Hello] RBQ Core API 缺失!');

    const PLUGIN_ID = 'rbq-core-hello';
    const PLUGIN_VERSION = '1.1.0';

    const onBuildGeneratePayload = (payload) => {
        console.debug('[RBQ Hello] buildGeneratePayload:', payload);
        return payload;
    };

    const onBuildNaiV4Payload = (payload) => {
        console.debug('[RBQ Hello] buildNaiV4Payload:', payload);
        return payload;
    };

    const onUiReady = (info) => {
        console.info(`[RBQ Hello] 宿主 UI 已就绪 (core v${info?.coreVersion || RBQ.coreVersion || 'unknown'})`);
    };

    RBQ.on('buildGeneratePayload', onBuildGeneratePayload);
    RBQ.on('buildNaiV4Payload', onBuildNaiV4Payload);
    RBQ.on('core:ui-ready', onUiReady);
    if (RBQ.uiReady) onUiReady({ coreVersion: RBQ.coreVersion });

    if (typeof RBQ.registerCleanup === 'function') {
        RBQ.registerCleanup(PLUGIN_ID, () => {
            RBQ.off?.('buildGeneratePayload', onBuildGeneratePayload);
            RBQ.off?.('buildNaiV4Payload', onBuildNaiV4Payload);
            RBQ.off?.('core:ui-ready', onUiReady);
        });
    }

    console.info(`🌸 RBQ Hello World Developer Template v${PLUGIN_VERSION} loaded (API v${RBQ.version}).`);
})(
    (typeof RBQ !== 'undefined' ? RBQ : (window.RBQ || null)),
    (typeof jQuery !== 'undefined' ? jQuery : window.$),
    (typeof toastr !== 'undefined' ? toastr : console),
);
