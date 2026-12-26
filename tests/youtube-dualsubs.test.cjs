const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PLUGIN_PATH = path.join(__dirname, '../plugins/YouTube_DualSubs.lpx');
const REQ_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/request.bundle.js');
const RES_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/response.bundle.js');
const COMP_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/composite.response.bundle.js');
const TRANS_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/translate.response.bundle.js');

const pluginText = fs.readFileSync(PLUGIN_PATH, 'utf8');
const reqSource = fs.readFileSync(REQ_SCRIPT_PATH, 'utf8');
const resSource = fs.readFileSync(RES_SCRIPT_PATH, 'utf8');
const compSource = fs.readFileSync(COMP_SCRIPT_PATH, 'utf8');
const transSource = fs.readFileSync(TRANS_SCRIPT_PATH, 'utf8');

function createLoonStore(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        read(key) {
            return map.has(key) ? map.get(key) : null;
        },
        write(val, key) {
            if (val === null || val === undefined) map.delete(key);
            else map.set(key, String(val));
            return true;
        }
    };
}

function runLoonBundle(source, { request, response, argument, store, httpHandler, startTime }) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const httpClient = {};
        for (const method of ['get', 'post', 'put', 'delete', 'head', 'options', 'patch']) {
            httpClient[method] = (opts, cb) => {
                Promise.resolve()
                    .then(() => httpHandler ? httpHandler(method, opts) : { status: 200, headers: {}, body: '' })
                    .then(
                        (res) => cb(null, { status: res.status ?? 200, headers: res.headers ?? {} }, res.body ?? ''),
                        (err) => cb(String(err), null, null)
                    );
            };
        }
        const sandbox = {
            console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
            setTimeout,
            clearTimeout,
            URL,
            URLSearchParams,
            TextEncoder,
            TextDecoder,
            ArrayBuffer,
            Uint8Array,
            Int32Array,
            Map,
            Set,
            Promise,
            JSON,
            Date,
            Math,
            Number,
            String,
            Boolean,
            Object,
            Array,
            RegExp,
            Error,
            TypeError,
            $loon: 'iOS 18.2 (Loon 3.5.1)',
            $script: { startTime: startTime ?? Date.now(), name: 'test', type: response ? 'http-response' : 'http-request' },
            $persistentStore: store || createLoonStore(),
            $httpClient: httpClient,
            $notification: { post() {} },
            $request: request,
            $response: response,
            $argument: argument,
            $done: finish
        };
        sandbox.globalThis = sandbox;
        try {
            vm.runInNewContext(source, sandbox, { timeout: 3000 });
        } catch (err) {
            reject(err);
        }
    });
}

test('YouTube_DualSubs.lpx uses Loon V2 syntax, TargetLang zh-Hans/zh-Hant, Translate default, bilingual ShowOnly=false, QUIC fallback, and direct 200 URLs', () => {
    assert.match(pluginText, /^Type\s*=\s*select,"Translate","Official"/m);
    assert.match(pluginText, /^TargetLang\s*=\s*select,"zh-Hans","zh-Hant"/m);
    assert.match(pluginText, /^ShowOnly\s*=\s*switch,false\b/m);
    assert.doesNotMatch(pluginText, /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:releases|raw)\//);
    assert.match(
        pluginText,
        /^AND,\(\(PROTOCOL,QUIC\),\(OR,\(\(DOMAIN-KEYWORD,youtube\),\(DOMAIN-SUFFIX,googlevideo\.com\)\)\)\),REJECT$/m
    );
    const scriptLines = pluginText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^(?:request|response)\s+if\s+\$\{url\}\s*~=\s*\//.test(l) && l.includes('then script(') && !l.includes('PreferencePanes.API'));
    assert.equal(scriptLines.length, 12);
    for (const line of scriptLines) {
        assert.match(line, /script\("https:\/\/raw\.githubusercontent\.com\/Nek0-hinata\/loon_plugin\/main\/scripts\/youtube_dualsubs\/[a-z.]+\.js",\s*\{\$\{Type\},\s*\$\{TargetLang\},\s*\$\{Types\},\s*\$\{AutoCC\},\s*\$\{Position\},\s*\$\{Vendor\},\s*\$\{ShowOnly\},\s*\$\{Storage\},\s*\$\{LogLevel\}\}\)/);
        assert.match(line, /timeout=(?:20|45)\b/);
    }
    assert.match(pluginText, /YouTube翻译文本响应".*timeout=45\b/);
    assert.match(pluginText, /YouTube双语合成响应".*timeout=45\b/);
    for (const [name, src] of [['req', reqSource], ['res', resSource], ['comp', compSource], ['trans', transSource]]) {
        assert.doesNotMatch(src, /new Map\(JSON\.parse\(/, `unguarded Map(JSON.parse) found in ${name}`);
    }
});

test('request bundle uses TargetLang (zh-Hans/zh-Hant) even on blank store, strips tlang in Translate mode, and skips same Chinese variant', async () => {
    // Empty store + TargetLang=zh-Hant -> strips tlang (for Translate mode) and caches zh-Hant
    const blankStore = createLoonStore();
    const out = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=s6NUEu1x64I&lang=de-DE&fmt=srv3',
            headers: { 'User-Agent': 'com.google.ios.youtube/20.10.2' }
        },
        argument: { Type: 'Translate', TargetLang: 'zh-Hant', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store: blankStore
    });
    const u = new URL(out.url);
    assert.equal(u.searchParams.get('tlang'), null);
    assert.equal(u.searchParams.get('subtype'), 'Translate');
    assert.equal(JSON.parse(blankStore.read('DualSubs')).YouTube.Caches.tlang, 'zh-Hant');

    // Already native zh-CN when TargetLang=zh-Hans -> passes straight through without subtype=Translate
    const nativeOut = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=cnvid&lang=zh-CN&fmt=json3',
            headers: {}
        },
        argument: { Type: 'Translate', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store: createLoonStore()
    });
    const nu = new URL(nativeOut.url);
    assert.equal(nu.searchParams.get('subtype'), null);
    assert.equal(nu.searchParams.get('tlang'), null);
});

test('request bundle in Official mode injects tlang + subtype, tolerates 2-cookie sw.js, and survives sw.js failure', async () => {
    const store = createLoonStore({
        DualSubs: JSON.stringify({ YouTube: { Caches: { tlang: 'zh-Hans' } } })
    });
    const out1 = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=VS_J7mwsfJw&lang=en&fmt=json3',
            headers: { 'User-Agent': 'com.google.ios.youtube/20.10.2' }
        },
        argument: { Type: 'Official', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store,
        httpHandler: async (method, opts) => {
            assert.equal(opts.url, 'https://www.youtube.com/sw.js');
            return {
                status: 200,
                headers: {
                    'Set-Cookie': 'YSC=abc123; Domain=.youtube.com; Path=/; Secure, VISITOR_INFO1_LIVE=xyz789; Domain=.youtube.com; Path=/; Secure'
                },
                body: '// sw'
            };
        }
    });
    const u1 = new URL(out1.url);
    assert.equal(u1.searchParams.get('tlang'), 'zh-Hans');
    assert.equal(u1.searchParams.get('subtype'), 'Official');
    assert.match(out1.headers.Cookie, /YSC=abc123/);

    const out2 = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: 'https://m.youtube.com/api/timedtext?v=test2&lang=en&fmt=srv3',
            headers: { 'User-Agent': 'com.google.ios.youtube/20.10.2' }
        },
        argument: { Type: 'Official', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store: createLoonStore({ DualSubs: JSON.stringify({ YouTube: { Caches: { tlang: 'zh-Hans' } } }) }),
        httpHandler: async () => ({ status: 502, headers: {}, body: 'Bad Gateway' })
    });
    const u2 = new URL(out2.url);
    assert.equal(u2.searchParams.get('tlang'), 'zh-Hans');
    assert.equal(u2.searchParams.get('subtype'), 'Official');
});

test('response bundle sets audioTrack.defaultCaptionTrackIndex and captionsInitialState=3 for AutoCC', async () => {
    const playerJson = {
        captions: {
            playerCaptionsTracklistRenderer: {
                captionTracks: [
                    { baseUrl: 'https://www.youtube.com/api/timedtext?v=s6NUEu1x64I&lang=de-DE', languageCode: 'de-DE', isTranslatable: false },
                    { baseUrl: 'https://www.youtube.com/api/timedtext?v=s6NUEu1x64I&lang=en', languageCode: 'en', isTranslatable: false }
                ],
                audioTracks: [
                    { captionTrackIndices: [0, 1], visibility: 0, hasDefaultTrack: false }
                ]
            }
        }
    };
    const out = await runLoonBundle(resSource, {
        request: { method: 'POST', url: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false', headers: {} },
        response: { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(playerJson) },
        argument: { Type: 'Translate', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store: createLoonStore()
    });
    const parsed = JSON.parse(out.body);
    const tl = parsed.captions.playerCaptionsTracklistRenderer;
    assert.equal(tl.captionTracks[0].isTranslatable, true);
    assert.equal(tl.captionTracks[1].isTranslatable, true);
    assert.equal(tl.audioTracks[0].defaultCaptionTrackIndex, 1);
    assert.equal(tl.audioTracks[0].captionsInitialState, 3);
    assert.equal(tl.audioTracks[0].hasDefaultTrack, true);
    assert.equal(tl.audioTracks[0].visibility, 2);
});

test('composite bundle merges json3 bilingual subtitles, deletes subtype, and cannot re-enter AutoCC or composite rule', async () => {
    const store = createLoonStore({
        DualSubs: JSON.stringify({
            YouTube: { Caches: { tlang: 'zh-Hans' } },
            Composite: { Caches: { Playlists: { Subtitle: [['VS_J7mwsfJw', 'en']] } } }
        })
    });
    const zhJson3 = JSON.stringify({
        wireMagic: 'pb3',
        events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: '你好世界' }] }]
    });
    const enJson3 = JSON.stringify({
        wireMagic: 'pb3',
        events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Hello world' }] }]
    });

    let capturedSubReq = null;
    const compOut = await runLoonBundle(compSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=VS_J7mwsfJw&lang=en&fmt=json3&tlang=zh-Hans&subtype=Official',
            headers: {
                ':authority': 'www.youtube.com',
                ':path': '/api/timedtext?tlang=zh-Hans&subtype=Official',
                'If-None-Match': 'W/"etag-123"',
                'User-Agent': 'Mozilla/5.0'
            }
        },
        response: { status: 200, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: zhJson3 },
        argument: { Type: 'Official', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Position: 'Forward', Storage: 'Argument', LogLevel: 'OFF' },
        store,
        httpHandler: async (method, opts) => {
            capturedSubReq = opts;
            return { status: 200, headers: { 'Content-Type': 'application/json' }, body: enJson3 };
        }
    });

    assert.ok(capturedSubReq);
    const subUrl = new URL(capturedSubReq.url);
    assert.equal(subUrl.searchParams.get('tlang'), null);
    assert.equal(subUrl.searchParams.get('subtype'), null);
    assert.equal(capturedSubReq.headers['X-DualSubs-Subrequest'], '1');
    assert.equal(capturedSubReq.headers[':path'], undefined);
    assert.equal(capturedSubReq.headers['If-None-Match'], undefined);

    const compositeRuleRegex = /^https?:\/\/(www|m|tv)\.youtube\.com\/api\/timedtext\?(.*)subtype=(Official|External)/;
    assert.equal(compositeRuleRegex.test(capturedSubReq.url), false);

    const reenteredReq = await runLoonBundle(reqSource, {
        request: { method: 'GET', url: capturedSubReq.url, headers: { ...capturedSubReq.headers } },
        argument: { Type: 'Official', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store
    });
    const reenteredUrl = new URL(reenteredReq.url);
    assert.equal(reenteredUrl.searchParams.get('tlang'), null);
    assert.equal(reenteredUrl.searchParams.get('subtype'), null);
    assert.equal(reenteredReq.headers['X-DualSubs-Subrequest'], undefined);

    const merged = JSON.parse(compOut.body);
    const text = merged.events[0].segs.map((s) => s.utf8).join('');
    assert.ok(text.includes('Hello world'));
    assert.ok(text.includes('你好世界'));
});

test('composite bundle self-heals YouTube HTTP 429 Sorry page into 200 OK bilingual XML subtitles', async () => {
    const store = createLoonStore({
        DualSubs: JSON.stringify({ YouTube: { Caches: { tlang: 'zh-Hans' } } })
    });
    const rawXml = '<?xml version="1.0" encoding="utf-8" ?><transcript><text start="7.859" dur="2.201">Sehe ich aus wie jemand?</text></transcript>';
    const calls = [];
    const healed = await runLoonBundle(compSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=s6NUEu1x64I&lang=de-DE&tlang=zh-Hans&subtype=Official',
            headers: { 'User-Agent': 'Mozilla/5.0' }
        },
        response: {
            status: 429,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
            body: '<html><head><title>Sorry...</title></head><body>429</body></html>'
        },
        argument: { Type: 'Official', TargetLang: 'zh-Hans', AutoCC: true, ShowOnly: false, Position: 'Forward', Storage: 'Argument', LogLevel: 'OFF' },
        store,
        httpHandler: async (method, opts) => {
            calls.push(opts.url);
            if (opts.url.includes('/api/timedtext')) {
                const u = new URL(opts.url);
                assert.equal(u.searchParams.get('tlang'), null);
                assert.equal(u.searchParams.get('subtype'), null);
                assert.equal(opts.headers['X-DualSubs-Subrequest'], '1');
                return { status: 200, headers: { 'Content-Type': 'text/xml; charset=UTF-8' }, body: rawXml };
            }
            if (opts.url.includes('translate.googleapis.com')) {
                return {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify([[['我看起来像某个人吗？', 'Sehe ich aus wie jemand?']]])
                };
            }
            return { status: 404, headers: {}, body: '' };
        }
    });
    assert.equal(calls.length, 2);
    assert.equal(healed.status, 200);
    assert.ok(healed.body.includes('Sehe ich aus wie jemand?'));
    assert.ok(healed.body.includes('我看起来像某个人吗？'));
});

test('translate bundle uses fast POST, skips empty spacer events, respects zh-Hant/zh-Hans, and gracefully respects time budget', async () => {
    // 1. XML + TargetLang=zh-Hant -> POST to translate.googleapis.com with tl=zh-TW
    const postCalls = [];
    const rawXml = '<?xml version="1.0" encoding="utf-8" ?><transcript><text start="1.0" dur="2.0">Hello world</text></transcript>';
    const transXml = await runLoonBundle(transSource, {
        request: { method: 'GET', url: 'https://www.youtube.com/api/timedtext?v=testxml&lang=en&subtype=Translate', headers: {} },
        response: { status: 200, headers: { 'Content-Type': 'text/xml; charset=UTF-8' }, body: rawXml },
        argument: { Type: 'Translate', TargetLang: 'zh-Hant', Vendor: 'Google', ShowOnly: false, Position: 'Forward', Storage: 'Argument', LogLevel: 'OFF' },
        store: createLoonStore(),
        httpHandler: async (method, opts) => {
            postCalls.push({ method, url: opts.url, body: opts.body });
            return {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify([[['你好世界', 'Hello world', null, null, 10]], null, 'en'])
            };
        }
    });
    assert.equal(postCalls.length, 1);
    assert.equal(postCalls[0].method, 'post');
    assert.match(postCalls[0].url, /tl=zh-TW/);
    assert.ok(transXml.body.includes('Hello world'));
    assert.ok(transXml.body.includes('你好世界'));

    // 2. JSON3 with 100 empty "\n" spacers + 2 real lines -> sends ONLY 1 POST with 2 lines!
    const spacerEvents = Array.from({ length: 100 }, (_, i) => ({ tStartMs: i * 100, segs: [{ utf8: '\n' }] }));
    spacerEvents.push({ tStartMs: 20000, segs: [{ utf8: 'First ' }, { utf8: 'line' }] });
    spacerEvents.push({ tStartMs: 22000, segs: [{ utf8: 'Second line' }] });
    const jsonCalls = [];
    const transJson = await runLoonBundle(transSource, {
        request: { method: 'GET', url: 'https://www.youtube.com/api/timedtext?v=livestream&lang=en&fmt=json3&subtype=Translate', headers: {} },
        response: { status: 200, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ wireMagic: 'pb3', events: spacerEvents }) },
        argument: { Type: 'Translate', TargetLang: 'zh-Hans', Vendor: 'Google', ShowOnly: false, Position: 'Forward', Storage: 'Argument', LogLevel: 'OFF' },
        store: createLoonStore(),
        httpHandler: async (method, opts) => {
            jsonCalls.push({ method, url: opts.url, body: opts.body });
            return {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify([[['第一行\r第二行', 'First line\rSecond line', null, null, 10]], null, 'en'])
            };
        }
    });
    assert.equal(jsonCalls.length, 1);
    assert.match(jsonCalls[0].url, /tl=zh-CN/);
    assert.equal(decodeURIComponent(jsonCalls[0].body.slice(2)).split('\r').length, 2);
    const parsedJson = JSON.parse(transJson.body);
    assert.ok(parsedJson.events[100].segs[0].utf8.includes('第一行'));
    assert.ok(parsedJson.events[101].segs[0].utf8.includes('第二行'));

    // 3. Expired soft budget (26s elapsed) -> makes 0 HTTP calls, returns intact original JSON3 instead of timing out!
    let budgetCalls = 0;
    const budgetOut = await runLoonBundle(transSource, {
        request: { method: 'GET', url: 'https://www.youtube.com/api/timedtext?v=huge&lang=en&fmt=json3&subtype=Translate', headers: {} },
        response: { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events: [{ tStartMs: 1000, segs: [{ utf8: 'Keep original' }] }] }) },
        argument: { Type: 'Translate', TargetLang: 'zh-Hans', Vendor: 'Google', LogLevel: 'OFF' },
        store: createLoonStore(),
        startTime: Date.now() - 26000,
        httpHandler: async () => { budgetCalls++; return { status: 200, headers: {}, body: '' }; }
    });
    assert.equal(budgetCalls, 0);
    assert.equal(JSON.parse(budgetOut.body).events[0].segs[0].utf8, 'Keep original');
});
