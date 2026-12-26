# YouTube 双语字幕·合成修复版说明

插件订阅地址：

```text
https://raw.githubusercontent.com/Nek0-hinata/loon_plugin/main/plugins/YouTube_DualSubs.lpx
```

本插件基于上游 [DualSubs: YouTube](https://github.com/DualSubs/YouTube) `v1.6.1` 与 [DualSubs: Universal](https://github.com/DualSubs/Universal) 构建，针对 iOS YouTube 客户端在自动开启双语字幕场景下频繁出现 **「加载字幕时出错」** 以及 **未自动开启字幕** 的根因进行了全面修复。

## 修复的问题清单

1. **解决共享代理节点触发 YouTube `&tlang=` `HTTP 429 Sorry...` 限流报错**：
   - 真机实测发现，共享代理节点出口请求 `/api/timedtext?...&tlang=...`（YouTube 官方机翻参数）会被 YouTube 服务端直接返回 `HTTP 429 <title>Sorry...</title>`，即使携带完整桌面 `User-Agent` 与四项 `sw.js` 访客 Cookie 也会被限流；而不带 `tlang` 的原文字幕接口和 `translate.googleapis.com` 均返回 `200 OK`。
   - **双保险方案**：
     - 插件默认将 `Type` 设为 `"Translate"`（先拉取 `200 OK` 原文字幕，再由翻译 API 本地合成中英双语，首次即成功、零 `429` 重试）；
     - 即使手动切回 `Type = "Official"`，一旦命中 `429` / `Sorry...` / 空包响应，`composite.response.bundle.js` 会自动剥离 `tlang` 与 `subtype` 拉取原文字幕并调用 Google 翻译完成双语自愈，向客户端返回 `HTTP 200 OK` 有效字幕。
2. **修复 `AutoCC` 不自动开启字幕（`audioTrack.defaultCaptionTrackIndex` 与 `get_watch` 多项遍历）**：
   - 上游 `response.bundle.js` 仅给 `audioTrack` 设置了 `captionsInitialState = 3`，未写入 `audioTrack.defaultCaptionTrackIndex`（protobuf field 3），导致无默认字幕轨的 ASR / 外语视频在 iOS App 中仍保持关闭；同时 `/youtubei/v1/get_watch` 仅检查了 `contents[0]`，当 `playerResponse` 位于 `contents[1]` 时直接漏处理。
   - 修复后：遍历 `get_watch` 的全部 `contents`，为每条 `audioTrack` 选定并写入 `defaultCaptionTrackIndex`（优先匹配目标语言，否则英文或首条轨）与 `captionsInitialState = 3`，并采用 Loon 3.5+ 原生 V2 脚本语法（`binary_body_mode=true`）确保二进制 protobuf 正确透传。
3. **修复 `Official` 双语合成子请求 `subtype` 残留与 `AutoCC` 重入死锁**：
   - 内部子请求显式移除 `tlang` 与 `subtype`，剥离 HTTP/2 伪头及 `If-None-Match` / `If-Modified-Since` 条件缓存头，并携带 `X-DualSubs-Subrequest: 1`；请求脚本检测到该头后立即剥离并原样放行。
4. **修复全量 `Map(JSON.parse(...))` 缓存崩溃、空响应异常与 `302` 资源下载失败**：
   - 全部 4 个脚本的 `Playlists.Master` / `Playlists.Subtitle` / `Subtitles` / `Metadatas.Tracks` 均改为兼容 `Map` / `Array` / JSON 字符串的安全反序列化；
   - 将 `PreferencePanes` 资源一并托管在 `raw.githubusercontent.com` 直连 `200` 地址，避免 Loon 导入插件时因 GitHub Release `302` 重定向报错，并内置 YouTube QUIC 拦截规则。

## 与 YouTube 去广告插件共用注意事项

1. 请通过 **远程 URL** 导入本插件（避免使用本地文件模式触发 iCloud 同步路径缺失提示）；
2. 将 **YouTube 去广告插件**（如 `YouTube_remove_ads.lpx`）置于本插件**上方**，且必须把去广告插件自带的 **字幕翻译语言（`captionLang`）设为 `off`**；
3. 停用旧版 `YouTubeSubtitlesTranslation.lpx`，避免同域名脚本重复执行。
