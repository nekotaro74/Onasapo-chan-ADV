// A5c: 挿絵生成用プロンプトのテンプレートプリセット（エンジン別・移行・追加/削除/選択・生成参照）の検証。
// index.html から純粋な定数・関数と illustrationUtils を抜き出して実行する。
// 実行: node tools/templatepreset-selftest.js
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

// ── エンジン状態＋テンプレートプリセットの純粋関数を抽出 ─────────
const startMarker = 'const DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE = ';
const endMarker = 'const DEFAULT_ICON_NAME_FONT_SIZE = ';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker, start);
if (start === -1 || end === -1) throw new Error('エンジン定義の抽出範囲が見つかりません');
const engineSource = html.slice(start, end);
const engineApi = new Function(engineSource + `
return {
    ILLUSTRATION_ENGINE_IDS,
    DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE,
    TEMPLATE_PRESETS_VERSION,
    TEMPLATE_PRESETS_SETTING_KEY,
    CURRENT_TEMPLATE_PRESET_NAME,
    createIllustrationEngineState,
    buildDefaultIllustrationEngines,
    normalizeIllustrationEnginesMap,
    migrateLegacyIllustrationEngines,
    buildFreshTemplatePresetsForEngine,
    buildMigratedTemplatePresetsForEngine,
    syncTemplatePresetsWithVersion,
    resolveIllustrationPromptTemplate,
    addTemplatePresetPure,
    deleteTemplatePresetPure,
    selectTemplatePresetPure,
    findTemplatePresetById,
    normalizeTemplatePresetList,
};`)();

const state = { settings: {} };
const illustrationUtils = (function (resolveIllustrationPromptTemplate) {
    // eslint-disable-next-line no-eval
    return eval(extractObject(html, 'const illustrationUtils = {') + '; illustrationUtils');
})(engineApi.resolveIllustrationPromptTemplate);

const KREA2_ANIME = "Write one English paragraph as the prompt for an anime-style image-editing model. Describe only the scene from the conversation in natural English sentences: the pose, action, expression, clothing and location, as a Japanese anime illustration. Do not describe the person's face or hair; their appearance is given separately and must stay exactly the same as the reference image. No tag lists. Output only the paragraph.";
const KREA2_REAL = "Write one English paragraph as the prompt for a photorealistic image-editing model. Describe only the scene from the conversation in natural English sentences: the pose, action, expression, clothing and location, as a realistic photograph with natural skin texture and real lighting. Never use anime, illustration or tag-style vocabulary. Do not describe the person's face or hair; their appearance is given separately and must stay exactly the same person as the reference photo. Output only the paragraph.";
const MOSS_ANIME = "Write the illustration prompt as direct English descriptions of only what is visible in the scene: who is where, pose, expression, clothing and background, as a Japanese anime illustration. Do not describe the person's face or hair; their appearance is given separately and must stay the same as the reference image. No unseen details, no inner feelings, no tag lists. Output only the prompt text.";
const MOSS_REAL = "Write the image prompt as direct English descriptions of only what is visible in the scene: who is where, pose, expression, clothing and background, as a photorealistic photograph. Do not describe the person's face or hair; their appearance is given separately and must stay exactly the same person as the reference photo. No unseen details, no inner feelings, no anime or tag-style vocabulary. Output only the prompt text.";

// ── 新規インストール: エンジン別の初期シード ─────────────────
const fresh = engineApi.buildDefaultIllustrationEngines();
check('新規 anima は1件（今日の既定テンプレート・アクティブ）', {
    count: fresh.anima.promptTemplatePresets.length,
    active: fresh.anima.activePromptTemplatePresetId === fresh.anima.promptTemplatePresets[0].id,
    text: fresh.anima.promptTemplatePresets[0].text,
}, { count: 1, active: true, text: engineApi.DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE });

check('新規 krea2 は2件の名前付き既定', fresh.krea2.promptTemplatePresets.map(p => p.name),
    ['Krea2 アニメ系', 'Krea2 リアル系']);
check('新規 krea2 アニメ系の本文が正本と一致', fresh.krea2.promptTemplatePresets[0].text, KREA2_ANIME);
check('新規 krea2 リアル系の本文が正本と一致', fresh.krea2.promptTemplatePresets[1].text, KREA2_REAL);
check('新規 krea2 はアニメ系がアクティブ', fresh.krea2.activePromptTemplatePresetId, fresh.krea2.promptTemplatePresets[0].id);
check('新規 krea2 の id は一意', new Set(fresh.krea2.promptTemplatePresets.map(p => p.id)).size, 2);

check('新規 moss は2件の名前付き既定', fresh.moss.promptTemplatePresets.map(p => p.name),
    ['Moss アニメ系', 'Moss リアル系']);
check('新規 moss アニメ系の本文が正本と一致', fresh.moss.promptTemplatePresets[0].text, MOSS_ANIME);
check('新規 moss リアル系の本文が正本と一致', fresh.moss.promptTemplatePresets[1].text, MOSS_REAL);
check('新規 moss はアニメ系がアクティブ', fresh.moss.activePromptTemplatePresetId, fresh.moss.promptTemplatePresets[0].id);
check('新規 moss の id は一意', new Set(fresh.moss.promptTemplatePresets.map(p => p.id)).size, 2);

check('新規 h3 は1件（今日の挙動）', {
    count: fresh.h3.promptTemplatePresets.length,
    active: fresh.h3.activePromptTemplatePresetId === fresh.h3.promptTemplatePresets[0].id,
    text: fresh.h3.promptTemplatePresets[0].text,
}, { count: 1, active: true, text: engineApi.DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE });

engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    fresh[id].promptTemplatePresets.forEach(p => {
        checkTrue('プリセット形 ' + id + '/' + p.id, typeof p.id === 'string' && typeof p.name === 'string' && typeof p.text === 'string');
    });
});

// ── 既存インストールの移行: 現在のテンプレートを '現在の設定' として保持し既定を追加 ──
const legacyRaw = {
    anima: { comfyImagePromptTemplate: 'USER ANIMA TEMPLATE' },
    krea2: { comfyImagePromptTemplate: 'USER KREA TEMPLATE' },
    moss: { comfyImagePromptTemplate: 'USER MOSS TEMPLATE' },
    h3: { comfyImagePromptTemplate: 'USER H3 TEMPLATE' },
};
const migEngines = engineApi.normalizeIllustrationEnginesMap(legacyRaw);
const migResult = engineApi.syncTemplatePresetsWithVersion(migEngines, 0);
check('移行は適用される', [migResult.applied, migResult.changed, migResult.version],
    [true, true, engineApi.TEMPLATE_PRESETS_VERSION]);

const legacyTexts = {
    anima: 'USER ANIMA TEMPLATE',
    krea2: 'USER KREA TEMPLATE',
    moss: 'USER MOSS TEMPLATE',
    h3: 'USER H3 TEMPLATE',
};
engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    const e = migEngines[id];
    check('移行 ' + id + ': 先頭は現在の設定', [e.promptTemplatePresets[0].name, e.promptTemplatePresets[0].text],
        [engineApi.CURRENT_TEMPLATE_PRESET_NAME, legacyTexts[id]]);
    check('移行 ' + id + ': 現在の設定がアクティブ', e.activePromptTemplatePresetId, e.promptTemplatePresets[0].id);
    check('移行 ' + id + ': comfyImagePromptTemplate も維持', e.comfyImagePromptTemplate, legacyTexts[id]);
});
check('移行 krea2: 現在の設定＋新既定2件が並ぶ', migEngines.krea2.promptTemplatePresets.map(p => p.name),
    ['現在の設定', 'Krea2 アニメ系', 'Krea2 リアル系']);
check('移行 krea2: 追加既定の本文も正本と一致',
    [migEngines.krea2.promptTemplatePresets[1].text, migEngines.krea2.promptTemplatePresets[2].text],
    [KREA2_ANIME, KREA2_REAL]);
check('移行 moss: 現在の設定＋新既定2件が並ぶ', migEngines.moss.promptTemplatePresets.map(p => p.name),
    ['現在の設定', 'Moss アニメ系', 'Moss リアル系']);
check('移行 moss: 追加既定の本文も正本と一致',
    [migEngines.moss.promptTemplatePresets[1].text, migEngines.moss.promptTemplatePresets[2].text],
    [MOSS_ANIME, MOSS_REAL]);
check('移行 anima: 現在の設定のみ', migEngines.anima.promptTemplatePresets.map(p => p.name), ['現在の設定']);
check('移行 h3: 現在の設定のみ', migEngines.h3.promptTemplatePresets.map(p => p.name), ['現在の設定']);

// 旧単一式からの移行でも同じ
const legacyMigrated = engineApi.migrateLegacyIllustrationEngines({ comfyImagePromptTemplate: 'LEGACY QUIET' });
engineApi.syncTemplatePresetsWithVersion(legacyMigrated, 0);
engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    check('旧形式移行 ' + id + ': 現在の設定がアクティブ',
        [legacyMigrated[id].promptTemplatePresets[0].name, legacyMigrated[id].promptTemplatePresets[0].text,
            legacyMigrated[id].activePromptTemplatePresetId === legacyMigrated[id].promptTemplatePresets[0].id],
        [engineApi.CURRENT_TEMPLATE_PRESET_NAME, 'LEGACY QUIET', true]);
});
check('旧形式移行 krea2: 既定が後ろへ追加', legacyMigrated.krea2.promptTemplatePresets.length, 3);
check('旧形式移行 moss: 既定が後ろへ追加', legacyMigrated.moss.promptTemplatePresets.length, 3);

// ── 既存プリセットは上書きも削除もしない／移行は再実行されない ──────
const userPresets = [
    { id: 'user-1', name: 'ユーザーA', text: 'USER A' },
    { id: 'user-2', name: 'ユーザーB', text: 'USER B' },
];
const existingEngines = {
    anima: { promptTemplatePresets: JSON.parse(JSON.stringify(userPresets)), activePromptTemplatePresetId: 'user-2', comfyImagePromptTemplate: 'USER A' },
    krea2: { promptTemplatePresets: JSON.parse(JSON.stringify(userPresets)), activePromptTemplatePresetId: 'user-1' },
    moss: { promptTemplatePresets: JSON.parse(JSON.stringify(userPresets)), activePromptTemplatePresetId: 'user-1' },
    h3: { promptTemplatePresets: JSON.parse(JSON.stringify(userPresets)), activePromptTemplatePresetId: 'user-1' },
};
const existingResult = engineApi.syncTemplatePresetsWithVersion(existingEngines, 0);
check('既存プリセットはそのまま（上書きなし）', existingEngines.krea2.promptTemplatePresets, userPresets);
check('既存プリセットはそのまま（アクティブ維持）', existingEngines.anima.activePromptTemplatePresetId, 'user-2');
check('既存プリセットありなら changed=false', [existingResult.applied, existingResult.changed], [true, false]);

// マーカーが最新なら二度と再実行しない（ユーザーが既定を消しても復活しない）
const secondSync = engineApi.syncTemplatePresetsWithVersion(migEngines, engineApi.TEMPLATE_PRESETS_VERSION);
check('2回目の同期は no-op', [secondSync.applied, secondSync.changed], [false, false]);
check('2回目の同期後もプリセット不変', migEngines.krea2.promptTemplatePresets.length, 3);

// ユーザーが既定を削除して保存した後、再読み込み相当（normalize→同期）で復活しない
const afterDeleteEngines = JSON.parse(JSON.stringify(migEngines));
afterDeleteEngines.krea2.promptTemplatePresets = afterDeleteEngines.krea2.promptTemplatePresets.filter(p => p.name !== 'Krea2 リアル系');
const reloadedAfterDelete = engineApi.normalizeIllustrationEnginesMap(afterDeleteEngines);
const reloadSync = engineApi.syncTemplatePresetsWithVersion(reloadedAfterDelete, engineApi.TEMPLATE_PRESETS_VERSION);
check('再読み込み後の同期は no-op', [reloadSync.applied, reloadSync.changed], [false, false]);
check('削除した既定は復活しない', reloadedAfterDelete.krea2.promptTemplatePresets.map(p => p.name),
    ['現在の設定', 'Krea2 アニメ系']);
check('ユーザー編集した本文も保持', (() => {
    const edited = JSON.parse(JSON.stringify(afterDeleteEngines));
    edited.anima.promptTemplatePresets[0].text = 'EDITED BY USER';
    const reloaded = engineApi.normalizeIllustrationEnginesMap(edited);
    engineApi.syncTemplatePresetsWithVersion(reloaded, engineApi.TEMPLATE_PRESETS_VERSION);
    return reloaded.anima.promptTemplatePresets[0].text;
})(), 'EDITED BY USER');

// バージョンが古くても既存プリセットは上書きしない
const oldVersionUser = JSON.parse(JSON.stringify(afterDeleteEngines));
engineApi.syncTemplatePresetsWithVersion(oldVersionUser, 0);
check('古いバージョン番号でも既存プリセットを上書きしない', oldVersionUser.anima.promptTemplatePresets[0].text, 'USER ANIMA TEMPLATE');

// ── 生成はアクティブなプリセットの本文を使う ───────────────────
state.settings = {
    illustrationEngines: fresh,
    illustrationActiveEngine: 'krea2',
};
check('生成: krea2 はアクティブ（アニメ系）の本文', illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), KREA2_ANIME);
fresh.krea2.activePromptTemplatePresetId = fresh.krea2.promptTemplatePresets[1].id;
check('生成: プリセットを切り替えると本文も切り替わる', illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), KREA2_REAL);
fresh.krea2.activePromptTemplatePresetId = fresh.krea2.promptTemplatePresets[0].id;
check('生成: 非アクティブ（リアル系）の本文は使わない',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()) !== KREA2_REAL, true);

state.settings.illustrationActiveEngine = 'moss';
check('生成: moss アニメ系がアクティブ',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), MOSS_ANIME);
fresh.moss.activePromptTemplatePresetId = fresh.moss.promptTemplatePresets[1].id;
check('生成: moss リアル系へ切替',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), MOSS_REAL);
fresh.moss.activePromptTemplatePresetId = fresh.moss.promptTemplatePresets[0].id;

state.settings.illustrationActiveEngine = 'anima';
check('生成: anima は既定テンプレート',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), engineApi.DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE);

// 編集した本文がアクティブなら生成に反映される
fresh.anima.promptTemplatePresets[0].text = 'CUSTOM ACTIVE TEXT';
check('生成: アクティブ本文の編集が反映',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), 'CUSTOM ACTIVE TEXT');

// 移行後は「現在の設定」（ユーザーの旧テンプレート）が使われる
state.settings = { illustrationEngines: migEngines, illustrationActiveEngine: 'krea2' };
check('生成: 移行直後は現在の設定が使われる',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), 'USER KREA TEMPLATE');

// プリセット未導入（単体テストの直書き）は従来の comfyImagePromptTemplate にフォールバック
const flatEngine = { comfyImagePromptTemplate: 'FLAT TEMPLATE' };
check('フォールバック: プリセット無しは comfyImagePromptTemplate',
    illustrationUtils.resolvePromptTemplate(flatEngine), 'FLAT TEMPLATE');
state.settings = { comfyImagePromptTemplate: 'FLAT DIRECT' };
check('フォールバック: エンジン状態無しは state.settings 直書き',
    illustrationUtils.resolvePromptTemplate(illustrationUtils.settings()), 'FLAT DIRECT');
check('空の本文は既定テンプレートへフォールバック',
    illustrationUtils.resolvePromptTemplate({ promptTemplatePresets: [{ id: 'x', name: 'x', text: '' }], activePromptTemplatePresetId: 'x' }),
    engineApi.DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE);

// ── 追加・選択・削除の流れ ─────────────────────────────────────
const flowStart = {
    presets: fresh.krea2.promptTemplatePresets.map(p => Object.assign({}, p)),
    activePromptTemplatePresetId: fresh.krea2.activePromptTemplatePresetId,
};
const added = engineApi.addTemplatePresetPure(flowStart.presets, flowStart.activePromptTemplatePresetId, {
    name: '自分のプリセット',
    text: 'CURRENT EDITOR TEXT',
});
check('追加: 新しいプリセットができる', [added.added, added.presets.length], [true, 3]);
check('追加: 名前と本文は現在のエディタ値', [added.preset.name, added.preset.text],
    ['自分のプリセット', 'CURRENT EDITOR TEXT']);
check('追加: 新しいプリセットがアクティブになる', added.activePromptTemplatePresetId, added.preset.id);
check('追加: 元のプリセットは残る', added.presets.slice(0, 2).map(p => p.name), ['Krea2 アニメ系', 'Krea2 リアル系']);
const addedDup = engineApi.addTemplatePresetPure(added.presets, added.activePromptTemplatePresetId, {
    name: '自分のプリセット', text: 'TEXT 2',
});
check('追加: 同名は連番で回避', addedDup.preset.name, '自分のプリセット (2)');
check('追加: 空名は既定名', engineApi.addTemplatePresetPure(flowStart.presets, flowStart.activePromptTemplatePresetId, { name: '', text: 'x' }).preset.name,
    '新しいプリセット');

const selected = engineApi.selectTemplatePresetPure(added.presets, added.presets[1].id);
check('選択: 既存 id を返す', selected, added.presets[1].id);
check('選択: 存在しない id は先頭へ', engineApi.selectTemplatePresetPure(added.presets, 'missing'), added.presets[0].id);
check('選択: find で引ける', engineApi.findTemplatePresetById(added.presets, added.presets[2].id).text, 'CURRENT EDITOR TEXT');

// 追加した3件目（アクティブ）を削除 → 残りの先頭がアクティブ
const deletedActiveCustom = engineApi.deleteTemplatePresetPure(added.presets, added.preset.id, added.preset.id);
check('削除: アクティブ削除は残りの先頭がアクティブ', [deletedActiveCustom.deleted, deletedActiveCustom.presets.length,
    deletedActiveCustom.activePromptTemplatePresetId], [true, 2, added.presets[0].id]);
// 先頭（アクティブ）を削除 → 残りの先頭（リアル系）がアクティブ
const deletedFirst = engineApi.deleteTemplatePresetPure(flowStart.presets, flowStart.presets[0].id, flowStart.presets[0].id);
check('削除: 先頭アクティブ削除は次のプリセットへ', [deletedFirst.deleted, deletedFirst.activePromptTemplatePresetId,
    deletedFirst.presets.map(p => p.name)], [true, flowStart.presets[1].id, ['Krea2 リアル系']]);
// 非アクティブを対象に削除してもアクティブは維持
const deletedInactive = engineApi.deleteTemplatePresetPure(flowStart.presets, flowStart.presets[0].id, flowStart.presets[1].id);
check('削除: 非アクティブ削除はアクティブ維持', [deletedInactive.activePromptTemplatePresetId,
    deletedInactive.presets.length], [flowStart.presets[0].id, 1]);
// 1件だけのときは削除しない
const onlyOne = [flowStart.presets[0]];
const blocked = engineApi.deleteTemplatePresetPure(onlyOne, onlyOne[0].id, onlyOne[0].id);
check('削除: 1件だけのときは削除しない', [blocked.deleted, blocked.presets.length,
    blocked.activePromptTemplatePresetId], [false, 1, onlyOne[0].id]);

// 移行結果から追加 → 削除 → 選択しても既定と現在の設定が壊れない
const mixed = engineApi.addTemplatePresetPure(migEngines.krea2.promptTemplatePresets, migEngines.krea2.activePromptTemplatePresetId,
    { name: '追加', text: 'ADDED' });
check('移行後も追加できる', mixed.presets.length, 4);
const mixedDeleted = engineApi.deleteTemplatePresetPure(mixed.presets, mixed.activePromptTemplatePresetId, mixed.activePromptTemplatePresetId);
check('移行後の追加削除で現在の設定が先頭', [mixedDeleted.deleted,
    mixedDeleted.presets.map(p => p.name)], [true, ['現在の設定', 'Krea2 アニメ系', 'Krea2 リアル系']]);

// ── 正規化・静的確認 ─────────────────────────────────────────
const normalized = engineApi.normalizeTemplatePresetList([
    { id: 'a', name: ' A ', text: 'T' }, { id: 'a', name: '', text: 123 }, null,
]);
check('正規化: 重複 id 回避・空名補完・text を文字列化', normalized,
    [{ id: 'a', name: 'A', text: 'T' }, { id: 'a-2', name: 'プリセット 2', text: '' }]);

const panelStart = html.indexOf('id="illustration-engine-panel"');
const panelEnd = html.indexOf('id="illustration-engine-placeholder"');
const panelHtml = (panelStart !== -1 && panelEnd !== -1) ? html.slice(panelStart, panelEnd) : '';
checkTrue('エンジンタブ内にテンプレートプリセット UI（select/name/追加/削除）がある',
    panelHtml.includes('id="template-preset-select"')
    && panelHtml.includes('id="template-preset-name"')
    && panelHtml.includes('id="template-preset-add-btn"')
    && panelHtml.includes('id="template-preset-delete-btn"')
    && panelHtml.includes('>追加</button>')
    && panelHtml.includes('>削除</button>'));
checkTrue('テンプレートプリセットの削除ボタンは初期状態で disabled',
    /id="template-preset-delete-btn"[^>]*disabled/.test(html));
checkTrue('テンプレートプリセットは既存の挿絵生成用プロンプト欄と同じ区画にある',
    panelHtml.indexOf('id="template-preset-select"') < panelHtml.indexOf('id="comfy-image-prompt-template"'));
checkTrue('生成経路はアクティブなテンプレートプリセット解決を使う',
    html.includes('illustrationUtils.resolvePromptTemplate(engineSettings)'));
checkTrue('既定設定に templatePresetsVersion マーカーがある',
    /templatePresetsVersion:\s*TEMPLATE_PRESETS_VERSION/.test(html)
    && /TEMPLATE_PRESETS_SETTING_KEY = 'templatePresetsVersion'/.test(html));
checkTrue('読み込み時に syncTemplatePresetsWithVersion を保存済みバージョン付きで呼ぶ',
    html.includes('syncTemplatePresetsWithVersion(') && html.includes('savedTemplatePresetsVersion'));
checkTrue('UI はアクティブ編集・追加・削除・選択を実装している',
    html.includes('elements.comfyImagePromptTemplateTextarea.value = activeTemplatePreset')
    && html.includes('addTemplatePresetFromEditor()')
    && html.includes('deleteActiveTemplatePreset()')
    && html.includes('selectTemplatePreset(id)'));
checkTrue('削除ボタンは1件のとき無効にする制御がある',
    html.includes('elements.templatePresetDeleteBtn.disabled = presets.length <= 1'));
checkTrue('テキストエリアはアクティブなプリセットを編集し comfyImagePromptTemplate へ同期する',
    html.includes('activeTemplatePreset.text = elements.comfyImagePromptTemplateTextarea.value'));

console.log('passed: ' + passed + ', failed: ' + failures.length);
if (failures.length) {
    console.log('\n' + failures.join('\n\n'));
    process.exit(1);
}
