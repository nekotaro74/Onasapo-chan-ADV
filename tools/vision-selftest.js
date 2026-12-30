// A6: LLM Aggregator の Vision トグルと callDeepSeekApi の画像送信の検証。
// index.html から callDeepSeekApi を抜き出し、fetch を差し替えてリクエストボディを検査する。
// 実行: node tools/vision-selftest.js
'use strict';

const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

let passed = 0;
const failures = [];
function check(name, actual, expected) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) passed++;
    else failures.push(name + '\n  期待: ' + JSON.stringify(expected) + '\n  実際: ' + JSON.stringify(actual));
}
function checkTrue(name, condition, detail) {
    if (condition) passed++;
    else failures.push(name + (detail ? '\n  ' + detail : ''));
}

function extractFunction(source, signature) {
    const start = source.indexOf(signature);
    if (start === -1) throw new Error('見つかりません: ' + signature);
    const open = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    for (let i = open; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (ch === '\\') { i++; continue; }
            if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return source.slice(start, i + 1);
        }
    }
    throw new Error('閉じ括弧が見つかりません: ' + signature);
}

const callDeepSeekApiSource = extractFunction(html, 'async callDeepSeekApi(');

const state = {
    settings: {},
    abortController: null,
};
const multiBackendUtils = {
    getActiveBackend: () => ({ url: 'https://aggregator.example/v1' }),
};
let capturedBody = null;
async function fakeFetch(endpoint, options) {
    capturedBody = options.body;
    return {
        ok: true,
        json: async () => ({ choices: [] }),
    };
}

const callDeepSeekApi = new Function(
    'state', 'multiBackendUtils', 'fetch', 'AbortController',
    `return (${callDeepSeekApiSource.replace(/^async\s+callDeepSeekApi\s*\(/, 'async function (')})`
)(state, multiBackendUtils, fakeFetch, AbortController);

function makeMessages() {
    return [
        { role: 'model', parts: [{ text: '直前の応答' }] },
        { role: 'user', parts: [{ text: '  画像を見て  ' }, { inlineData: { mimeType: 'image/png', data: 'QUJDRA==' } }] },
        { role: 'user', parts: [{ text: '二枚目' }, { text: '追加テキスト' }, { inlineData: { mimeType: 'image/jpeg', data: 'WFla' } }] },
    ];
}

async function callWith({ provider, vision, messages, systemInstruction }) {
    state.settings = {
        deepSeekApiEndpoint: 'https://deepseek.example/v1',
        deepSeekThinkingEnabled: true,
        deepSeekReasoningEffort: 'high',
        llmAggregatorVisionEnable: vision,
    };
    capturedBody = null;
    const res = await callDeepSeekApi(
        'test-key',
        'test-model',
        messages,
        { temperature: 0.5, topK: null },
        systemInstruction,
        false,
        provider
    );
    checkTrue('レスポンス返却', !!res, 'response missing');
    return JSON.parse(capturedBody);
}

function legacyMessages(messages, systemInstruction) {
    const dsMessages = [];
    if (systemInstruction && systemInstruction.content) {
        dsMessages.push({ role: 'system', content: systemInstruction.content });
    }
    messages.forEach(msg => {
        const contentParts = msg.parts.filter(p => p.text).map(p => p.text.trim());
        const fullContent = contentParts.join('\n').trim();
        if (fullContent) {
            dsMessages.push({
                role: msg.role === 'model' ? 'assistant' : msg.role,
                content: fullContent,
            });
        }
    });
    return dsMessages;
}

(async () => {
    const messages = makeMessages();
    const systemInstruction = { content: 'システム指示' };

    // ── トグルOFF: 従来と完全一致（文字列content、画像は破棄） ──
    const offBody = await callWith({ provider: 'llmaggregator', vision: false, messages, systemInstruction });
    const expectedLegacy = {
        model: 'test-model',
        messages: legacyMessages(messages, systemInstruction),
        stream: false,
        temperature: 0.5,
    };
    check('トグルOFF: aggregator ボディがレガシーと一致', offBody, expectedLegacy);
    check('トグルOFF: content は文字列', offBody.messages.map(m => typeof m.content), ['string', 'string', 'string', 'string']);
    checkTrue('トグルOFF: 画像パートが含まれない', !capturedBody.includes('image_url') && !capturedBody.includes('QUJDRA=='));

    // ── トグルON: 画像メッセージは parts 配列（text + 画像、順序維持） ──
    const onBody = await callWith({ provider: 'llmaggregator', vision: true, messages, systemInstruction });
    check('トグルON: system メッセージは文字列のまま', onBody.messages[0], { role: 'system', content: 'システム指示' });
    check('トグルON: テキストのみメッセージは文字列のまま', onBody.messages[1], { role: 'assistant', content: '直前の応答' });
    check('トグルON: 画像メッセージが parts 配列', onBody.messages[2], {
        role: 'user',
        content: [
            { type: 'text', text: '画像を見て' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJDRA==' } },
        ],
    });
    check('トグルON: 複数テキストは結合され複数画像は元順', onBody.messages[3], {
        role: 'user',
        content: [
            { type: 'text', text: '二枚目\n追加テキスト' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,WFla' } },
        ],
    });
    check('トグルON: テキスト無し画像メッセージ', (await callWith({
        provider: 'llmaggregator',
        vision: true,
        messages: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/webp', data: 'V0VCUA==' } }] }],
        systemInstruction: null,
    })).messages, [{
        role: 'user',
        content: [{ type: 'image_url', image_url: { url: 'data:image/webp;base64,V0VCUA==' } }],
    }]);

    // ── トグルON でも画像なしメッセージは文字列のまま ──
    const textOnly = [{ role: 'user', parts: [{ text: 'こんにちは' }] }];
    const onTextOnly = await callWith({ provider: 'llmaggregator', vision: true, messages: textOnly, systemInstruction: null });
    check('トグルON: 画像なしメッセージは文字列content', onTextOnly.messages, [{ role: 'user', content: 'こんにちは' }]);
    checkTrue('トグルON: 画像なしメッセージに type 配列なし', !capturedBody.includes('"type"'));

    // ── deepseek プロバイダはトグルを無視（従来と完全一致） ──
    const dsBody = await callWith({ provider: 'deepseek', vision: true, messages, systemInstruction });
    const expectedDeepSeek = {
        model: 'test-model',
        messages: legacyMessages(messages, systemInstruction),
        stream: false,
        temperature: 0.5,
        thinking: { type: 'enabled' },
        reasoning_effort: 'high',
    };
    check('deepseek: トグルONでもレガシーと一致（画像破棄）', dsBody, expectedDeepSeek);
    checkTrue('deepseek: 画像パートが含まれない', !capturedBody.includes('image_url') && !capturedBody.includes('QUJDRA=='));

    // ── 設定UI・永続化の配線確認 ──
    checkTrue('設定: デフォルト llmAggregatorVisionEnable: false',
        /llmAggregatorVisionEnable:\s*false,/.test(html));
    checkTrue('設定: チェックボックスHTML',
        /id="llmaggregator-vision-enable"/.test(html) && /Vision \(画像入力\) を有効にする/.test(html));
    checkTrue('設定: elements マップ登録',
        /llmAggregatorVisionEnableCheckbox:\s*document\.getElementById\('llmaggregator-vision-enable'\)/.test(html));
    checkTrue('設定: 読み込み配線',
        /elements\.llmAggregatorVisionEnableCheckbox\.checked\s*=\s*state\.settings\.llmAggregatorVisionEnable;/.test(html));
    checkTrue('設定: 保存配線',
        /newSettings\.llmAggregatorVisionEnable\s*=\s*elements\.llmAggregatorVisionEnableCheckbox\.checked;/.test(html));

    if (failures.length > 0) {
        console.error(failures.join('\n'));
        console.error(`\n${passed} passed, ${failures.length} failed`);
        process.exit(1);
    }
    console.log(`vision-selftest: all ${passed} checks passed`);
})();
