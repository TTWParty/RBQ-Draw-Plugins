/**
 * RBQ-Draw-Plugins Sub-Plugin: 摸鱼悬浮球 (Slack-off Floating Ball)
 * Version: 1.1.4
 * Author: TTWP-09
 * Description: 自定义生图触发器的悬浮球样式，支持超可爱的摸鱼猫咪与小孩（愣住）表情，可在通用设置中自由切换。
 */
(function(RBQ, $, toastr) {
    'use strict';

    const PLUGIN_ID = 'rbq-custom-floating-icon';
    const PLUGIN_VERSION = '1.1.4';
    const STORAGE_KEY = 'rbq_custom_floating_icon_choice';
    const STYLE_ID = 'rbq-sdt-custom-float-style';
    const SETTING_CONTAINER_ID = 'rbq-custom-floating-icon-setting';

    const ICONS = {
        cat: {
            id: 'cat',
            name: '摸鱼猫咪',
            filter: 'drop-shadow(0 4px 10px rgba(255, 158, 187, 0.45))',
            hoverFilter: 'drop-shadow(0 6px 14px rgba(255, 158, 187, 0.65))',
            hoverTransform: 'scale(1.12) rotate(4deg)',
            activeFilter: 'drop-shadow(0 2px 6px rgba(255, 158, 187, 0.3))',
            image: 'data:image/webp;base64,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'
        },
        kid: {
            id: 'kid',
            name: '小孩',
            filter: 'drop-shadow(0 4px 10px rgba(130, 180, 255, 0.45))',
            hoverFilter: 'drop-shadow(0 6px 14px rgba(130, 180, 255, 0.65))',
            hoverTransform: 'scale(1.12) rotate(-4deg)',
            activeFilter: 'drop-shadow(0 2px 6px rgba(130, 180, 255, 0.3))',
            image: 'data:image/webp;base64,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'
        }
    };

    function getStoredChoice() {
        try {
            const val = localStorage.getItem(STORAGE_KEY);
            if (val && ICONS[val]) return val;
        } catch (e) {}
        return 'cat';
    }

    function setStoredChoice(val) {
        try {
            localStorage.setItem(STORAGE_KEY, val);
        } catch (e) {}
    }

    function applyIconStyle(choice) {
        const icon = ICONS[choice] || ICONS.cat;
        let styleEl = document.getElementById(STYLE_ID);
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = STYLE_ID;
            document.head.appendChild(styleEl);
        }

        styleEl.textContent = [
            '#st-scene-trigger-floating-toggle {',
            '    width: 60px !important;',
            '    height: 60px !important;',
            '    padding: 0 !important;',
            '    border: none !important;',
            '    border-radius: 50% !important;',
            '    background: transparent !important;',
            '    box-shadow: none !important;',
            '    backdrop-filter: none !important;',
            '    -webkit-backdrop-filter: none !important;',
            '    outline: none !important;',
            '    overflow: visible !important;',
            '    display: flex !important;',
            '    align-items: center !important;',
            '    justify-content: center !important;',
            '    transform: none;',
            '    will-change: transform, filter;',
            '    transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275), filter 0.25s ease !important;',
            '    filter: ' + icon.filter + ' !important;',
            '}',
            '#st-scene-trigger-floating-toggle:hover,',
            '#st-scene-trigger-floating-toggle:not(.st-scene-trigger-hidden):hover {',
            '    transform: ' + icon.hoverTransform + ' !important;',
            '    filter: ' + icon.hoverFilter + ' !important;',
            '}',
            '#st-scene-trigger-floating-toggle:active,',
            '#st-scene-trigger-floating-toggle:not(.st-scene-trigger-hidden):active {',
            '    transform: scale(0.92) !important;',
            '    filter: ' + icon.activeFilter + ' !important;',
            '}',
            '#st-scene-trigger-floating-toggle.st-scene-trigger-hidden,',
            '#st-scene-trigger-floating-toggle[style*="display: none"] {',
            '    display: none !important;',
            '    visibility: hidden !important;',
            '    opacity: 0 !important;',
            '    pointer-events: none !important;',
            '    filter: none !important;',
            '}',
            '#st-scene-trigger-floating-toggle .st-scene-trigger-kite-icon,',
            '#st-scene-trigger-floating-toggle .st-scene-trigger-fluff-icon {',
            '    display: none !important;',
            '}',
            '#st-scene-trigger-floating-toggle::after {',
            '    content: "";',
            '    display: block;',
            '    width: 100%;',
            '    height: 100%;',
            '    background-image: url("' + icon.image + '");',
            '    background-size: contain;',
            '    background-position: center;',
            '    background-repeat: no-repeat;',
            '}'
        ].join('\n');
    }

    function injectSettingUi() {
        let container = document.getElementById(SETTING_CONTAINER_ID);
        if (!container) {
            const target = document.querySelector('.st-scene-trigger-field[data-setting-key="showFloatingButton"]');
            if (!target || !target.parentNode) return false;

            const currentChoice = getStoredChoice();
            container = document.createElement('label');
            container.className = 'st-scene-trigger-field';
            container.id = SETTING_CONTAINER_ID;
            container.innerHTML = [
                '<span>悬浮球样式</span>',
                '<select id="rbq-custom-floating-icon-select">',
                '    <option value="cat"' + (currentChoice === 'cat' ? ' selected' : '') + '>摸鱼猫咪</option>',
                '    <option value="kid"' + (currentChoice === 'kid' ? ' selected' : '') + '>小孩</option>',
                '</select>'
            ].join('');

            target.parentNode.insertBefore(container, target.nextSibling);

            const select = container.querySelector('#rbq-custom-floating-icon-select');
            if (select) {
                select.addEventListener('change', function(e) {
                    const val = e.target.value;
                    setStoredChoice(val);
                    applyIconStyle(val);
                    if (typeof toastr !== 'undefined' && toastr && toastr.success) {
                        toastr.success('悬浮球样式已切换为: ' + (ICONS[val] ? ICONS[val].name : val), '摸鱼悬浮球');
                    }
                });
            }
        } else {
            const select = container.querySelector('#rbq-custom-floating-icon-select');
            if (select) {
                const currentChoice = getStoredChoice();
                if (select.value !== currentChoice) {
                    select.value = currentChoice;
                }
            }
        }
        return true;
    }

    const initialChoice = getStoredChoice();
    applyIconStyle(initialChoice);

    const onUiReady = function() {
        injectSettingUi();
    };
    if (typeof RBQ?.on === 'function') {
        RBQ.on('core:ui-ready', onUiReady);
    }

    let injectPollTimer = null;
    let injectStopTimer = null;
    if (!injectSettingUi() && !RBQ?.uiReady) {
        injectPollTimer = setInterval(function() {
            if (injectSettingUi()) {
                clearInterval(injectPollTimer);
                injectPollTimer = null;
            }
        }, 500);
        injectStopTimer = setTimeout(function() {
            if (injectPollTimer) {
                clearInterval(injectPollTimer);
                injectPollTimer = null;
            }
        }, 15000);
    }

    if (typeof RBQ?.registerCleanup === 'function') {
        RBQ.registerCleanup(PLUGIN_ID, function() {
            if (injectPollTimer) clearInterval(injectPollTimer);
            if (injectStopTimer) clearTimeout(injectStopTimer);
            if (typeof RBQ?.off === 'function') RBQ.off('core:ui-ready', onUiReady);
            document.getElementById(STYLE_ID)?.remove();
            document.getElementById(SETTING_CONTAINER_ID)?.remove();
        });
    }

    console.info('[RBQ Plugin] Slack-off Floating Ball (摸鱼悬浮球) v' + PLUGIN_VERSION + ' loaded.');
})(
    (typeof RBQ !== 'undefined' ? RBQ : (window.RBQ || null)),
    (typeof jQuery !== 'undefined' ? jQuery : window.$),
    (typeof toastr !== 'undefined' ? toastr : window.toastr)
);
