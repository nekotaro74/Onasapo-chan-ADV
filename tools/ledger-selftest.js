// A4: 台帳（セッション別）とエンジン別シーンプロンプトテンプレートの検証。
// index.html から純粋な定数・関数と illustrationUtils を抜き出して実行する。
// 実行: node tools/ledger-selftest.js
'use strict';

const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scenePromptSource = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', '..', 'mvc_scene_prompts.json'), 'utf8'));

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

// ── エンジン状態の純粋関数を抽出 ─────────────────────────────
const startMarker = 'const DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE = ';
const endMarker = 'const DEFAULT_ICON_NAME_FONT_SIZE = ';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker, start);
if (start === -1 || end === -1) throw new Error('エンジン定義の抽出範囲が見つかりません');
const engineSource = html.slice(start, end);
const engineApi = new Function(engineSource + `
return {
    ILLUSTRATION_ENGINE_IDS,
    DEFAULT_SCENE_PROMPT_TEMPLATES,
    SCENE_PROMPT_TEMPLATES_VERSION,
    SCENE_PROMPT_TEMPLATES_SETTING_KEY,
    defaultSceneTemplateForEngine,
    createIllustrationEngineState,
    buildDefaultIllustrationEngines,
    normalizeIllustrationEnginesMap,
    migrateLegacyIllustrationEngines,
    syncScenePromptTemplatesWithVersion,
};`)();

// ── 既定テンプレートは mvc_scene_prompts.json の「既定（うみ作）」と逐語一致 ──
['anima', 'krea2', 'moss'].forEach(engineId => {
    const item = scenePromptSource.find(entry =>
        entry.engine === engineId && entry.name === '既定（うみ作）' && entry.is_default === true);
    checkTrue(`${engineId} の正本プリセットが JSON にある`, !!item);
    check(`${engineId} の既定シーンテンプレートが逐語一致`, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES[engineId], item && item.text);
});
check('h3 の既定シーンテンプレートは空', engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.h3, '');

const fresh = engineApi.buildDefaultIllustrationEngines();
check('新規 anima は既定テンプレートを持つ', fresh.anima.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.anima);
check('新規 krea2 は既定テンプレートを持つ', fresh.krea2.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.krea2);
check('新規 moss は既定テンプレートを持つ', fresh.moss.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.moss);
check('新規 h3 は空テンプレート', fresh.h3.comfyScenePromptTemplate, '');

// 旧形式（comfy* 単一式）からの移行では、各エンジンが自分の既定テンプレートを受け取る
const migrated = engineApi.migrateLegacyIllustrationEngines({ comfyImagePromptTemplate: 'legacy quiet' });
check('移行 anima の既定テンプレート', migrated.anima.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.anima);
check('移行 krea2 の既定テンプレート', migrated.krea2.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.krea2);

// ── 既定の一度だけ適用とユーザー編集の保護 ───────────────────
// 既存インストール: 未設定エンジンには既定が入り、編集済み（文字列あり）は上書きしない
const rawOldInstall = {
    anima: { comfyWorkflows: [] },
    krea2: { comfyWorkflows: [], comfyScenePromptTemplate: 'My custom {scene} / {foo}' },
    moss: { comfyWorkflows: [], comfyScenePromptTemplate: '' },
};
const normalizedOld = engineApi.normalizeIllustrationEnginesMap(rawOldInstall);
check('保存に無い anima は既定で補完', normalizedOld.anima.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.anima);
check('編集済み krea2 は保存値を維持', normalizedOld.krea2.comfyScenePromptTemplate, 'My custom {scene} / {foo}');
check('空文字に編集した moss は空のまま', normalizedOld.moss.comfyScenePromptTemplate, '');

// バージョン 0 → 1: 未設定のエンジンへ既定を適用（編集済みは保持）
const enginesForSync = {
    anima: { comfyScenePromptTemplate: '' },
    krea2: { comfyScenePromptTemplate: 'My custom {scene} / {foo}' },
    moss: { comfyScenePromptTemplate: 'touched' },
    h3: { comfyScenePromptTemplate: '' },
};
const syncFirst = engineApi.syncScenePromptTemplatesWithVersion(enginesForSync, 0, rawOldInstall);
check('初回適用は applied=true', syncFirst.applied, true);
check('未設定 anima に既定が入る', enginesForSync.anima.comfyScenePromptTemplate, engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.anima);
check('編集済み krea2 は上書きされない', enginesForSync.krea2.comfyScenePromptTemplate, 'My custom {scene} / {foo}');
check('編集済み moss は上書きされない', enginesForSync.moss.comfyScenePromptTemplate, 'touched');
check('h3 は空のまま', enginesForSync.h3.comfyScenePromptTemplate, '');

// バージョン 1 以降は何もしない（削除・変更した値を勝手に戻さない）
enginesForSync.anima.comfyScenePromptTemplate = 'user changed';
const syncSecond = engineApi.syncScenePromptTemplatesWithVersion(enginesForSync, 1, rawOldInstall);
check('2 回目は applied=false', syncSecond.applied, false);
check('2 回目は changed=false', syncSecond.changed, false);
check('2 回目はユーザー変更を維持', enginesForSync.anima.comfyScenePromptTemplate, 'user changed');

// 一度だけ同期した後に新規追加された未設定エンジンが既に既定なら changed=false
const enginesAlreadyDefault = engineApi.buildDefaultIllustrationEngines();
const syncAlready = engineApi.syncScenePromptTemplatesWithVersion(enginesAlreadyDefault, 0, {});
check('既定と同じなら changed=false', syncAlready.changed, false);

// ── illustrationUtils: 差し込みとフォールバック ──────────────
const utilsSource = extractObject(html, 'const illustrationUtils = {');
const state = { settings: {}, currentChatId: null };
// eslint-disable-next-line no-eval
const illustrationUtils = eval(utilsSource + '; illustrationUtils');

const ledgerSample = {
    place: 'リビング',
    background: '夕焼けの窓',
    time: '夜',
    characters: {
        char: { outfit: '白いワンピース', state: '濡れて張り付いている' },
        user: { outfit: '黒いシャツ', state: 'ボタンを外した' },
    },
};

// clothing / situation の生成
check('clothing は人物ごとに outfit+state をカンマ連結',
    illustrationUtils.buildLedgerClothingText(ledgerSample, { char: 'うみ', user: 'あなた' }),
    'うみ: 白いワンピース, 濡れて張り付いている, あなた: 黒いシャツ, ボタンを外した');
check('clothing はラベル省略時 char/user',
    illustrationUtils.buildLedgerClothingText(ledgerSample),
    'char: 白いワンピース, 濡れて張り付いている, user: 黒いシャツ, ボタンを外した');
check('situation は place/background/time をカンマ連結',
    illustrationUtils.buildLedgerSituationText(ledgerSample),
    'リビング, 夕焼けの窓, 夜');
check('空の台帳はどちらも空文字',
    [illustrationUtils.buildLedgerClothingText(null), illustrationUtils.buildLedgerSituationText(null)],
    ['', '']);

// krea2 テンプレート + 台帳差し込み + 共通プレフィックスは重ねない
const kreaSettings = {
    comfyScenePromptTemplate: engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.krea2,
    comfyPromptPrefix: 'COMMON_PREFIX_SHOULD_NOT_APPEAR',
    comfyCharacterPrefix: '1girl, silver hair',
    comfyUseCharacterPrefix: true,
};
const kreaResult = illustrationUtils.buildFinalImagePrompt(kreaSettings, 'smiling in kitchen', ledgerSample, { char: 'うみ', user: 'あなた' });
check('krea2 テンプレート差し込み結果', kreaResult.finalPrompt,
    'A single illustration of this exact moment: smiling in kitchen. 1girl, silver hair - うみ: 白いワンピース, 濡れて張り付いている, あなた: 黒いシャツ, ボタンを外した. リビング, 夕焼けの窓, 夜.');
check('テンプレート使用時は共通プレフィックスを含まない',
    kreaResult.finalPrompt.includes('COMMON_PREFIX_SHOULD_NOT_APPEAR'), false);
check('テンプレート使用フラグ', kreaResult.usedSceneTemplate, true);

// キャラ外見プレフィックスのトグル OFF なら {characters} は空
const animaSettings = {
    comfyScenePromptTemplate: engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.anima,
    comfyPromptPrefix: 'COMMON_PREFIX_SHOULD_NOT_APPEAR',
    comfyCharacterPrefix: '1girl, silver hair',
    comfyUseCharacterPrefix: false,
};
const animaOff = illustrationUtils.buildFinalImagePrompt(animaSettings, 'smiling', {
    place: '部屋', background: '', time: '朝',
    characters: { char: { outfit: '制服', state: '' }, user: { outfit: '', state: '' } },
});
check('キャラトグル OFF で characters は空（連続カンマ）', animaOff.finalPrompt,
    'masterpiece, best quality, score_7, year 2025, newest, smiling, , char: 制服, 部屋, 朝');

// 台帳に該当セッションが無ければ clothing/situation は空文字
const noLedger = illustrationUtils.buildFinalImagePrompt({
    comfyScenePromptTemplate: engineApi.DEFAULT_SCENE_PROMPT_TEMPLATES.krea2,
    comfyPromptPrefix: '',
    comfyCharacterPrefix: '1boy',
    comfyUseCharacterPrefix: true,
}, 'standing', null, { char: 'うみ', user: 'あなた' });
check('台帳なしは clothing/situation が空', noLedger.finalPrompt,
    'A single illustration of this exact moment: standing. 1boy - . .');
check('台帳なしの差し込み値は空', [noLedger.clothing, noLedger.situation], ['', '']);

// 未知のプレースホルダは残して一覧報告
const unknownResult = illustrationUtils.buildFinalImagePrompt({
    comfyScenePromptTemplate: 'A {scene} in {weather} with {characters} ({unknown_tag})',
    comfyPromptPrefix: '',
    comfyCharacterPrefix: '1girl',
    comfyUseCharacterPrefix: true,
}, 'rain', ledgerSample, { char: 'うみ', user: 'あなた' });
check('未知プレースホルダはそのまま残る', unknownResult.finalPrompt,
    'A rain in {weather} with 1girl ({unknown_tag})');
check('未知プレースホルダが一覧で報告される', unknownResult.unknownPlaceholders, ['{weather}', '{unknown_tag}']);

// 空テンプレート（未設定・空文字・空白のみ）は従来合成へフォールバック
[undefined, '', '   '].forEach(templateValue => {
    const legacySettings = {
        comfyPromptPrefix: 'masterpiece, best quality',
        comfyCharacterPrefix: '1girl, silver hair',
        comfyUseCharacterPrefix: true,
    };
    if (templateValue !== undefined) legacySettings.comfyScenePromptTemplate = templateValue;
    const fallback = illustrationUtils.buildFinalImagePrompt(legacySettings, 'smiling, cafe', ledgerSample, { char: 'うみ', user: 'あなた' });
    check(`空テンプレート(${JSON.stringify(templateValue)})は従来合成`, fallback.finalPrompt,
        'masterpiece, best quality, 1girl, silver hair, smiling, cafe');
    check('空テンプレートは usedSceneTemplate=false', fallback.usedSceneTemplate, false);
    check('空テンプレートは未知プレースホルダ無し', fallback.unknownPlaceholders, []);
});
const legacyCharOff = illustrationUtils.buildFinalImagePrompt({
    comfyPromptPrefix: 'masterpiece',
    comfyCharacterPrefix: '1girl',
    comfyUseCharacterPrefix: false,
    comfyScenePromptTemplate: '',
}, 'smiling', null);
check('空テンプレート+キャラトグルOFFは従来どおり共通のみ', legacyCharOff.finalPrompt, 'masterpiece, smiling');

// ── セッション別の台帳隔離 ─────────────────────────────────
state.settings = { illustrationLedger: {} };
state.currentChatId = 101;
const entryA = {
    place: 'Aの部屋', background: 'Aの窓', time: '昼',
    characters: { char: { outfit: 'A服', state: 'A状態' }, user: { outfit: 'Aユ服', state: '' } },
};
const entryB = {
    place: 'Bの城', background: '', time: '夜',
    characters: { char: { outfit: 'B鎧', state: '' }, user: { outfit: '', state: 'B疲れ' } },
};
state.settings.illustrationLedger = illustrationUtils.setLedgerForSession(state.settings.illustrationLedger, '101', entryA);
state.settings.illustrationLedger = illustrationUtils.setLedgerForSession(state.settings.illustrationLedger, '202', entryB);

check('currentSessionLedgerKey は現在のチャット ID', illustrationUtils.currentSessionLedgerKey(), '101');
check('セッション 101 の台帳', illustrationUtils.getLedgerForSession('101'), entryA);
check('セッション 202 の台帳', illustrationUtils.getLedgerForSession('202'), entryB);
check('台帳の無いセッション 303 は空', illustrationUtils.getLedgerForSession('303'), illustrationUtils.normalizeLedgerEntry(null));
check('currentChatId が null ならキーは空', (state.currentChatId = null, illustrationUtils.currentSessionLedgerKey()), '');
check('currentChatId が null の取得は空', illustrationUtils.getLedgerForSession(illustrationUtils.currentSessionLedgerKey()), illustrationUtils.normalizeLedgerEntry(null));

// 別セッションを更新しても他セッションの値は残る
const updatedA = {
    place: '更新後のA', background: '', time: '',
    characters: { char: { outfit: '', state: '' }, user: { outfit: '', state: '' } },
};
state.settings.illustrationLedger = illustrationUtils.setLedgerForSession(state.settings.illustrationLedger, '101', updatedA);
check('101 更新後', illustrationUtils.getLedgerForSession('101'), updatedA);
check('202 は影響を受けない', illustrationUtils.getLedgerForSession('202'), entryB);

// 生成時の差し込みは現在セッションの値だけを使う
state.currentChatId = '202';
const session2Prompt = illustrationUtils.buildFinalImagePrompt({
    comfyScenePromptTemplate: '{clothing} / {situation}',
    comfyPromptPrefix: '',
    comfyCharacterPrefix: '',
    comfyUseCharacterPrefix: true,
}, 'scene', illustrationUtils.getLedgerForSession(illustrationUtils.currentSessionLedgerKey()));
check('生成はセッション 202 の台帳だけを使う', session2Prompt.finalPrompt,
    'char: B鎧, user: B疲れ / Bの城, 夜');
state.currentChatId = '101';
const session1Prompt = illustrationUtils.buildFinalImagePrompt({
    comfyScenePromptTemplate: '{clothing} / {situation}',
    comfyPromptPrefix: '',
    comfyCharacterPrefix: '',
    comfyUseCharacterPrefix: true,
}, 'scene', illustrationUtils.getLedgerForSession(illustrationUtils.currentSessionLedgerKey()));
check('生成はセッション 101 の台帳だけを使う', session1Prompt.finalPrompt, '/ 更新後のA');

console.log('passed: ' + passed + ', failed: ' + failures.length);
if (failures.length) {
    console.log('\n' + failures.join('\n\n'));
    process.exit(1);
}
