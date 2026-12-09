# Hello World 开发者模板

模板 ID：`rbq-core-hello`

入口文件：[`../../plugins/example-hello.js`](../../plugins/example-hello.js)

> **说明**：本文件已移出正式插件商店 [`plugins.json`](../../plugins.json)，避免普通用户误装产生冗余调试日志；仅作为插件开发者的最小参考模板保留。

---

## 功能简介

展示符合 RBQ API v1.2.0 规范的子插件最小骨架，包括：
- 标准入口签名 `(RBQ, $, toastr)` 与兜底参数；
- 监听 `buildGeneratePayload` / `buildNaiV4Payload` 同步 Hook；
- 通过 `RBQ.on('core:ui-ready', ...)` + `RBQ.uiReady` 等待宿主 UI 挂载；
- 通过 `RBQ.registerCleanup` 完整释放所有监听器。

---

## 适用场景

- 验证插件市场安装、更新、卸载流程。
- 验证宿主是否成功加载子插件。
- 作为新插件开发的最小入口示例。

---

## 开发参考

查看源码：[`../../plugins/example-hello.js`](../../plugins/example-hello.js)

开发新插件时建议复制它的闭包结构，并在内部逐步添加自己的逻辑。
