const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PLUGIN_PATH = path.join(__dirname, '../plugins/YouTube_DualSubs.lpx');
const REQ_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/request.bundle.js');
const COMP_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/composite.response.bundle.js');
const TRANS_SCRIPT_PATH = path.join(__dirname, '../scripts/youtube_dualsubs/translate.response.bundle.js');

const pluginText = fs.readFileSync(PLUGIN_PATH, 'utf8');
const reqSource = fs.readFileSync(REQ_SCRIPT_PATH, 'utf8');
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
        },
        dump() {
            return Object.fromEntries(map.entries());
        }
    };
}

function runLoonBundle(source, { request, response, argument, store, httpHandler }) {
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
            $script: { startTime: Date.now(), name: 'test', type: response ? 'http-response' : 'http-request' },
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

test('YouTube_DualSubs.lpx declares bilingual default, QUIC fallback, direct 200 raw URLs, and arguments on every YouTube script', () => {
    assert.match(pluginText, /^ShowOnly\s*=\s*switch,false\b/m);
    assert.doesNotMatch(pluginText, /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:releases|raw)\//);
    assert.match(
        pluginText,
        /^AND,\(\(PROTOCOL,QUIC\),\(OR,\(\(DOMAIN-KEYWORD,youtube\),\(DOMAIN-SUFFIX,googlevideo\.com\)\)\)\),REJECT$/m
    );
    const scriptLines = pluginText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^http-(?:request|response)\s+/.test(l) && !l.includes('PreferencePanes.API'));
    assert.equal(scriptLines.length, 12);
    for (const line of scriptLines) {
        assert.match(line, /script-path=https:\/\/raw\.githubusercontent\.com\/Nek0-hinata\/loon_plugin\/main\/scripts\/youtube_dualsubs\/[a-z.]+\.js\b/);
        assert.match(line, /argument=\[\{Type\},\{Types\},\{AutoCC\},\{Position\},\{Vendor\},\{ShowOnly\},\{Storage\},\{LogLevel\}\]/);
        assert.match(line, /timeout=20\b/);
    }
});

test('request bundle injects tlang + Official subtype, tolerates 2-cookie sw.js, and survives sw.js failure', async () => {
    const store = createLoonStore({
        DualSubs: JSON.stringify({ YouTube: { Caches: { tlang: 'zh-Hans' } } })
    });
    const req1 = {
        method: 'GET',
        url: 'https://www.youtube.com/api/timedtext?v=VS_J7mwsfJw&lang=en&fmt=json3',
        headers: { 'User-Agent': 'com.google.ios.youtube/20.10.2' }
    };
    const out1 = await runLoonBundle(reqSource, {
        request: req1,
        argument: { Type: 'Official', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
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
    assert.match(out1.headers.Cookie, /VISITOR_INFO1_LIVE=xyz789/);

    // Even if sw.js fails on a fresh cache, URL rewrite to tlang=zh-Hans & subtype=Official must still succeed
    const storeFail = createLoonStore({
        DualSubs: JSON.stringify({ YouTube: { Caches: { tlang: 'zh-Hans' } } })
    });
    const out2 = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: 'https://m.youtube.com/api/timedtext?v=test2&lang=en&fmt=srv3',
            headers: { 'User-Agent': 'com.google.ios.youtube/20.10.2' }
        },
        argument: { Type: 'Official', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store: storeFail,
        httpHandler: async () => ({ status: 502, headers: {}, body: 'Bad Gateway' })
    });
    const u2 = new URL(out2.url);
    assert.equal(u2.searchParams.get('tlang'), 'zh-Hans');
    assert.equal(u2.searchParams.get('subtype'), 'Official');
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
                'User-Agent': 'Mozilla/5.0',
                Cookie: 'YSC=abc; VISITOR_INFO1_LIVE=xyz'
            }
        },
        response: {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: zhJson3
        },
        argument: { Type: 'Official', AutoCC: true, ShowOnly: false, Position: 'Forward', Storage: 'Argument', LogLevel: 'OFF' },
        store,
        httpHandler: async (method, opts) => {
            capturedSubReq = opts;
            return { status: 200, headers: { 'Content-Type': 'application/json' }, body: enJson3 };
        }
    });

    assert.ok(capturedSubReq, 'composite script should issue exactly one original-subtitle subrequest');
    const subUrl = new URL(capturedSubReq.url);
    assert.equal(subUrl.searchParams.get('tlang'), null);
    assert.equal(subUrl.searchParams.get('subtype'), null);
    assert.equal(subUrl.searchParams.get('lang'), 'en');
    assert.equal(capturedSubReq.headers['X-DualSubs-Subrequest'], '1');
    assert.equal(capturedSubReq.headers[':path'], undefined);
    assert.equal(capturedSubReq.headers['If-None-Match'], undefined);

    // Verify subUrl does NOT match the LPX composite response rule
    const compositeRuleRegex = /^https?:\/\/(www|m|tv)\.youtube\.com\/api\/timedtext\?(.*)subtype=(Official|External)/;
    assert.equal(compositeRuleRegex.test(capturedSubReq.url), false);

    // Feed the subrequest straight back into request.bundle.js with AutoCC=true: must NOT re-inject tlang or subtype!
    const reenteredReq = await runLoonBundle(reqSource, {
        request: {
            method: 'GET',
            url: capturedSubReq.url,
            headers: { ...capturedSubReq.headers }
        },
        argument: { Type: 'Official', AutoCC: true, ShowOnly: false, Storage: 'Argument', LogLevel: 'OFF' },
        store
    });
    const reenteredUrl = new URL(reenteredReq.url);
    assert.equal(reenteredUrl.searchParams.get('tlang'), null);
    assert.equal(reenteredUrl.searchParams.get('subtype'), null);
    assert.equal(reenteredReq.headers['X-DualSubs-Subrequest'], undefined);

    // Verify merged bilingual output contains both English and Chinese
    const merged = JSON.parse(compOut.body);
    const text = merged.events[0].segs.map((s) => s.utf8).join('');
    assert.ok(text.includes('Hello world'), `expected English source in "${text}"`);
    assert.ok(text.includes('你好世界'), `expected Chinese translation in "${text}"`);
});

test('composite and translate bundles degrade gracefully on empty body, HTML 429 error, or failed subrequest', async () => {
    const store = createLoonStore();
    const zhJson3 = JSON.stringify({
        wireMagic: 'pb3',
        events: [{ tStartMs: 500, dDurationMs: 1500, segs: [{ utf8: '单语兜底中文字幕' }] }]
    });

    // 1. Subrequest returns 429 HTML -> preserves translated Chinese subtitle instead of crashing
    const fallbackOut = await runLoonBundle(compSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=vid1&lang=en&fmt=json3&tlang=zh-Hans&subtype=Official',
            headers: { 'User-Agent': 'Mozilla/5.0' }
        },
        response: {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=UTF-8' },
            body: zhJson3
        },
        argument: { Type: 'Official', AutoCC: true, ShowOnly: false, LogLevel: 'OFF' },
        store,
        httpHandler: async () => ({ status: 429, headers: { 'Content-Type': 'text/html' }, body: '<html><body>Too Many Requests</body></html>' })
    });
    assert.equal(fallbackOut.body, zhJson3);

    // 2. Main response is empty string "" -> does not throw SyntaxError
    const emptyComp = await runLoonBundle(compSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=vid2&lang=en&fmt=json3&tlang=zh-Hans&subtype=Official',
            headers: {}
        },
        response: {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
            body: ''
        },
        argument: { Type: 'Official', ShowOnly: false, LogLevel: 'OFF' },
        store
    });
    assert.equal(emptyComp.body, '');

    // 3. Translate bundle also survives empty string "" without throwing SyntaxError
    const emptyTrans = await runLoonBundle(transSource, {
        request: {
            method: 'GET',
            url: 'https://www.youtube.com/api/timedtext?v=vid3&lang=en&fmt=json3&subtype=Translate',
            headers: {}
        },
        response: {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
            body: ''
        },
        argument: { Type: 'Translate', LogLevel: 'OFF' },
        store
    });
    assert.equal(emptyTrans.body, '');
});
