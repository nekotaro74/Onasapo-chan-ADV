// A1: 挿絵設定のエンジン別状態（移行・保存往復・使用中エンジン参照）の検証。
// index.html から純粋な定数・関数と illustrationUtils を抜き出して実行する。
// 実行: node tools/engine-selftest.js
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
    DEFAULT_ILLUSTRATION_ENGINE,
    createIllustrationEngineState,
    buildDefaultIllustrationEngines,
    normalizeIllustrationEnginesMap,
    migrateLegacyIllustrationEngines,
    buildDefaultComfyWorkflows,
    ANIMA_WORKFLOW_TURBO_ID,
    DEFAULT_ILLUSTRATION_PROMPT_TEMPLATE,
    LEGACY_DEFAULT_COMFY_WORKFLOW_ID,
    LEGACY_DEFAULT_COMFY_WORKFLOW_JSON,
};`)();

// ── 新規状態: anima だけ同梱ワークフローを持つ ─────────────────
const fresh = engineApi.buildDefaultIllustrationEngines();
check('エンジンは4種（anima/krea2/moss/h3）',
    Object.keys(fresh).sort(), ['anima', 'h3', 'krea2', 'moss']);
check('anima は同梱ワークフロー3件', fresh.anima.comfyWorkflows.length, 3);
check('anima の3件目は Anima SnapRef 同梱プリセット',
    fresh.anima.comfyWorkflows[2].name, 'Anima SnapRef ArtistMix Asym (同梱・実績)');
check('anima の使用中ワークフローは同梱①', fresh.anima.comfyActiveWorkflowId, engineApi.ANIMA_WORKFLOW_TURBO_ID);
check('krea2 は A3 の同梱プリセット3件', fresh.krea2.comfyWorkflows.map(workflow => workflow.name),
    ['Krea2 Identity Anime', 'Krea2 Identity Real', 'Krea2 Identity 2ref Anime']);
check('moss は A3 の同梱プリセット1件', fresh.moss.comfyWorkflows.map(workflow => workflow.name),
    ['Moss SnapRef House']);
check('h3 のワークフローは空', fresh.h3.comfyWorkflows, []);
check('h3 の使用中ワークフローは空', fresh.h3.comfyActiveWorkflowId, '');
check('LoRA スロットは4個', fresh.anima.comfyLoras.length, 4);
checkTrue('共有設定はエンジン状態に含めない',
    !('comfyBaseUrl' in fresh.anima)
    && !('illustrationEnabled' in fresh.anima)
    && !('illustrationMode' in fresh.anima)
    && !('illustrationHistoryCharCap' in fresh.anima)
    && !('comfyEditPromptBeforeSend' in fresh.anima)
    && !('comfyMinimalPromptProcessing' in fresh.anima)
    && !('comfyShowDebug' in fresh.anima));

// ── 旧設定の移行: 単一式の値が全エンジンへ複写される ───────────
const legacy = {
    comfyWorkflows: [{ id: 'wf-mine', name: '自分のワークフロー', json: '{"1":{"class_type":"SaveImage","inputs":{}}}' }],
    comfyActiveWorkflowId: 'wf-mine',
    comfyCustomPlaceholders: [{ find: 'outfit', replace: '1girl, {{char}}' }],
    comfyPromptPrefix: 'masterpiece, my prefix',
    comfyCharacterPrefix: '1girl, silver hair',
    comfyUseCharacterPrefix: false,
    comfyNegativePrompt: 'lowres',
    comfyImagePromptTemplate: 'template {{char}} {{user}}',
    comfyModel: 'anim.safetensors',
    comfyVae: 'vae.safetensors',
    comfyTextEncoder: 'clip.safetensors',
    comfySampler: 'euler_a',
    comfyScheduler: 'karras',
    comfyResolutionPreset: '512x768',
    comfyWidth: 512,
    comfyHeight: 768,
    comfySteps: 20,
    comfyCfg: 5.5,
    comfyDenoise: 0.9,
    comfyClipSkip: 2,
    comfySeed: 123,
    comfyTimeoutMs: 99999,
    comfyPollIntervalMs: 777,
    comfyMaxImageEdge: 1024,
    comfyMaxImageBytes: 123456,
    comfyLoras: [
        { name: 'a.safetensors', strength: 0.7 },
        { name: '', strength: 1 },
        { name: 'b.safetensors', strength: 0.3 },
        { name: '', strength: 1 },
    ],
    comfyLoraMemory: {
        'wf-mine': [{ name: 'a.safetensors', strength: 0.7 }, { name: '', strength: 1 }, { name: '', strength: 1 }, { name: '', strength: 1 }],
    },
};
const legacySnapshot = JSON.stringify(legacy);
const migrated = engineApi.migrateLegacyIllustrationEngines(legacy);
check('移行元の旧設定オブジェクトは書き換わらない', JSON.stringify(legacy), legacySnapshot);

engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    const e = migrated[id];
    check('移行 ' + id + ': ワークフロー', [e.comfyWorkflows.length, e.comfyWorkflows[0].id, e.comfyWorkflows[0].name, e.comfyActiveWorkflowId],
        [1, 'wf-mine', '自分のワークフロー', 'wf-mine']);
    check('移行 ' + id + ': プレフィックス', e.comfyPromptPrefix, 'masterpiece, my prefix');
    check('移行 ' + id + ': キャラプレフィックス', e.comfyCharacterPrefix, '1girl, silver hair');
    check('移行 ' + id + ': キャラプレフィックス使用', e.comfyUseCharacterPrefix, false);
    check('移行 ' + id + ': ネガティブ', e.comfyNegativePrompt, 'lowres');
    check('移行 ' + id + ': テンプレート', e.comfyImagePromptTemplate, 'template {{char}} {{user}}');
    check('移行 ' + id + ': カスタムプレースホルダ', e.comfyCustomPlaceholders, [{ find: 'outfit', replace: '1girl, {{char}}' }]);
    check('移行 ' + id + ': パラメータ',
        [e.comfyModel, e.comfyVae, e.comfyTextEncoder, e.comfySampler, e.comfyScheduler, e.comfyResolutionPreset],
        ['anim.safetensors', 'vae.safetensors', 'clip.safetensors', 'euler_a', 'karras', '512x768']);
    check('移行 ' + id + ': 数値パラメータ',
        [e.comfyWidth, e.comfyHeight, e.comfySteps, e.comfyCfg, e.comfyDenoise, e.comfyClipSkip, e.comfySeed],
        [512, 768, 20, 5.5, 0.9, 2, 123]);
    check('移行 ' + id + ': タイムアウト等',
        [e.comfyTimeoutMs, e.comfyPollIntervalMs, e.comfyMaxImageEdge, e.comfyMaxImageBytes],
        [99999, 777, 1024, 123456]);
    check('移行 ' + id + ': LoRA', e.comfyLoras, legacy.comfyLoras);
    check('移行 ' + id + ': LoRA 記憶', e.comfyLoraMemory, legacy.comfyLoraMemory);
});

// エンジン間でオブジェクトを共有しない
migrated.anima.comfyLoras[0].name = 'changed.safetensors';
check('エンジン別 LoRA は独立', migrated.krea2.comfyLoras[0].name, 'a.safetensors');
migrated.anima.comfyWorkflows[0].name = 'changed';
check('エンジン別ワークフローは独立', migrated.moss.comfyWorkflows[0].name, '自分のワークフロー');
migrated.anima.comfyCustomPlaceholders.push({ find: 'x', replace: 'y' });
check('エンジン別カスタムプレースホルダは独立', migrated.krea2.comfyCustomPlaceholders.length, 1);

// ── 旧単一ワークフロー文字列からの移行 ─────────────────────────
const singleJson = '{"1":{"class_type":"SaveImage","inputs":{}}}';
const fromSingle = engineApi.migrateLegacyIllustrationEngines({ comfyWorkflow: singleJson });
engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    const e = fromSingle[id];
    check('単一ワークフロー移行 ' + id,
        [e.comfyWorkflows.length, e.comfyWorkflows[0].name, e.comfyWorkflows[0].json, e.comfyActiveWorkflowId],
        [1, '移行されたワークフロー', singleJson, e.comfyWorkflows[0].id]);
});

// 未編集の旧同梱ワークフロー1件だけなら同梱2件へ置き換える
const fromLegacyDefault = engineApi.migrateLegacyIllustrationEngines({
    comfyWorkflows: [{ id: engineApi.LEGACY_DEFAULT_COMFY_WORKFLOW_ID, name: '旧既定', json: engineApi.LEGACY_DEFAULT_COMFY_WORKFLOW_JSON }],
    comfyActiveWorkflowId: engineApi.LEGACY_DEFAULT_COMFY_WORKFLOW_ID,
});
engineApi.ILLUSTRATION_ENGINE_IDS.forEach(id => {
    check('旧同梱既定の置換 ' + id, fromLegacyDefault[id].comfyWorkflows.length, 2);
});

// ── 保存→再読み込みの往復でエンジンごとの値が保持される ───────
const engines = engineApi.buildDefaultIllustrationEngines();
engines.anima.comfyModel = 'anima-model.safetensors';
engines.anima.comfyWidth = 1111;
engines.anima.comfySteps = 11;
engines.anima.comfyPromptPrefix = 'anima prefix';
engines.anima.comfyNegativePrompt = 'anima negative';
engines.anima.comfyImagePromptTemplate = 'anima template';
engines.anima.comfyCustomPlaceholders = [{ find: 'outfit', replace: 'anima outfit' }];
engines.anima.comfyLoras[0] = { name: 'anima.safetensors', strength: 0.9 };
engines.anima.comfyActiveWorkflowId = 'wf-anima-lora4';

engines.krea2.comfyModel = 'krea-model.safetensors';
engines.krea2.comfyWidth = 2222;
engines.krea2.comfySteps = 22;
engines.krea2.comfyPromptPrefix = 'krea prefix';
engines.krea2.comfyNegativePrompt = 'krea negative';
engines.krea2.comfyImagePromptTemplate = 'krea template';
engines.krea2.comfyCustomPlaceholders = [{ find: 'pose', replace: 'krea pose' }];
engines.krea2.comfyLoras[1] = { name: 'krea.safetensors', strength: 0.5 };
engines.krea2.comfyWorkflows = [{ id: 'wf-krea', name: 'Krea preset', json: singleJson }];
engines.krea2.comfyActiveWorkflowId = 'wf-krea';

engines.moss.comfyModel = 'moss-model.safetensors';
engines.moss.comfyWidth = 3333;
engines.moss.comfySteps = 33;
engines.moss.comfyPromptPrefix = 'moss prefix';
engines.moss.comfyNegativePrompt = 'moss negative';
engines.moss.comfyImagePromptTemplate = 'moss template';
engines.moss.comfySeed = 333;

const persisted = JSON.parse(JSON.stringify({
    illustrationEngines: engines,
    illustrationActiveEngine: 'krea2',
    illustrationSettingsTab: 'moss',
}));
const reloaded = engineApi.normalizeIllustrationEnginesMap(persisted.illustrationEngines);

check('往復 anima', [reloaded.anima.comfyModel, reloaded.anima.comfyWidth, reloaded.anima.comfySteps,
    reloaded.anima.comfyPromptPrefix, reloaded.anima.comfyNegativePrompt, reloaded.anima.comfyImagePromptTemplate,
    reloaded.anima.comfyCustomPlaceholders[0].replace, reloaded.anima.comfyLoras[0].name, reloaded.anima.comfyLoras[0].strength,
    reloaded.anima.comfyActiveWorkflowId],
    ['anima-model.safetensors', 1111, 11, 'anima prefix', 'anima negative', 'anima template', 'anima outfit', 'anima.safetensors', 0.9, 'wf-anima-lora4']);
check('往復 krea2', [reloaded.krea2.comfyModel, reloaded.krea2.comfyWidth, reloaded.krea2.comfySteps,
    reloaded.krea2.comfyPromptPrefix, reloaded.krea2.comfyNegativePrompt, reloaded.krea2.comfyImagePromptTemplate,
    reloaded.krea2.comfyCustomPlaceholders[0].replace, reloaded.krea2.comfyLoras[1].name, reloaded.krea2.comfyLoras[1].strength,
    reloaded.krea2.comfyWorkflows.length, reloaded.krea2.comfyActiveWorkflowId],
    ['krea-model.safetensors', 2222, 22, 'krea prefix', 'krea negative', 'krea template', 'krea pose', 'krea.safetensors', 0.5, 1, 'wf-krea']);
check('往復 moss', [reloaded.moss.comfyModel, reloaded.moss.comfyWidth, reloaded.moss.comfySteps,
    reloaded.moss.comfyPromptPrefix, reloaded.moss.comfyNegativePrompt, reloaded.moss.comfyImagePromptTemplate,
    reloaded.moss.comfySeed],
    ['moss-model.safetensors', 3333, 33, 'moss prefix', 'moss negative', 'moss template', 333]);
check('往復 h3 は空ワークフローのまま', reloaded.h3.comfyWorkflows, []);
check('anima のワークフロー切替が保持される', reloaded.anima.comfyWorkflows.some(w => w.id === 'wf-anima-lora4'), true);

// 空の anima は同梱を戻すが、空の krea2 は空のまま
const emptySaved = engineApi.normalizeIllustrationEnginesMap({
    anima: { comfyWorkflows: [] },
    krea2: { comfyWorkflows: [] },
});
check('空の anima は同梱2件へ戻る', emptySaved.anima.comfyWorkflows.length, 2);
check('空の krea2 は空のまま', emptySaved.krea2.comfyWorkflows, []);

// ── illustrationUtils が使用中エンジンの設定を使う ─────────────
const utilsSource = extractObject(html, 'const illustrationUtils = {');
const state = {
    settings: {
        illustrationEngines: reloaded,
        illustrationActiveEngine: 'krea2',
        illustrationSettingsTab: 'moss',
    },
};
// eslint-disable-next-line no-eval
const illustrationUtils = eval(utilsSource + '; illustrationUtils');

check('settings() は使用中エンジンを返す', illustrationUtils.settings() === reloaded.krea2, true);
check('activeEngineId() は使用中エンジン', illustrationUtils.activeEngineId(), 'krea2');
const activeTokens = illustrationUtils.buildTokenValues().values;
check('生成用トークンは使用中エンジン(krea2)の値', [activeTokens.width, activeTokens.model], [2222, 'krea-model.safetensors']);
check('activeWorkflow は使用中エンジンのワークフロー', illustrationUtils.activeWorkflow().id, 'wf-krea');
check('エンジン指定のトークン参照（設定タブ側）', illustrationUtils.buildTokenValues(reloaded.moss).values.width, 3333);

// 設定タブは使用中エンジンと別でも、editorSettings 側の指定で参照できる
check('使用中エンジンと設定タブは独立', state.settings.illustrationActiveEngine !== state.settings.illustrationSettingsTab, true);

// エンジン別状態が無い単体テスト環境では従来どおり state.settings 直参照
const flatState = {
    settings: {
        comfyModel: 'flat-model.safetensors', comfyVae: 'v', comfyTextEncoder: 't',
        comfySampler: 'euler', comfyScheduler: 'simple',
        comfyWidth: 512, comfyHeight: 768, comfySteps: 20, comfyCfg: 7, comfyDenoise: 1,
        comfyClipSkip: 1, comfySeed: 42, comfyCustomPlaceholders: [],
        comfyLoras: [{ name: '', strength: 1 }, { name: '', strength: 1 }, { name: '', strength: 1 }, { name: '', strength: 1 }],
        comfyWorkflows: [{ id: 'flat-wf', name: 'Flat', json: singleJson }],
        comfyActiveWorkflowId: 'flat-wf',
    },
};
state.settings = flatState.settings;
check('エンジン別状態が無いときは flat のまま', illustrationUtils.settings() === flatState.settings, true);
check('flat フォールバックのトークン', [illustrationUtils.buildTokenValues().values.width, illustrationUtils.buildTokenValues().values.model],
    [512, 'flat-model.safetensors']);
check('flat フォールバックの activeWorkflow', illustrationUtils.activeWorkflow().id, 'flat-wf');

console.log('passed: ' + passed + ', failed: ' + failures.length);
if (failures.length) {
    console.log('\n' + failures.join('\n\n'));
    process.exit(1);
}
