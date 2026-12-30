// A5b: 全エンジン共通のプロンプト合成プリセット（移行・重複排除・追加/削除/選択・生成参照）の検証。
// index.html から純粋な定数・関数と illustrationUtils を抜き出して実行する。
// 実行: node tools/promptpreset-selftest.js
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

// ── エンジン状態＋プロンプトプリセットの純粋関数を抽出 ─────────
const startMarker = 'const DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE = ';
const endMarker = 'const DEFAULT_ICON_NAME_FONT_SIZE = ';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker, start);
if (start === -1 || end === -1) throw new Error('エンジン定義の抽出範囲が見つかりません');
const engineSource = html.slice(start, end);
const engineApi = new Function(engineSource + `
return {
    ILLUSTRATION_ENGINE_IDS,
    DEFAULT_ILLUSTRATION_ENGINE,
    DEFAULT_ILLUSTRATION_PROMPT_PREFIX,
    DEFAULT_ILLUSTRATION_NEGATIVE_PROMPT,
    DEFAULT_SCENE_PROMPT_TEMPLATES,
    PROMPT_PRESETS_VERSION,
    PROMPT_PRESETS_SETTING_KEY,
    buildDefaultIllustrationEngines,
    buildPromptPresetsFromEngines,
    migratePromptPresetsWithVersion,
    addPromptPresetPure,
    deletePromptPresetPure,
    selectPromptPresetPure,
    promptPresetValues,
};`)();

const state = { settings: {} };
const illustrationUtils = eval(extractObject(html, 'const illustrationUtils = {') + '; illustrationUtils');

// ── 新規インストール: 既定エンジンの現在値から同値重複を除いて作る ──
const freshEngines = engineApi.buildDefaultIllustrationEngines();
const freshPresets = engineApi.buildPromptPresetsFromEngines(freshEngines, engineApi.DEFAULT_ILLUSTRATION_ENGINE);
const freshExpected = [];
['anima', 'krea2', 'moss', 'h3'].forEach(id => {
    const e = freshEngines[id];
    const sig = JSON.stringify([e.comfyPromptPrefix, e.comfyCharacterPrefix, e.comfyNegativePrompt, e.comfyUseCharacterPrefix]);
    if (freshExpected.some(item => item.sig === sig)) return;
    const labels = { anima: 'Anima', krea2: 'Krea2', moss: 'Moss', h3: 'MiniMax H3' };
    freshExpected.push({
        sig,
        id: 'pp-' + id,
        name: labels[id],
        values: {
            commonPrefix: e.comfyPromptPrefix, charPrefix: e.comfyCharacterPrefix,
            negative: e.comfyNegativePrompt, includeCharPrefix: e.comfyUseCharacterPrefix,
        },
    });
});
check('新規は既定エンジン値から同値重複を除いた件数と名前',
    freshPresets.presets.map(p => [p.id, p.name]),
    freshExpected.map(item => [item.id, item.name]));
check('新規のアクティブは Anima のセット', freshPresets.activePromptPresetId, 'pp-anima');
check('新規プリセットの値は各既定エンジンの現在値',
    freshPresets.presets.map(p => ({
        commonPrefix: p.commonPrefix, charPrefix: p.charPrefix,
        negative: p.negative, includeCharPrefix: p.includeCharPrefix,
    })),
    freshExpected.map(item => item.values));
check('新規プリセットは常に非空', freshPresets.presets.length > 0, true);

// ── 異なる4エンジンの値からの移行: 4件作成・値保持・アクティブ引き継ぎ ──
const distinctEngines = {
    anima: {
        comfyPromptPrefix: 'anima common', comfyCharacterPrefix: 'anima char',
        comfyNegativePrompt: 'anima negative', comfyUseCharacterPrefix: true,
    },
    krea2: {
        comfyPromptPrefix: 'krea common', comfyCharacterPrefix: 'krea char',
        comfyNegativePrompt: 'krea negative', comfyUseCharacterPrefix: false,
    },
    moss: {
        comfyPromptPrefix: 'moss common', comfyCharacterPrefix: 'moss char',
        comfyNegativePrompt: 'moss negative', comfyUseCharacterPrefix: true,
    },
    h3: {
        comfyPromptPrefix: 'h3 common', comfyCharacterPrefix: 'h3 char',
        comfyNegativePrompt: 'h3 negative', comfyUseCharacterPrefix: true,
    },
};
const distinctSnapshot = JSON.stringify(distinctEngines);
const migrated = engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'krea2', null, null);
check('移行は applied=true', [migrated.applied, migrated.changed], [true, true]);
check('4エンジン別々の値から4件のプリセットを作る（名前順）',
    migrated.presets.map(p => p.name), ['Anima', 'Krea2', 'Moss', 'MiniMax H3']);
check('移行プリセットの値（データ欠損なし）', migrated.presets, [
    { id: 'pp-anima', name: 'Anima', commonPrefix: 'anima common', charPrefix: 'anima char', negative: 'anima negative', includeCharPrefix: true },
    { id: 'pp-krea2', name: 'Krea2', commonPrefix: 'krea common', charPrefix: 'krea char', negative: 'krea negative', includeCharPrefix: false },
    { id: 'pp-moss', name: 'Moss', commonPrefix: 'moss common', charPrefix: 'moss char', negative: 'moss negative', includeCharPrefix: true },
    { id: 'pp-h3', name: 'MiniMax H3', commonPrefix: 'h3 common', charPrefix: 'h3 char', negative: 'h3 negative', includeCharPrefix: true },
]);
check('移行のアクティブは以前のアクティブエンジン(krea2)対応', migrated.activePromptPresetId, 'pp-krea2');
check('移行元のエンジン状態は書き換えない', JSON.stringify(distinctEngines), distinctSnapshot);
check('アクティブが h3 なら h3 のプリセット',
    engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'h3', null, null).activePromptPresetId, 'pp-h3');
check('アクティブが不明なら先頭',
    engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'unknown', null, null).activePromptPresetId, 'pp-anima');

// ── 同値の組の重複排除（先勝ちで先頭名を残す） ──────────────
const dedupeEngines = {
    anima: {
        comfyPromptPrefix: 'same common', comfyCharacterPrefix: 'same char',
        comfyNegativePrompt: 'same negative', comfyUseCharacterPrefix: true,
    },
    krea2: {
        comfyPromptPrefix: 'same common', comfyCharacterPrefix: 'same char',
        comfyNegativePrompt: 'same negative', comfyUseCharacterPrefix: true,
    },
    moss: {
        comfyPromptPrefix: 'moss only', comfyCharacterPrefix: '',
        comfyNegativePrompt: 'moss negative', comfyUseCharacterPrefix: false,
    },
    h3: {
        comfyPromptPrefix: 'same common', comfyCharacterPrefix: 'same char',
        comfyNegativePrompt: 'same negative', comfyUseCharacterPrefix: true,
    },
};
const deduped = engineApi.migratePromptPresetsWithVersion(dedupeEngines, 0, 'krea2', null, null);
check('同値セットは先勝ちで重複排除', deduped.presets.map(p => [p.id, p.name]),
    [['pp-anima', 'Anima'], ['pp-moss', 'Moss']]);
check('重複側のエンジンがアクティブなら一致する先勝ちプリセットがアクティブ',
    deduped.activePromptPresetId, 'pp-anima');
check('全エンジン同値なら1件だけ',
    engineApi.buildPromptPresetsFromEngines({
        anima: { comfyPromptPrefix: 'c', comfyCharacterPrefix: 'x', comfyNegativePrompt: 'n', comfyUseCharacterPrefix: true },
        krea2: { comfyPromptPrefix: 'c', comfyCharacterPrefix: 'x', comfyNegativePrompt: 'n', comfyUseCharacterPrefix: true },
        moss: { comfyPromptPrefix: 'c', comfyCharacterPrefix: 'x', comfyNegativePrompt: 'n', comfyUseCharacterPrefix: true },
        h3: { comfyPromptPrefix: 'c', comfyCharacterPrefix: 'x', comfyNegativePrompt: 'n', comfyUseCharacterPrefix: true },
    }, 'moss').presets.map(p => p.name), ['Anima']);

// ── 既存リストがある場合は移行（上書き）しない ─────────────
const existingList = [
    { id: 'user-a', name: '自分A', commonPrefix: 'A common', charPrefix: 'A char', negative: 'A neg', includeCharPrefix: true },
    { id: 'user-b', name: '自分B', commonPrefix: 'B common', charPrefix: 'B char', negative: 'B neg', includeCharPrefix: false },
];
const existingSnapshot = JSON.stringify(existingList);
const preserved = engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'krea2', existingList, 'user-b');
check('既存 promptPresets は旧バージョンでも上書きしない', preserved.presets, existingList);
check('既存リスト自体が変化しない', JSON.stringify(existingList), existingSnapshot);
check('既存のアクティブが有効なら保持', preserved.activePromptPresetId, 'user-b');
check('既存のアクティブが無効なら先頭', engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'krea2', existingList, 'nope').activePromptPresetId, 'user-a');
check('既存リストでは applied=false（移行を再実行しない）', [preserved.applied, preserved.changed], [false, false]);
const afterMarker = engineApi.migratePromptPresetsWithVersion(distinctEngines, engineApi.PROMPT_PRESETS_VERSION, 'moss', null, null);
check('バージョンマーカー済みなら移行を再実行しない', [afterMarker.applied, afterMarker.presets.length], [false, 0]);

// ── 追加 / 削除 / 選択の流れ ───────────────────────────────
const flowStart = engineApi.migratePromptPresetsWithVersion(distinctEngines, 0, 'moss', null, null);
check('追加前のアクティブは Moss', flowStart.activePromptPresetId, 'pp-moss');
const added = engineApi.addPromptPresetPure(flowStart.presets, flowStart.activePromptPresetId, {
    name: 'Moss', commonPrefix: 'new common', charPrefix: 'new char', negative: 'new neg', includeCharPrefix: false,
});
check('追加で1件増えて新しいプリセットがアクティブ',
    [added.presets.length, added.activePromptPresetId, added.preset.id, added.preset.name],
    [5, added.preset.id, 'pp-custom-1', 'Moss (2)']);
check('追加プリセットに現在のエディタ値が入る',
    [added.preset.commonPrefix, added.preset.charPrefix, added.preset.negative, added.preset.includeCharPrefix],
    ['new common', 'new char', 'new neg', false]);
const added2 = engineApi.addPromptPresetPure(added.presets, added.activePromptPresetId, {
    name: 'Moss', commonPrefix: 'third', charPrefix: '', negative: '', includeCharPrefix: true,
});
check('追加ごとに id は一意', [added2.preset.id, added2.presets.length], ['pp-custom-2', 6]);

// アクティブを削除すると残りの先頭がアクティブになる
const deletedActive = engineApi.deletePromptPresetPure(added2.presets, 'pp-custom-2', 'pp-custom-2');
check('アクティブ削除で1件減る', deletedActive.deleted, true);
check('アクティブ削除後は残りの先頭がアクティブ', deletedActive.activePromptPresetId, 'pp-anima');
check('削除対象だけが消える', deletedActive.presets.some(p => p.id === 'pp-custom-2'), false);
check('残り件数', deletedActive.presets.length, 5);
// 先頭以外をアクティブにして削除した場合も残りの先頭へ
const deletedMiddle = engineApi.deletePromptPresetPure(flowStart.presets, 'pp-krea2', 'pp-krea2');
check('途中のアクティブ削除後も残りの先頭', [deletedMiddle.deleted, deletedMiddle.activePromptPresetId, deletedMiddle.presets.length],
    [true, 'pp-anima', 3]);
// 1件だけのときは削除しない
const single = engineApi.migratePromptPresetsWithVersion(dedupeEngines, 0, 'anima', null, null);
check('1件だけの場合モデル作成（前提）', single.presets.length, 2);
const onlyOne = [single.presets[0]];
const deleteBlocked = engineApi.deletePromptPresetPure(onlyOne, onlyOne[0].id, onlyOne[0].id);
check('1件だけのときは削除しない', [deleteBlocked.deleted, deleteBlocked.presets.length, deleteBlocked.activePromptPresetId],
    [false, 1, onlyOne[0].id]);
check('選択は既存 id を返す', engineApi.selectPromptPresetPure(flowStart.presets, 'pp-moss'), 'pp-moss');
check('存在しない選択は先頭へ', engineApi.selectPromptPresetPure(flowStart.presets, 'missing'), 'pp-anima');

// ── 生成: 全エンジンでアクティブなプリセットの値を使う ──────
const testPresets = [
    { id: 'p-anima', name: 'Anima', commonPrefix: 'ANIMA_COMMON', charPrefix: 'anima girl', negative: 'anima neg', includeCharPrefix: true },
    { id: 'p-krea', name: 'Krea2', commonPrefix: 'KREA_COMMON', charPrefix: 'krea girl', negative: 'krea neg', includeCharPrefix: true },
    { id: 'p-moss', name: 'Moss', commonPrefix: 'MOSS_COMMON', charPrefix: 'moss girl', negative: 'moss neg', includeCharPrefix: true },
];
state.settings = {
    promptPresets: testPresets,
    activePromptPresetId: 'p-moss',
    illustrationActiveEngine: 'krea2',
};
// 非アクティブエンジン(krea2)の設定に旧 per-engine 値を入れても生成は使わない
const kreaLegacySettings = {
    comfyPromptPrefix: 'LEGACY_COMMON_SHOULD_NOT_APPEAR',
    comfyCharacterPrefix: 'LEGACY_CHAR_SHOULD_NOT_APPEAR',
    comfyUseCharacterPrefix: true,
    comfyNegativePrompt: 'LEGACY_NEGATIVE_SHOULD_NOT_APPEAR',
    comfyScenePromptTemplate: '{scene} / {characters}',
};
const ledger = {
    place: '部屋', background: '窓', time: '夜',
    characters: { char: { outfit: '服', state: '状態' }, user: { outfit: '', state: '' } },
};
const sceneResult = illustrationUtils.buildFinalImagePrompt(kreaLegacySettings, 'smiling', ledger, { char: 'うみ', user: 'あなた' });
check('シーンテンプレートの {characters} はアクティブプリセットのキャラプレフィックス',
    sceneResult.finalPrompt, 'smiling / moss girl');
checkTrue('アクティブプリセットの値が旧エンジン値を上書き', !sceneResult.finalPrompt.includes('LEGACY'));
const fallbackResult = illustrationUtils.buildFinalImagePrompt(Object.assign({}, kreaLegacySettings, {
    comfyScenePromptTemplate: '',
}), 'smiling', ledger, { char: 'うみ', user: 'あなた' });
check('空シーンテンプレートの合成もアクティブプリセットの共通→キャラ→キーワード',
    fallbackResult.finalPrompt, 'MOSS_COMMON, moss girl, smiling');
checkTrue('合成に旧エンジンの共通プレフィックスを使わない',
    !fallbackResult.finalPrompt.includes('LEGACY_COMMON_SHOULD_NOT_APPEAR'));
const animaLegacySettings = {
    comfyPromptPrefix: 'ANIMA_LEGACY', comfyCharacterPrefix: 'ANIMA_LEGACY_CHAR',
    comfyUseCharacterPrefix: true, comfyNegativePrompt: 'ANIMA_LEGACY_NEG',
    comfyScenePromptTemplate: '{scene} / {characters}',
};
check('別エンジン(anima)でも同じアクティブプリセットを使う',
    illustrationUtils.buildFinalImagePrompt(animaLegacySettings, 'standing', ledger).finalPrompt,
    'standing / moss girl');
check('%negative_prompt% の元もアクティブプリセット（非アクティブエンジンでも）',
    illustrationUtils.resolveNegativePrompt(kreaLegacySettings), 'moss neg');
check('アクティブプリセットのトグル OFF なら {characters} は空',
    (() => {
        state.settings.promptPresets = testPresets.map(p => p.id === 'p-moss'
            ? Object.assign({}, p, { includeCharPrefix: false }) : p);
        const r = illustrationUtils.buildFinalImagePrompt(kreaLegacySettings, 'smiling', ledger);
        const fallback = illustrationUtils.buildFinalImagePrompt(Object.assign({}, kreaLegacySettings, {
            comfyScenePromptTemplate: '',
        }), 'smiling', ledger);
        return [r.finalPrompt, fallback.finalPrompt];
    })(),
    ['smiling /', 'MOSS_COMMON, smiling']);
// プリセットを切り替えると生成結果も切り替わる
state.settings.promptPresets = testPresets;
state.settings.activePromptPresetId = 'p-krea';
check('アクティブプリセット切替で生成プロンプトが変わる',
    illustrationUtils.buildFinalImagePrompt(kreaLegacySettings, 'smiling', ledger).finalPrompt,
    'smiling / krea girl');
check('アクティブプリセット切替でネガティブも変わる',
    illustrationUtils.resolveNegativePrompt(kreaLegacySettings), 'krea neg');

// ── UI 構造・保存・読み込みの静的確認 ────────────────────────
const sharedIndex = html.indexOf('id="prompt-preset-select"');
const tabsIndex = html.indexOf('id="illustration-engine-tabs"');
const panelStart = html.indexOf('id="illustration-engine-panel"');
const panelEnd = html.indexOf('id="illustration-engine-placeholder"');
checkTrue('プリセット UI（select/name/追加/削除）が存在する',
    html.includes('id="prompt-preset-select"')
    && html.includes('id="prompt-preset-name"')
    && html.includes('id="prompt-preset-add-btn"')
    && html.includes('id="prompt-preset-delete-btn"')
    && html.includes('>追加</button>')
    && html.includes('>削除</button>'));
checkTrue('削除ボタンは初期状態で disabled 属性を持つ',
    /id="prompt-preset-delete-btn"[^>]*disabled/.test(html));
checkTrue('プロンプト合成セクションはエンジンタブの外（共有エリア）にある',
    sharedIndex !== -1 && tabsIndex !== -1 && panelStart !== -1 && sharedIndex < tabsIndex && sharedIndex < panelStart);
const panelHtml = (panelStart !== -1 && panelEnd !== -1) ? html.slice(panelStart, panelEnd) : '';
checkTrue('エンジンタブ内にプロンプト合成の入力欄は無い',
    panelHtml.length > 0
    && !panelHtml.includes('id="comfy-prompt-prefix"')
    && !panelHtml.includes('id="comfy-character-prefix"')
    && !panelHtml.includes('id="comfy-negative-prompt"')
    && !panelHtml.includes('id="comfy-use-character-prefix-toggle"'));
checkTrue('シーンテンプレートと挿絵生成用プロンプトはエンジンタブ内に残る',
    panelHtml.includes('id="comfy-scene-prompt-template"')
    && panelHtml.includes('id="comfy-image-prompt-template"'));
checkTrue('共有エリアのプロンプト合成に 3 テキストエリアとトグルがある',
    html.slice(0, panelStart).includes('id="comfy-prompt-prefix"')
    && html.slice(0, panelStart).includes('id="comfy-character-prefix"')
    && html.slice(0, panelStart).includes('id="comfy-negative-prompt"')
    && html.slice(0, panelStart).includes('id="comfy-use-character-prefix-toggle"'));
checkTrue('既定設定に promptPresets / activePromptPresetId / バージョンマーカーがある',
    /promptPresets:\s*DEFAULT_PROMPT_PRESETS_STATE\.presets/.test(html)
    && /activePromptPresetId:\s*DEFAULT_PROMPT_PRESETS_STATE\.activePromptPresetId/.test(html)
    && /promptPresetsVersion:\s*PROMPT_PRESETS_VERSION/.test(html));
checkTrue('読み込み時に既存 promptPresets を渡して移行を呼ぶ',
    html.includes('migratePromptPresetsWithVersion(')
    && html.includes('existingPromptPresets')
    && html.includes('state.settings.promptPresets = promptPresetSync.presets'));
checkTrue('保存時に promptPresets と activePromptPresetId を保存する',
    html.includes('newSettings.promptPresets = state.settings.promptPresets')
    && html.includes('newSettings.activePromptPresetId = state.settings.activePromptPresetId')
    && html.includes("this.saveSetting('promptPresets', state.settings.promptPresets)"));
checkTrue('削除ボタンは1件のとき無効にする制御がある',
    html.includes('elements.promptPresetDeleteBtn.disabled = presets.length <= 1'));
checkTrue('生成経路のネガティブはアクティブプリセット解決を使う',
    html.includes('const negativePrompt = illustrationUtils.resolveNegativePrompt(engineSettings);'));

console.log('passed: ' + passed + ', failed: ' + failures.length);
if (failures.length) {
    console.log('\n' + failures.join('\n\n'));
    process.exit(1);
}
