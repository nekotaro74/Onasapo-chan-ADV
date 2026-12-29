// A2: 参照画像トークン（%ref1% / %ref2%）の登録・未設定時のローカル失敗・アップロード差し込みの検証。
// index.html から illustrationUtils を抜き出して実行する。
// 実行: node tools/ref-selftest.js
'use strict';

const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function extractObject(source, marker) {
    const start = source.indexOf(marker);
    if (start === -1) throw new Error('見つかりません: ' + marker);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') {
            depth--;
            if (depth === 0) return source.slice(start, i + 1);
        }
    }
    throw new Error('閉じ括弧が見つかりません: ' + marker);
}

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

const state = { settings: {} };
const illustrationUtils = eval(extractObject(html, 'const illustrationUtils = {') + '; illustrationUtils');

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// ── トークン登録 ────────────────────────────────────────────
checkTrue('builtinTokens に ref1 がある', illustrationUtils.builtinTokens().includes('ref1'));
checkTrue('builtinTokens に ref2 がある', illustrationUtils.builtinTokens().includes('ref2'));
checkTrue('deferredTokens に ref1 がある', illustrationUtils.deferredTokens().includes('ref1'));
checkTrue('deferredTokens に ref2 がある', illustrationUtils.deferredTokens().includes('ref2'));
check('カスタムプレースホルダ名に ref1 は使えない', illustrationUtils.normalizeCustomToken('ref1'), '');
check('カスタムプレースホルダ名に ref2 は使えない', illustrationUtils.normalizeCustomToken('ref2'), '');
check('文中の %ref1% / %ref2% を検出する',
    illustrationUtils.findPlaceholders('{"x":"masterpiece, %ref1% and %ref2%, %prompt%"}').sort(),
    ['prompt', 'ref1', 'ref2']);
check('referencedReferenceTokens は参照順', illustrationUtils.referencedReferenceTokens('{"x":"%ref2% %ref1%"}'), ['ref1', 'ref2']);
check('referencedReferenceTokens は未参照を返さない', illustrationUtils.referencedReferenceTokens('{"x":"%prompt%"}'), []);

// ── 保存値の正規化 ──────────────────────────────────────────
check('normalize は {ref1, ref2} に揃える', illustrationUtils.normalizeIllustrationRefImages({ ref1: PNG_DATA_URL }),
    { ref1: PNG_DATA_URL, ref2: '' });
check('normalize は画像以外の data URL を空にする',
    illustrationUtils.normalizeIllustrationRefImages({ ref1: 'data:text/plain;base64,AAAA', ref2: 'not-a-url' }),
    { ref1: '', ref2: '' });
check('normalize は壊れた値を空にする', illustrationUtils.normalizeIllustrationRefImages(null), { ref1: '', ref2: '' });

const wfWithRefs = {
    '3': { class_type: 'CLIPTextEncode', inputs: { text: 'masterpiece, %ref1%, %prompt%' } },
    '4': { class_type: 'LoadImage', inputs: { image: '%ref2%' } },
    '9': { class_type: 'SaveImage', inputs: { images: null } },
};
const wfRef1Only = {
    '3': { class_type: 'CLIPTextEncode', inputs: { text: 'masterpiece, %ref1%, %prompt%' } },
    '9': { class_type: 'SaveImage', inputs: { images: null } },
};
const wfRef2Only = {
    '4': { class_type: 'LoadImage', inputs: { image: '%ref2%' } },
    '9': { class_type: 'SaveImage', inputs: { images: null } },
};

// ── 未設定なら送信前にローカルで止まる ───────────────────────
state.settings = { illustrationRefImages: { ref1: '', ref2: '' }, comfyCustomPlaceholders: [] };
const missingBoth = illustrationUtils.prepareWorkflow(wfWithRefs);
check('空スロットは prepareWorkflow で止まる', missingBoth.ok, false);
checkTrue('止めた理由に「参照画像が設定されていません」が出る', /参照画像が設定されていません/.test(missingBoth.error || ''), missingBoth.error);
checkTrue('止めた理由に %ref1% が出る', /%ref1%/.test(missingBoth.error || ''), missingBoth.error);
checkTrue('止めた理由に %ref2% が出る', /%ref2%/.test(missingBoth.error || ''), missingBoth.error);
checkTrue('未設定の参照トークンは unresolved に入る', missingBoth.unresolved.includes('ref1') && missingBoth.unresolved.includes('ref2'),
    JSON.stringify(missingBoth.unresolved));

const analyzeMissing = illustrationUtils.analyzeWorkflow(JSON.stringify(wfRef1Only));
checkTrue('analyzeWorkflow も空スロットでエラーを返す', /参照画像が設定されていません/.test(analyzeMissing.error || ''), analyzeMissing.error);
check('analyzeWorkflow の ref1 行は未解決', analyzeMissing.rows.find(row => row.token === 'ref1').resolved, false);

// ref1 だけ設定済みなら、ref1 は通るが未設定の ref2 は止まる
state.settings.illustrationRefImages = { ref1: PNG_DATA_URL, ref2: '' };
const missingRef2 = illustrationUtils.prepareWorkflow(wfRef2Only);
check('ref1 設定済みでも ref2 空なら止まる', missingRef2.ok, false);
checkTrue('止めた理由に %ref2% が出る', /%ref2%/.test(missingRef2.error || ''), missingRef2.error);
checkTrue('設定済み ref1 だけのワークフローは通る', illustrationUtils.prepareWorkflow(wfRef1Only).ok);
const preparedRef1 = illustrationUtils.prepareWorkflow(wfRef1Only);
check('ref1 はアップロードまで deferred として残る', preparedRef1.unresolved, ['ref1', 'prompt']);

// ── /upload/image への送信と差し込み ──────────────────────────
const calls = [];
const originalFetch = global.fetch;
global.fetch = async (url, options) => {
    calls.push({ url: url, options: options });
    return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ name: 'onasapo_ref1.png', subfolder: '', type: 'input' }),
    };
};

(async () => {
    const values = await illustrationUtils.resolveReferenceTokens('http://127.0.0.1:8188/', ['ref1'], null);
    check('アップロード結果のファイル名を返す', values, { ref1: 'onasapo_ref1.png' });
    check('URL は {base}/upload/image', calls[0].url, 'http://127.0.0.1:8188/upload/image');
    check('メソッドは POST', calls[0].options.method, 'POST');
    const form = calls[0].options.body;
    check('フィールド overwrite は true', form.get('overwrite'), 'true');
    check('フィールド type は input', form.get('type'), 'input');
    const uploaded = form.get('image');
    checkTrue('フィールド image は Blob/File', uploaded && typeof uploaded === 'object' && typeof uploaded.name === 'string',
        String(uploaded));
    check('image のファイル名は token 由来', uploaded.name, 'onasapo_ref1.png');
    check('image の MIME は元の data URL と同じ', uploaded.type, 'image/png');

    const promptApplied = illustrationUtils.applyPromptTokens(preparedRef1.object, {
        prompt: 'a park',
        ref1: values.ref1,
    });
    check('文中の %ref1% に返ったファイル名が入る',
        promptApplied.object['3'].inputs.text, 'masterpiece, onasapo_ref1.png, a park');
    check('差し込み後の unresolved は空', promptApplied.unresolved, []);

    // ref2 未設定なら resolveReferenceTokens も単独で止まる
    let missingError = null;
    try {
        await illustrationUtils.resolveReferenceTokens('http://127.0.0.1:8188', ['ref2'], null);
    } catch (error) {
        missingError = error;
    }
    checkTrue('resolveReferenceTokens も未設定をエラーにする',
        !!missingError && /参照画像が設定されていません/.test(missingError.message) && /%ref2%/.test(missingError.message),
        missingError && missingError.message);

    // ── アップロード失敗は ref 名を含む日本語エラー ────────────
    global.fetch = async () => ({ ok: false, status: 500, text: async () => 'server error' });
    let uploadError = null;
    try {
        await illustrationUtils.resolveReferenceTokens('http://127.0.0.1:8188', ['ref1'], null);
    } catch (error) {
        uploadError = error;
    }
    checkTrue('アップロード失敗は ref 名つきで失敗する',
        !!uploadError && /参照画像 %ref1%/.test(uploadError.message)
        && /アップロードに失敗しました/.test(uploadError.message)
        && /500/.test(uploadError.message),
        uploadError && uploadError.message);

    global.fetch = originalFetch;

    // ── UI 要素がエンジンタブより上（共有部分）にあり、保存キーが既定値を持つ ──
    const tabsIndex = html.indexOf('id="illustration-engine-tabs"');
    ['illustration-ref1-input', 'illustration-ref1-thumbnail', 'illustration-ref1-clear-btn',
        'illustration-ref2-input', 'illustration-ref2-thumbnail', 'illustration-ref2-clear-btn'].forEach(id => {
        const idx = html.indexOf(`id="${id}"`);
        checkTrue(`UI に ${id} がある`, idx !== -1);
        checkTrue(`${id} はエンジンタブより前（共有部分）にある`, idx !== -1 && idx < tabsIndex);
    });
    checkTrue('既定設定に illustrationRefImages キーがある',
        /illustrationRefImages:\s*\{\s*ref1:\s*''\s*,\s*ref2:\s*''\s*\}/.test(html));

    console.log('passed: ' + passed + ', failed: ' + failures.length);
    if (failures.length) {
        console.log('\n' + failures.join('\n\n'));
        process.exit(1);
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
