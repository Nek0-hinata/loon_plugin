// Offline Alpine/Plyr integration: generated canvas video, no site media, cookies or external requests.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { handle } = require('../scripts/Web_NoAds.js');
const assets = process.env.MISSAV_TEST_ASSET_DIR || path.join(__dirname, '../work/missav-test-assets');
for (const file of ['alpine.js', 'plyr.js', 'plyr.css']) {
    assert.ok(fs.existsSync(path.join(assets, file)), 'Missing ' + file + '; see docs/MISSAV_PLAYER_2026-11-30.md');
}
const plugin = fs.readFileSync(path.join(__dirname, '../plugins/Web_NoAds.lpx'), 'utf8');
const responseRules = plugin.split('[Script]')[1].split('[Mitm]')[0].split(/\r?\n/)
    .filter(line => line.startsWith('http-response ') && line.includes('enable={missav}'))
    .map(line => new RegExp(line.split(/\s+/)[1]));
const attr = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function fixture() {
    const state = `{ popOnce: false, initClip() { window.clipInitializations++ }, pop() {
        window.popCalls++; if (this.popOnce) return; this.popOnce = true;
        const ad = window.open('/pop?url=https%3A%2F%2Ftsyndicate.com%2Fad', '_blank');
        if (!ad || ad.closed) window.player.play();
    } }`;
    return '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<link rel="stylesheet" href="/vendor/plyr.css"><style>.aspect-w-16.aspect-h-9{width:min(640px,96vw);aspect-ratio:16/9}</style>' +
        '<script src="/vendor/plyr.js" defer></script><script src="/vendor/alpine.js" defer></script>' +
        '</head><body><main x-data="' + attr(state) + '" x-init="initClip()">' +
        '<div id="wrapper"\n @click="pop()"\n @keyup.space.window="pop()"\n class="aspect-w-16 aspect-h-9">' +
        '<video id="video" controls playsinline muted></video></div></main>' +
        '<a id="download" href="/download" target="_blank">Download</a>' +
        '<a id="ad-link" href="/pop?url=ad" target="_blank">Ad bridge</a>' +
        `<script>document.addEventListener('DOMContentLoaded', () => {
            const video = document.getElementById('video');
            const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 90;
            const context = canvas.getContext('2d'); let frame = 0;
            const draw = () => { context.fillStyle = frame++ % 2 ? '#246' : '#468'; context.fillRect(0, 0, 160, 90); };
            draw(); video.srcObject = canvas.captureStream(5); setInterval(draw, 100);
            window.player = new Plyr(video, { loadSprite: false, clickToPlay: true, hideControls: false,
                keyboard: { focused: true, global: true }, controls: ['play-large', 'play', 'mute', 'volume', 'fullscreen'] });
            player.on('ready', () => { window.playerReady = true; });
        });</script></body></html>`;
}

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        headless: true, args: ['--no-sandbox'] });
    let passed = 0;
    try {
        for (const host of ['missav.live', 'missav.ws']) {
            for (const mobile of [true, false]) {
                for (const enabled of [true, false]) {
                    const context = await browser.newContext(mobile ? devices['iPhone 13'] : { viewport: { width: 1280, height: 900 } });
                    try {
                        await context.addInitScript(() => {
                            window.opened = []; window.popCalls = 0; window.clipInitializations = 0;
                            window.open = function (...args) { window.opened.push(args); return { closed: true }; };
                        });
                        const errors = [], requests = [];
                        await context.route('**/*', async route => {
                            const request = route.request(), url = new URL(request.url());
                            requests.push(request.url());
                            if (url.hostname === host && url.pathname.startsWith('/vendor/')) {
                                const name = url.pathname.slice('/vendor/'.length);
                                if (!['alpine.js', 'plyr.js', 'plyr.css'].includes(name)) return route.abort();
                                return route.fulfill({ status: 200, contentType: name.endsWith('.css') ? 'text/css' : 'application/javascript',
                                    body: fs.readFileSync(path.join(assets, name)) });
                            }
                            if (request.isNavigationRequest() && url.pathname === '/dm13/cn/example') {
                                assert.ok(responseRules.some(rule => rule.test(request.url())), 'actual LPX must match the document');
                                const raw = fixture();
                                const result = handle({ url: request.url() }, { status: 200, headers: { 'content-type': 'text/html' }, body: raw }, { missav: enabled });
                                return route.fulfill({ status: 200, contentType: 'text/html', body: result.body || raw });
                            }
                            if (request.isNavigationRequest() && url.pathname === '/download') {
                                return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Normal download page</body></html>' });
                            }
                            return route.abort();
                        });
                        const page = await context.newPage(); page.setDefaultTimeout(8000);
                        page.on('pageerror', error => errors.push(error.message));
                        await page.goto('https://' + host + '/dm13/cn/example', { waitUntil: 'load' });
                        await page.waitForFunction(() => window.playerReady && window.Alpine && window.clipInitializations === 1);
                        const before = await page.locator('#wrapper').evaluate(element => ({
                            className: element.className, popup: element.getAttribute('@click'),
                            spacePopup: element.getAttribute('@keyup.space.window'), rect: element.getBoundingClientRect().toJSON()
                        }));
                        assert.equal(before.className, 'aspect-w-16 aspect-h-9');
                        assert.ok(before.rect.width > 100 && before.rect.height > 50);
                        assert.equal(before.popup, enabled ? null : 'pop()');
                        assert.equal(before.spacePopup, enabled ? null : 'pop()');
                        assert.equal(await page.locator('#video').evaluate(video => video.paused), true);
                        await page.locator('.plyr__control--overlaid[data-plyr="play"]').click();
                        await page.waitForFunction(() => !document.getElementById('video').paused && document.getElementById('video').currentTime > 0.1);
                        assert.equal(await page.evaluate(() => opened.length), enabled ? 0 : 1, 'first click popup count');
                        assert.equal(await page.evaluate(() => popCalls), enabled ? 0 : 1, 'Alpine ad handler count');
                        if (enabled) {
                            // Plyr still owns pause/resume and keyboard controls after the parent ad events are removed.
                            await page.locator('.plyr__controls [data-plyr="play"]').click();
                            await page.waitForFunction(() => document.getElementById('video').paused);
                            await page.locator('.plyr__controls [data-plyr="play"]').click();
                            await page.waitForFunction(() => !document.getElementById('video').paused);
                            await page.keyboard.press('Space');
                            await page.waitForFunction(() => document.getElementById('video').paused);
                            assert.equal(await page.evaluate(() => opened.length), 0);
                            await page.evaluate(() => { player.volume = 0.4; });
                            assert.ok(Math.abs(await page.locator('#video').evaluate(video => video.volume) - 0.4) < 0.01);
                            if (await page.evaluate(() => player.fullscreen.supported)) {
                                await page.locator('[data-plyr="fullscreen"]').click();
                                await page.waitForFunction(() => player.fullscreen.active);
                                await page.locator('[data-plyr="fullscreen"]').click();
                                await page.waitForFunction(() => !player.fullscreen.active);
                            }
                            // The fallback catches a later invocation without consuming the playback click.
                            await page.evaluate(() => Alpine.$data(document.querySelector('main')).pop());
                            assert.equal(await page.evaluate(() => opened.length), 0);
                            assert.equal(await page.evaluate(() => window.open('https://example.org/download', '_blank').closed), true);
                            assert.equal(await page.evaluate(() => opened.at(-1)[0]), 'https://example.org/download');
                            const popup = page.waitForEvent('popup');
                            await page.locator('#download').click();
                            const download = await popup;
                            await download.waitForLoadState('load');
                            assert.equal(download.url(), 'https://' + host + '/download');
                            await download.close();
                        }
                        assert.deepEqual(errors, []);
                        assert.ok(requests.every(url => new URL(url).hostname === host), 'no external traffic');
                        console.log('PASS ' + host + ' ' + (mobile ? 'mobile' : 'desktop') + ' ' + (enabled ? 'enabled: first click plays without ad' : 'disabled: original ad handler restored'));
                        passed++;
                    } finally { await context.close(); }
                }
            }
        }
        console.log(passed + ' offline Alpine/Plyr scenarios passed');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
