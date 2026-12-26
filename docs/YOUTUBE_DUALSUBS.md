# YouTube 双语字幕·合成修复版说明

插件订阅地址：

```text
https://raw.githubusercontent.com/Nek0-hinata/loon_plugin/main/plugins/YouTube_DualSubs.lpx
```

本插件基于上游 [DualSubs: YouTube](https://github.com/DualSubs/YouTube) `v1.6.1` 与 [DualSubs: Universal](https://github.com/DualSubs/Universal) 构建，针对 iOS YouTube 客户端在自动开启中文字幕场景下出现的 **共享节点 429 限流、长视频/直播回放翻译超时报错、未默认自动开启简/繁中文字幕** 进行了系统性修复。

## 修复的问题清单

1. **解决共享节点请求 YouTube `&tlang=` 返回 `HTTP 429 Sorry...`**：
   - 真机跨 15 个节点（美/港/台/新/日）实测确认，共享代理出口直接请求 `/api/timedtext?...&tlang=...` 均被 YouTube 返回 `HTTP 429 <title>Sorry...</title>`，而不带 `tlang` 的原文字幕接口与 `translate.googleapis.com` 均返回 `200 OK`。
   - 插件默认 `Type = "Translate"`（剥离 `tlang` 拉取 `200 OK` 原文后再由翻译接口合成双语）；若手动切为 `Official` 模式并撞上 `429`，`composite.response.bundle.js` 会自动降级拉原文 + 走 Google 翻译返回 `200 OK` 双语字幕。
2. **彻底解决长视频 / 多小时直播回放 `YouTube翻译文本响应 timeout` 加载错误**：
   - 上游 `translate.response.bundle.js` 对数小时直播回放（如 7.3 MB、16,994 条字幕事件，其中超 1 万条是空 `\n` 占位事件）会一次性并发 140+ 条慢速 `GET` 请求导致超时强杀。
   - 升级后：① 翻译前自动跳过所有空/纯换行占位事件（减少约 60% 无效请求）；② Google 翻译改用高速 `POST`（单批耗时从 ~1.5s 降至 ~0.27s，且无 `414 URI Too Long` 限制）；③ 采用 10 并发受控工作池 + 按字符与行数双阈值分块（`<= 120 行 / 3800 字符`）+ 25 秒软时间预算（脚本 `timeout=45`），超长视频在超时前必然优雅返回已翻译双语字幕与未达尾部原文，不再触发 Loon 强杀报错；④ 补齐对 YouTube 默认 `<transcript><text>` XML 字幕格式的翻译支持。
3. **默认自动开启简体/繁体中文字幕（`TargetLang` + `AutoCC` 修复）**：
   - 新增插件参数 `TargetLang`（`zh-Hans` 简体中文 / `zh-Hant` 繁体中文），开箱即默认自动翻译，同语种原生中文字幕自动跳过不重复翻译；
   - 修复上游 `response.bundle.js` 未给 `audioTrack` 写入 `defaultCaptionTrackIndex` 与 `get_watch` 只检查 `contents[0]` 的问题，并采用 Loon 3.5+ 原生 V2 语法（`binary_body_mode=true`）。
4. **修复 `Official` 合成递归、`Map` 缓存反序列化与 `302` 资源下载失败**：
   - 内部子请求显式移除 `tlang` 与 `subtype` 并携带 `X-DualSubs-Subrequest: 1` 切断重入；全部 4 个脚本的 `Map` 缓存反序列化兼容 `Map` / `Array` / JSON 字符串；托管 `PreferencePanes` 资源为 `raw.githubusercontent.com` 直连 `200` 地址并内置 YouTube QUIC 拦截规则。

## 与 YouTube 去广告插件（`YouTube_remove_ads.lpx`）最佳联动配置

由于 Loon 中同 URL 的 `/player` / `/get_watch` 响应脚本由排在最前面的插件优先接管，推荐以下联动方式实现 **去广告 + 100% 自动开启简体/繁体双语字幕**：

1. 通过 **远程 HTTPS URL** 导入本插件，置于 `YouTube_remove_ads.lpx` **下方**（并停用旧版 `YouTubeSubtitlesTranslation.lpx`）；
2. 将 `YouTube_remove_ads.lpx` 的 `captionLang` 设为与本插件 `TargetLang` 一致的 **`zh-Hans`（简体中文）或 `zh-Hant`（繁体中文）**——由去广告插件在 `/player` & `/get_watch` 阶段 100% 强制自动开启中文轨道，随后本插件在 `/api/timedtext` 阶段自动拦截 `&tlang=...`、剥离 `tlang` 绕过 YouTube 429 限流并快速合成双语字幕；
3. 如果不安装去广告插件单独使用本插件，本插件内置的 `AutoCC` 也会自动开启默认翻译字幕。
