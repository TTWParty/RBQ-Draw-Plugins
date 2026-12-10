# 安卓保存修复 (Save Downloads Fix)

插件 ID：`rbq-save-downloads-fix`

入口文件：[`../../plugins/save-downloads-fix.js`](../../plugins/save-downloads-fix.js)

版本：`1.0.3`

> **已内置通知**：从主插件 **v0.3.129**（防重名加固 **v0.3.130**）起，本插件的全部能力已直接内置于主插件核心（安卓 TauriTavern 开箱即用，桌面/网页/iOS 静默零开销）。已升级主插件的用户可在「扩展插件」页安全卸载本旧子插件；尚未更新主插件的老用户仍可继续安装本插件 v1.0.3。

---

## 最新更新 (v1.0.3)

- **杜绝安卓 32 次重名硬上限（`Failed to build unique file: download.png`）**：拦截到 `download.png`、`download (1).png`、`image.png` 等泛用文件名时，在 `saveFileToDownloads` 包装桥与 `saveBlobResilient` 中自动改写为唯一时间戳文件名 `rbq-draw-<时间戳>-<随机码>.<扩展名>`，彻底避开安卓 MediaStore 同名文件 32 次上限。

## 历史更新 (v1.0.2)

- **死 `blob:` 自动从本地 IndexedDB 救回原图**：连续生成几十张图后，若大图查看器下载链接指向已被浏览器缓存池回收的死 `blob:`，`fetch` 失败时自动读取 `data-cache-id` 或 `RBQ.api.getViewerState()` 直连 `RBQ.api.getCachedImageRecord` 恢复无损原图 Blob。
- **同步 `URL.revokeObjectURL` 竞态保护**：接管下载读取期间自动延迟 15 秒释放正在使用的 `blob:`，防止 JSON / `.naiv4vibe` 等临时下载链接瞬间失效。
- **SAF 选择器同步异常防卡死**：`requestCreateDocumentPicker` 同步抛错时立刻中止并还原接收器，不再死等 3 分钟超时。
- **补全视频与清理支持**：支持 `.mp4` / `.webm` / `.mov` / `.naiv4vibe`、无后缀自动补扩展名、防连点去重，以及完整热卸载还原。

---

## 功能简介

修复安卓版 TauriTavern 在保存图片/文件时出现：

```
Error invoking saveFileToDownloads: Java exception was raised during method invocation
```

导致内容无法保存到下载目录的问题。

TauriTavern 安卓端会把所有 `<a download>` 保存请求劫持到原生桥 `saveFileToDownloads`（Kotlin 实现），该方法内部任一校验失败（暂存文件不存在、路径越界、文件名含路径分隔符、MediaStore 写入失败等）都会以 Chromium 的通用报错抛出，网页侧看不到具体原因。

本插件不修改主程序与主插件，从子插件层做三层修复：

1. **原生桥透明修正**：直接调用 `saveFileToDownloads` 前自动清洗非法文件名（路径分隔符等）；失败后自动改用纯 ASCII 文件名原地重试。
2. **接管 `<a download>` 保存**：同时覆盖「临时 `<a>` 元素 `a.click()`」与「真实点击已挂载链接」两条路径，拦截后自建完整保存链。
3. **弹性降级链**：原生直存（原名）→ 原生直存（ASCII 名）→ 系统另存为（SAF 文档选择器）兜底；每一步尝试写入控制台日志。

---

## 适用场景

- 安卓版 TauriTavern 中保存 RBQ-Draw 生成的图片报 Java 异常。
- 保存预设 / 导出 ZIP / 导出 Vibe 等走 `<a download>` 的功能在安卓端失败。
- 需要定位保存失败具体在哪一层时，查看控制台 `[RBQ SaveFix]` 日志或 `window.__RBQ_SAVE_FIX__.diag`。

---

## 修复链说明

| 顺序 | 方式 | 说明 |
| --- | --- | --- |
| 1 | 原生直存（原名） | 与主程序行为一致，成功则体验无任何变化 |
| 2 | 原生直存（ASCII 名） | 规避部分 ROM 对非 ASCII 文件名写入 MediaStore 的兼容问题 |
| 3 | 系统另存为 (SAF) | 弹出系统「另存为」窗口，用户选择位置后写入，绕开 MediaStore 直存全部校验 |

暂存文件统一写入应用缓存目录下 `tauritavern-export-staging/rbqfix-*`，与主程序桥的暂存根目录保持一致，全部完成后自动清理。

---

## 调试入口

- 控制台过滤 `RBQ SaveFix` 查看每一步尝试与失败原因。
- `window.__RBQ_SAVE_FIX__.diag`：最近一次保存的尝试明细与结果。
- `window.__RBQ_SAVE_FIX__.saveBlob(blob, '文件名.png')`：手动对任意 Blob 触发完整保存链。

---

## 兼容性

- 桌面端、网页端、iOS 环境下插件完全静默，不改变任何行为。
- 系统另存为窗口超时为 3 分钟，未选择会按取消处理。
