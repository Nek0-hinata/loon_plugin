# 播放器点击防弹窗：2026-11-30

## 支持范围

新增独立 `missav` 开关，默认开启，处理用户指定的 `missav.live`、`missav.ws` 及其 `www` 主机。订阅日期更新为 `2026-11-30`。不添加其他镜像域名或全设备广告域名拒绝。

主要处理播放器容器上的 `@click="pop()"`、`@keyup.space.window="pop()"`，以及等价的 `x-on:` 写法。只有 `div` 同时包含 `aspect-w-16` 和 `aspect-h-9`，且属性值为独立 `pop()` 调用时，才删除完整属性。保留 `x-data`、函数定义、正常播放事件、播放器尺寸、视频地址、字幕与播放器依赖，避免过去粗略字符串替换破坏标签和布局的问题。

页面内还会移除已识别的独立 `htmlAds` 定义与调度块、已知广告脚本或 iframe；包含播放器初始化的混合脚本保留。兜底窗口保护仅针对已知广告网络及本站 `/pop?url=` 中转，正常播放点击、登录、下载与其他新窗口仍会传给原处理函数。请求阶段的中转拦截受同一开关控制，单独封中转而不移除点击事件可能留下空白标签，因此两者配套发布。

## 证据与限制

本轮匿名读取两个域名的公开首页和语言入口均返回 Cloudflare HTTP 403，未取得当前真实详情页，不将验证页算作播放器验证通过。

触发点与处理边界交叉核对了以下公开维护代码和结构记录：

- [Safari 播放器事件处理脚本](https://github.com/aizhimou/jav-play-go/blob/main/Userscripts/RemoveMissavPopAd_Safari.js)，核对 blob `ac03a930946e9f53fa31a8e5da5eb2ab81c2b3fd`：记录同一播放器宽高类及两个广告事件属性。
- [播放器结构与弹窗链记录](https://github.com/RedContritio/RedCognitio-Ads-Rule/blob/main/MissAV.md)，核对 blob `6fd25726a8724f965d97dae00d61ec7047bbb948`：`pop()` 调用 `window.open('/pop?url=…')`，关闭弹窗后才恢复播放器；播放器方法和弹窗方法共用 Alpine 状态。
- [uBlock Origin 维护过滤规则](https://github.com/uBlockOrigin/uAssets/blob/master/filters/filters-2022.txt)，核对 blob `aea6d54bf69a66ab4831e698353b6d10f626559d`：独立 `htmlAds` 脚本和新窗口广告属于已识别目标。

这里只使用这些记录核对结构，未引入其整页替换或全局拒绝策略。未执行站点广告脚本、下载站点视频、登录账号或操作付费功能。

## 检查结果

```sh
node --check scripts/Web_NoAds.js
node tests/web-noads.test.cjs
node tests/jd-price-html.test.cjs
node tests/rain-forecast.test.cjs
node tests/web-noads-search.browser.cjs
node tests/missav-player.browser.cjs
```

- 网页 32 项、京东 10 项、降雨 9 项检查全部通过，共 51 项。包含六站全部 64 种开关组合、HTML 属性与布局保护、广告识别边界、正常资源及弹窗保护。
- 既有搜索浏览器回归 9 组通过。
- 新增播放器浏览器回归 8 组通过：两个域名 × 手机/桌面 × 开关开启/关闭。使用实际 Alpine 3.14.9 和 Plyr 3.6.8，播放由 canvas 生成的无声合成视频。首次只点击一次播放控件，视频实际进入播放状态且时间推进；开启功能时广告调用为 0，关闭时原广告调用恢复。开启时还验证暂停/恢复、空格键、音量、支持时的全屏、正常下载新窗口和后续弹窗兜底。

浏览器全部请求均被本地测试夹具截获，没有访问广告或站点视频。测试为 Chromium 手机环境模拟，不等于 iOS/Loon、Safari 或当前真实站点媒体流验证；站点改版后可能需要重新核对事件名和广告目标。

## 浏览器测试资源准备

需可用的 `playwright` 包和 Chromium。`CHROMIUM_PATH` 可指定浏览器路径，默认 `/usr/bin/chromium`。第三方测试资源放在忽略提交的 `work/` 中：

```sh
mkdir -p work/missav-test-assets
curl -fsSL https://cdn.jsdelivr.net/npm/alpinejs@3.14.9/dist/cdn.min.js -o work/missav-test-assets/alpine.js
curl -fsSL https://cdnjs.cloudflare.com/ajax/libs/plyr/3.6.8/plyr.min.js -o work/missav-test-assets/plyr.js
curl -fsSL https://cdnjs.cloudflare.com/ajax/libs/plyr/3.6.8/plyr.css -o work/missav-test-assets/plyr.css
node tests/missav-player.browser.cjs
```

也可用 `MISSAV_TEST_ASSET_DIR` 指向已准备好的资源目录。测试脚本本身不下载资源或连接外网。

## 更新与使用

原公开订阅地址保持不变。合并后需同时更新“网页去广告合集”插件和远程 JS，确认新增 MissAV 开关开启、MITM 正常，再关闭旧网页标签并重新打开。只有 JS 更新而插件没有更新时，新域名和开关不会生效；已加载页面里的 Alpine 事件也不会自动替换。

关闭 MissAV 开关会停止本站请求拦截与正文处理，重新打开页面后恢复原行为。更新不替代站点登录、验证或网络连通性要求，也不改变浏览器必须由用户手势开始有声播放的行为。
