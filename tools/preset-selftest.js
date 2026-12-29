// A3: 同梱実績プリセット（Krea2 x3 / Moss x1）の追加・重複防止・ユーザーワークフロー保護の検証。
// index.html から純粋な定数・関数と illustrationUtils を抜き出して実行する。
// 実行: node tools/preset-selftest.js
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
    BUNDLED_PRESETS_VERSION,
    BUNDLED_PRESETS_SETTING_KEY,
    BUNDLED_ILLUSTRATION_PRESETS,
    buildDefaultIllustrationEngines,
    createIllustrationEngineState,
    syncBundledPresetsWithVersion,
    addBundledPresetsToEngine,
    buildDefaultComfyLoraSlots,
    DEFAULT_ILLUSTRATION_NEGATIVE_PROMPT,
};`)();

// ── illustrationUtils を抽出 ─────────────────────────────────
const state = { settings: {} };
const illustrationUtils = eval(extractObject(html, 'const illustrationUtils = {') + '; illustrationUtils');

const findPreset = (engine, id) => engineApi.BUNDLED_ILLUSTRATION_PRESETS.find(def => def.engine === engine && def.id === id);

// ── 同梱プリセット定義そのもの ───────────────────────────────
check('同梱プリセットは Krea2 3件・Moss 1件',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => [def.engine, def.name]),
    [
        ['krea2', 'Krea2 Identity Anime'],
        ['krea2', 'Krea2 Identity Real'],
        ['krea2', 'Krea2 Identity 2ref Anime'],
        ['moss', 'Moss SnapRef House'],
    ]);
check('同梱プリセットの id は重複しない',
    new Set(engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => def.id)).size,
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.length);
check('同梱プリセットに anima は含まれない（SnapRef は UI 形式のため見送り）',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.filter(def => def.engine === 'anima').length, 0);
check('バージョン記号の設定キー名', engineApi.BUNDLED_PRESETS_SETTING_KEY, 'bundledPresetsVersion');
checkTrue('バージョンは正の数', Number.isFinite(engineApi.BUNDLED_PRESETS_VERSION) && engineApi.BUNDLED_PRESETS_VERSION > 0);

// すべて API 形式として通る
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    const parsed = illustrationUtils.parseWorkflow(JSON.stringify(def.object));
    checkTrue(def.name + ' は API 形式として通る', parsed.ok, parsed.error);
});

// ── 参照画像トークンは A2 の %ref1% / %ref2% に置換済み ────────
const presetJsonText = (engine, id) => {
    const def = findPreset(engine, id);
    return JSON.stringify(def.object);
};
const animeDef = findPreset('krea2', 'wf-bundled-krea2-identity-anime');
const realDef = findPreset('krea2', 'wf-bundled-krea2-identity-real');
const twoRefDef = findPreset('krea2', 'wf-bundled-krea2-identity-2ref-anime');
const mossDef = findPreset('moss', 'wf-bundled-moss-snapref-house');

engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    const text = JSON.stringify(def.object);
    checkTrue(def.name + ' に旧 %ref_image% 系トークンが残らない',
        !/%ref_image(?:_2)?%/.test(text));
    checkTrue(def.name + ' は %prompt% / %negative_prompt% を使う',
        text.includes('%prompt%') && text.includes('%negative_prompt%'));
});

check('Krea2 Anime の LoadImage(5) は %ref1%',
    animeDef.object['5'].inputs.image, '%ref1%');
check('Krea2 Real の LoadImage(5) は %ref1%',
    realDef.object['5'].inputs.image, '%ref1%');
check('Krea2 2ref の LoadImage(5) は %ref1%', twoRefDef.object['5'].inputs.image, '%ref1%');
check('Krea2 2ref の LoadImage(7) は %ref2%', twoRefDef.object['7'].inputs.image, '%ref2%');
check('Moss SnapRef の reference_1 は %ref1%', mossDef.object['12'].inputs.reference_1, '%ref1%');
check('Moss SnapRef の reference_2 は %ref2%', mossDef.object['12'].inputs.reference_2, '%ref2%');

check('Krea2 Anime の参照トークンは ref1 のみ',
    illustrationUtils.referencedReferenceTokens(presetJsonText('krea2', 'wf-bundled-krea2-identity-anime')), ['ref1']);
check('Krea2 2ref の参照トークンは ref1/ref2',
    illustrationUtils.referencedReferenceTokens(presetJsonText('krea2', 'wf-bundled-krea2-identity-2ref-anime')), ['ref1', 'ref2']);
check('Moss の参照トークンは ref1/ref2',
    illustrationUtils.referencedReferenceTokens(presetJsonText('moss', 'wf-bundled-moss-snapref-house')), ['ref1', 'ref2']);
checkTrue('旧トークン %ref_image% は組み込みトークンに無い',
    !illustrationUtils.builtinTokens().includes('ref_image') && !illustrationUtils.builtinTokens().includes('ref_image_2'));

// A2 の prepareWorkflow が参照画像設定済みで通る（未対応トークンで止まらない）
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
state.settings = {
    illustrationRefImages: { ref1: PNG_DATA_URL, ref2: PNG_DATA_URL },
    comfyNegativePrompt: '', comfyWidth: 1024, comfyHeight: 1536,
    comfySteps: 8, comfyCfg: 1, comfySampler: 'euler', comfyScheduler: 'simple',
    comfySeed: 1, comfyDenoise: 1, comfyClipSkip: 1, comfyCustomPlaceholders: [],
};
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    const prepared = illustrationUtils.prepareWorkflow(def.object);
    checkTrue(def.name + ' は prepareWorkflow を通る（参照画像設定済み）', prepared.ok, prepared.error);
    const leftovers = (prepared.unresolved || []).filter(token => !illustrationUtils.deferredTokens().includes(token));
    check(def.name + ' に未対応トークンが残らない', leftovers, []);
});

// ── 新規状態: 各エンジンに同梱プリセットが入る ───────────────
const fresh = engineApi.buildDefaultIllustrationEngines();
check('新規 krea2 のワークフローは3件',
    fresh.krea2.comfyWorkflows.map(workflow => workflow.name),
    ['Krea2 Identity Anime', 'Krea2 Identity Real', 'Krea2 Identity 2ref Anime']);
check('新規 moss のワークフローは1件',
    fresh.moss.comfyWorkflows.map(workflow => workflow.name), ['Moss SnapRef House']);
check('新規 anima は従来の2件のまま',
    fresh.anima.comfyWorkflows.length, 2);
check('新規 h3 は空のまま', fresh.h3.comfyWorkflows, []);
check('新規 krea2 の使用中は先頭の同梱プリセット',
    fresh.krea2.comfyActiveWorkflowId, 'wf-bundled-krea2-identity-anime');
check('新規 moss の使用中は同梱プリセット',
    fresh.moss.comfyActiveWorkflowId, 'wf-bundled-moss-snapref-house');
check('新規 krea2 のパラメータは先頭プリセット由来',
    {
        width: fresh.krea2.comfyWidth, height: fresh.krea2.comfyHeight,
        steps: fresh.krea2.comfySteps, cfg: fresh.krea2.comfyCfg,
        sampler: fresh.krea2.comfySampler, scheduler: fresh.krea2.comfyScheduler,
        preset: fresh.krea2.comfyResolutionPreset,
        negative: fresh.krea2.comfyNegativePrompt,
    },
    {
        width: 1024, height: 1536, steps: 8, cfg: 1,
        sampler: 'euler', scheduler: 'simple', preset: '1024x1536',
        negative: animeDef.params.negative,
    });
check('新規 moss のパラメータは Moss プリセット由来',
    {
        width: fresh.moss.comfyWidth, height: fresh.moss.comfyHeight,
        steps: fresh.moss.comfySteps, cfg: fresh.moss.comfyCfg,
        sampler: fresh.moss.comfySampler, scheduler: fresh.moss.comfyScheduler,
        preset: fresh.moss.comfyResolutionPreset,
        negative: fresh.moss.comfyNegativePrompt,
    },
    {
        width: 1024, height: 1536, steps: 50, cfg: 3,
        sampler: 'euler', scheduler: 'sgm_uniform', preset: '1024x1536',
        negative: mossDef.params.negative,
    });
check('新規 anima のパラメータは変わらない（プリセット適用なし）',
    {
        height: fresh.anima.comfyHeight,
        negative: fresh.anima.comfyNegativePrompt,
        loras: fresh.anima.comfyLoras,
    },
    {
        height: 1024,
        negative: engineApi.DEFAULT_ILLUSTRATION_NEGATIVE_PROMPT,
        loras: engineApi.buildDefaultComfyLoraSlots(),
    });
check('2ref は sampler/scheduler がワークフロー側に固定値で残る（プリセットに項目なし）',
    {
        sampler: twoRefDef.object['13'].inputs.sampler_name,
        scheduler: twoRefDef.object['13'].inputs.scheduler,
        hasSamplerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'sampler'),
        hasSchedulerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'scheduler'),
    },
    { sampler: 'euler', scheduler: 'simple', hasSamplerParam: false, hasSchedulerParam: false });

// ── LoRA: loras は空・ワークフローに %loraN% なし → JSON もスロットも触らない ──
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    check(def.name + ' の loras は空', def.params.loras, []);
    checkTrue(def.name + ' に %loraN% プレースホルダは無い',
        !/%lora(?:[1-4]|_str[1-4])%/.test(JSON.stringify(def.object)));
});
check('Krea2 の固定 LoRA ノード(4) はそのまま',
    {
        lora_name: animeDef.object['4'].inputs.lora_name,
        strength_model: animeDef.object['4'].inputs.strength_model,
        strength_clip: animeDef.object['4'].inputs.strength_clip,
    },
    {
        lora_name: 'Krea2\\編集系\\krea2_identity_edit_v2.safetensors',
        strength_model: 1, strength_clip: 1,
    });
check('新規 krea2 の LoRA スロットは未設定のまま', fresh.krea2.comfyLoras, engineApi.buildDefaultComfyLoraSlots());
check('新規 moss の LoRA スロットは未設定のまま', fresh.moss.comfyLoras, engineApi.buildDefaultComfyLoraSlots());

// ── 既存状態: 一度だけ追加し、再読み込みで重複しない ──────────
const userJson = JSON.stringify({
    '1': { class_type: 'SaveImage', inputs: { filename_prefix: 'user', images: null } },
});
const userWorkflow = { id: 'wf-user-krea', name: '自分のワークフロー', json: userJson };
const userLoras = [
    { name: 'my.safetensors', strength: 0.75 },
    { name: '', strength: 1 },
    { name: '', strength: 1 },
    { name: '', strength: 1 },
];
const existing = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfySteps: 42, comfyNegativePrompt: 'anima user negative',
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfySteps: 42, comfyCfg: 5.5, comfyNegativePrompt: 'krea user negative',
            comfyLoras: userLoras,
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfySteps: 42, comfyNegativePrompt: 'moss user negative',
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({
        source: { comfyWorkflows: [], comfyActiveWorkflowId: '' },
        defaultWorkflows: false,
    }),
};
const userWorkflowSnapshot = JSON.stringify(userWorkflow);

// 旧バージョン（マーカーなし = 0）からの初回読み込みを想定
const firstSync = engineApi.syncBundledPresetsWithVersion(existing, 0);
check('既存状態への適用は applied=true / changed=true', [firstSync.applied, firstSync.changed], [true, true]);
check('バージョンが現行へ上がる', firstSync.version, engineApi.BUNDLED_PRESETS_VERSION);

check('krea2 はユーザー1件 + 同梱3件', existing.krea2.comfyWorkflows.length, 4);
check('moss はユーザー1件 + 同梱1件', existing.moss.comfyWorkflows.length, 2);
check('anima はユーザーの1件のみ（同梱プリセット追加なし）', existing.anima.comfyWorkflows.length, 1);
check('h3 は空のまま', existing.h3.comfyWorkflows, []);
check('ユーザーワークフローは先頭で無変更', existing.krea2.comfyWorkflows[0], userWorkflow);
check('anima のユーザー値は無変更',
    [existing.anima.comfySteps, existing.anima.comfyNegativePrompt, existing.anima.comfyWorkflows[0]],
    [42, 'anima user negative', userWorkflow]);
check('ユーザーが使用中ならアクティブを奪わない',
    [existing.krea2.comfyActiveWorkflowId, existing.moss.comfyActiveWorkflowId],
    ['wf-user-krea', 'wf-user-krea']);
check('既存 krea2 にパラメータは適用される',
    [existing.krea2.comfySteps, existing.krea2.comfyCfg, existing.krea2.comfyWidth, existing.krea2.comfyHeight,
        existing.krea2.comfyNegativePrompt],
    [8, 1, 1024, 1536, animeDef.params.negative]);
check('既存 moss にパラメータは適用される',
    [existing.moss.comfySteps, existing.moss.comfyCfg, existing.moss.comfySampler, existing.moss.comfyScheduler,
        existing.moss.comfyNegativePrompt],
    [50, 3, 'euler', 'sgm_uniform', mossDef.params.negative]);
check('LoRA が対応しないので既存 krea2 のスロットは触らない', existing.krea2.comfyLoras, userLoras);
check('ユーザーワークフローの JSON は書き換わらない', userWorkflow.json, userJson);

const afterFirst = JSON.stringify(existing);
// 再読み込み（保存済みバージョン = 現行）
const secondSync = engineApi.syncBundledPresetsWithVersion(existing, firstSync.version);
check('再読み込みは applied=false / changed=false', [secondSync.applied, secondSync.changed], [false, false]);
check('再読み込みで状態は一切変わらない', JSON.stringify(existing), afterFirst);
check('同梱ワークフローの id は重複しない',
    new Set(existing.krea2.comfyWorkflows.map(workflow => workflow.id)).size, existing.krea2.comfyWorkflows.length);
check('同梱ワークフローの名前は重複しない',
    new Set(existing.krea2.comfyWorkflows.map(workflow => workflow.name)).size, existing.krea2.comfyWorkflows.length);

// 利用者が同梱プリセットを削除した後は、同じバージョンなら復活させない
existing.krea2.comfyWorkflows = existing.krea2.comfyWorkflows.filter(workflow => workflow.id !== 'wf-bundled-krea2-identity-real');
const afterDelete = JSON.stringify(existing);
const thirdSync = engineApi.syncBundledPresetsWithVersion(existing, engineApi.BUNDLED_PRESETS_VERSION);
check('現行バージョンでは削除済み同梱プリセットを復活させない',
    [thirdSync.applied, thirdSync.changed, JSON.stringify(existing)], [false, false, afterDelete]);

// ── 同名・同 id のユーザーワークフローは上書きしない ─────────
const colliding = {
    anima: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                { id: 'wf-same-name', name: 'Krea2 Identity Anime', json: userJson },
                { id: 'wf-bundled-krea2-identity-real', name: 'ユーザーが使う同じ id', json: userJson },
            ],
            comfyActiveWorkflowId: 'wf-same-name',
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const collisionSync = engineApi.syncBundledPresetsWithVersion(colliding, 0);
check('同名ユーザーワークフローは残り、同梱は別名で追加される',
    colliding.krea2.comfyWorkflows.map(workflow => workflow.name),
    ['Krea2 Identity Anime', 'ユーザーが使う同じ id', 'Krea2 Identity Anime (2)', 'Krea2 Identity 2ref Anime']);
check('同 id のユーザーワークフローは上書きされない',
    colliding.krea2.comfyWorkflows[1].json, userJson);
check('同 id のユーザーワークフロー名も無変更',
    colliding.krea2.comfyWorkflows[1].name, 'ユーザーが使う同じ id');
check('衝突時も既存アクティブは保持', colliding.krea2.comfyActiveWorkflowId, 'wf-same-name');
checkTrue('衝突時も changed=true', collisionSync.changed);

// ── 空のエンジンに同梱を足すと、先頭同梱がアクティブになる ────
const emptyEngines = {
    anima: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    krea2: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
engineApi.syncBundledPresetsWithVersion(emptyEngines, 0);
check('空 krea2 のアクティブは先頭同梱',
    emptyEngines.krea2.comfyActiveWorkflowId, 'wf-bundled-krea2-identity-anime');
check('空 moss のアクティブは同梱',
    emptyEngines.moss.comfyActiveWorkflowId, 'wf-bundled-moss-snapref-house');
check('空 anima は空のまま（プリセット追加は別途 A1 の自己修復に委ねる）',
    [emptyEngines.anima.comfyWorkflows.length, emptyEngines.anima.comfyActiveWorkflowId], [0, '']);

// ── UI 保存経路: 既定設定にバージョンマーカーがある ──────────
checkTrue('既定設定に bundledPresetsVersion がある',
    /bundledPresetsVersion:\s*BUNDLED_PRESETS_VERSION/.test(html));
checkTrue('読み込み時にバージョンを突き合わせて同期する',
    html.includes('syncBundledPresetsWithVersion(state.settings.illustrationEngines, savedBundledPresetsVersion)'));
checkTrue('バージョン記号を保存する',
    html.includes("this.saveSetting(BUNDLED_PRESETS_SETTING_KEY, bundledSync.version)"));

console.log('passed: ' + passed + ', failed: ' + failures.length);
if (failures.length) {
    console.log('\n' + failures.join('\n\n'));
    process.exit(1);
}
