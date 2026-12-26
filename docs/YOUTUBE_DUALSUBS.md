# YouTube 双语字幕·合成修复版说明

插件订阅地址：

```text
https://raw.githubusercontent.com/Nek0-hinata/loon_plugin/main/plugins/YouTube_DualSubs.lpx
```

本插件基于上游 [DualSubs: YouTube](https://github.com/DualSubs/YouTube) `v1.6.1` 与 [DualSubs: Universal](https://github.com/DualSubs/Universal) 构建，针对 iOS YouTube 客户端在 `Type = Official` + `AutoCC = true` 双语合成模式下偶发提示 **「加载字幕时出错」** 的根因进行了定点修复。

## 修复的问题清单

1. **修复 `Official` 双语合成子请求 `subtype` 残留与 `AutoCC` 重入死锁**：
   - 上游 `Composite.Subtitles.response.bundle.js` 在内部请求原文字幕时仅删除了 `tlang`，未删除 `subtype=Official`，也未打内部子请求标记。当代理工具对内部 `$httpClient` 请求执行脚本匹配时，会被 `AutoCC=true` 的请求脚本重新写回 `tlang` 并再次命中 `subtype=Official` 合成响应脚本，引发递归挂起直至脚本超时。
   - 修复后：内部子请求显式移除 `tlang` 与 `subtype`，剥离 HTTP/2 伪头及 `If-None-Match` / `If-Modified-Since` 条件缓存头（避免 `304` 空包），并携带 `X-DualSubs-Subrequest: 1`；请求脚本检测到该内部头后立即剥离并原样放行，彻底消除重入回路。
2. **同步 `v1.6.1` 访客 Cookie 注入并增强容错降级**：
   - 同步 `v1.6.1` 针对 `/api/timedtext?tlang=...` 的 `sw.js` 访客 Cookie 与桌面 `User-Agent` 注入逻辑，避免无 Cookie 请求机翻接口被 YouTube 拒绝或限流；
   - 放宽地区 Cookie 数量硬校验（具备核心 `YSC` / `VISITOR_INFO1_LIVE` 即可缓存），并对 `setHeader` 增加异常隔离，防止 `sw.js` 偶发抖动导致 `$request.url` 的 `tlang` 参数丢失。
3. **空响应体防护与单语译文优雅兜底**：
   - 拦截非 `2xx`、空正文 `""` 或 `text/html` 错误页，修复 `JSON.parse($response.body ?? "{}")` 遇到空字符串抛 `SyntaxError` 崩溃的问题；
   - 当主响应已成功取得 YouTube 官方中文译文、但拉取原文字幕的二次子请求偶发限流（如 `429`）或超时失败时，自动降级保留主响应中的单语中文字幕返回给播放器，避免弹出「加载字幕时出错」。
4. **修正 `.lpx` 插件声明与内置 QUIC 回退**：
   - 修正第三方 `.lpx` 将 `ShowOnly` 默认开启以及 4 条响应脚本漏传 `argument=[...]` 的问题，统一设置 `timeout=20`；
   - 内置 YouTube / `googlevideo.com` 的 `PROTOCOL,QUIC,REJECT` 规则，确保客户端稳定回退至可被 MITM 解密的 TCP HTTPS。

## 与 YouTube 去广告插件共用注意事项

1. 请将 **YouTube 去广告插件**（如 `YouTube_remove_ads.lpx`）置于本插件**上方**；
2. 必须将去广告插件自带的 **字幕翻译语言（`captionLang`）设为 `off`**，避免两套脚本同时改写播放器 `captionTracks` 引发冲突；
3. 停用旧版 `YouTubeSubtitlesTranslation.lpx`，避免同域名重复执行脚本。
