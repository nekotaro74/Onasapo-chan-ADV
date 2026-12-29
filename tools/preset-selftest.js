// A3 / A3b: 同梱実績プリセット（Krea2 x3 / Moss x1 / Anima x1）の追加・重複防止・ユーザーワークフロー保護の検証。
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
check('同梱プリセットは Krea2 3件・Moss 1件・Anima 1件',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => [def.engine, def.name]),
    [
        ['krea2', 'Krea2 Identity Anime'],
        ['krea2', 'Krea2 Identity Real'],
        ['krea2', 'Krea2 Identity 2ref Anime'],
        ['moss', 'Moss SnapRef House'],
        ['anima', 'Anima SnapRef ArtistMix Asym (同梱・実績)'],
    ]);
check('同梱プリセットの id は重複しない',
    new Set(engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => def.id)).size,
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.length);
check('同梱プリセットに anima が1件含まれる',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.filter(def => def.engine === 'anima').length, 1);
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
const animaDef = findPreset('anima', 'wf-bundled-anima-snapref-artist-asym');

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
check('Anima SnapRef の reference は %ref1%', animaDef.object['8'].inputs.reference, '%ref1%');
check('Anima SnapRef の reference_2 は %ref2%', animaDef.object['8'].inputs.reference_2, '%ref2%');
check('Anima SnapRef の UNETLoader は %model%', animaDef.object['1'].inputs.unet_name, '%model%');
checkTrue('Anima SnapRef に %checkpoint% は残らない',
    !JSON.stringify(animaDef.object).includes('%checkpoint%'));
check('Anima SnapRef の検証済みパラメータ',
    {
        checkpoint: animaDef.params.checkpoint, steps: animaDef.params.steps, cfg: animaDef.params.cfg,
        sampler: animaDef.params.sampler, scheduler: animaDef.params.scheduler,
        width: animaDef.params.width, height: animaDef.params.height,
        negative: animaDef.params.negative,
        text_encoder: animaDef.params.text_encoder, vae: animaDef.params.vae, denoise: animaDef.params.denoise,
    },
    {
        checkpoint: 'Anima\\A21_絵師タグ対応学習_Fn-Mix-Anima-V4.1.safetensors',
        steps: 20, cfg: 4.5, sampler: 'er_sde', scheduler: 'simple',
        width: 832, height: 1216,
        negative: 'worst quality, low quality, score_1, score_2, score_3, artist name, blurry, jpeg artifacts, chromatic aberration, bad anatomy, bad hands, extra arms, extra fingers, missing fingers, watermark, signature, text',
        text_encoder: 'Anima\\qwen_3_06b_base.safetensors',
        vae: 'qwen_image_vae.safetensors',
        denoise: 1,
    });
check('Anima SnapRef の CLIPLoader は %text_encoder%', animaDef.object['2'].inputs.clip_name, '%text_encoder%');
check('Anima SnapRef の VAELoader は %vae%', animaDef.object['3'].inputs.vae_name, '%vae%');
check('Anima SnapRef の KSampler は %denoise%', animaDef.object['9'].inputs.denoise, '%denoise%');
check('Anima SnapRef に VAE/テキストエンコーダ/denoise/LoRA プレースホルダがある',
    ['%vae%', '%text_encoder%', '%denoise%', '%lora1%', '%lora_str1%', '%lora4%', '%lora_str4%']
        .map(token => JSON.stringify(animaDef.object).includes(token)),
    [true, true, true, true, true, true, true]);
check('Anima SnapRef の Power Lora Loader(12)',
    {
        class_type: animaDef.object['12'].class_type,
        inputs: animaDef.object['12'].inputs,
    },
    {
        class_type: 'Power Lora Loader (rgthree)',
        inputs: {
            PowerLoraLoaderHeaderWidget: { type: 'PowerLoraLoaderHeaderWidget' },
            lora_1: { on: false, lora: '%lora1%', strength: '%lora_str1%' },
            lora_2: { on: false, lora: '%lora2%', strength: '%lora_str2%' },
            lora_3: { on: false, lora: '%lora3%', strength: '%lora_str3%' },
            lora_4: { on: false, lora: '%lora4%', strength: '%lora_str4%' },
            model: ['1', 0],
            clip: ['2', 0],
        },
    });
check('Anima SnapRef の LoRA ノード(12)からの配線',
    {
        snapref_model: animaDef.object['8'].inputs.model,
        snapref_clip: animaDef.object['8'].inputs.clip,
        positive_clip: animaDef.object['5'].inputs.clip,
        negative_clip: animaDef.object['6'].inputs.clip,
        snapref_vae: animaDef.object['8'].inputs.vae,
        sampler_model: animaDef.object['9'].inputs.model,
    },
    {
        snapref_model: ['12', 0],
        snapref_clip: ['12', 1],
        positive_clip: ['12', 1],
        negative_clip: ['12', 1],
        snapref_vae: ['3', 0],
        sampler_model: ['8', 0],
    });
check('Anima SnapRef の SnapRefSimple 設定は固定値のまま',
    {
        mode: animaDef.object['8'].inputs.mode,
        strength: animaDef.object['8'].inputs.strength,
        fidelity: animaDef.object['8'].inputs.fidelity,
        two_characters: animaDef.object['8'].inputs.two_characters,
        strength_2: animaDef.object['8'].inputs.strength_2,
        adapter: animaDef.object['8'].inputs.adapter,
    },
    {
        mode: 'Character & Style', strength: 0.75, fidelity: 0.5,
        two_characters: true, strength_2: 1,
        adapter: 'Anima\\制御系\\snapref_v3.safetensors',
    });

check('Krea2 Anime の参照トークンは ref1 のみ',
    illustrationUtils.referencedReferenceTokens(presetJsonText('krea2', 'wf-bundled-krea2-identity-anime')), ['ref1']);
check('Krea2 2ref の参照トークンは ref1/ref2',
    illustrationUtils.referencedReferenceTokens(presetJsonText('krea2', 'wf-bundled-krea2-identity-2ref-anime')), ['ref1', 'ref2']);
check('Moss の参照トークンは ref1/ref2',
    illustrationUtils.referencedReferenceTokens(presetJsonText('moss', 'wf-bundled-moss-snapref-house')), ['ref1', 'ref2']);
check('Anima の参照トークンは ref1/ref2',
    illustrationUtils.referencedReferenceTokens(presetJsonText('anima', 'wf-bundled-anima-snapref-artist-asym')), ['ref1', 'ref2']);
checkTrue('旧トークン %ref_image% は組み込みトークンに無い',
    !illustrationUtils.builtinTokens().includes('ref_image') && !illustrationUtils.builtinTokens().includes('ref_image_2'));

// A2 の prepareWorkflow が参照画像設定済みで通る（未対応トークンで止まらない）
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
state.settings = {
    illustrationRefImages: { ref1: PNG_DATA_URL, ref2: PNG_DATA_URL },
    comfyModel: animaDef.params.checkpoint,
    comfyVae: animaDef.params.vae,
    comfyTextEncoder: animaDef.params.text_encoder,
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
check('新規 anima はデフォルト2件 + 同梱1件の3件',
    fresh.anima.comfyWorkflows.map(workflow => workflow.name),
    ['Anima用デフォルト① +Turbo LoRA組込済', 'Anima用デフォルト② LoRA x 4',
        'Anima SnapRef ArtistMix Asym (同梱・実績)']);
check('新規 anima の使用中は同梱①のまま',
    fresh.anima.comfyActiveWorkflowId, 'wf-anima-turbo');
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
check('新規 anima のパラメータは Anima SnapRef プリセット由来（checkpoint は model へ）',
    {
        model: fresh.anima.comfyModel,
        vae: fresh.anima.comfyVae,
        textEncoder: fresh.anima.comfyTextEncoder,
        denoise: fresh.anima.comfyDenoise,
        width: fresh.anima.comfyWidth, height: fresh.anima.comfyHeight,
        steps: fresh.anima.comfySteps, cfg: fresh.anima.comfyCfg,
        sampler: fresh.anima.comfySampler, scheduler: fresh.anima.comfyScheduler,
        preset: fresh.anima.comfyResolutionPreset,
        negative: fresh.anima.comfyNegativePrompt,
        loras: fresh.anima.comfyLoras,
    },
    {
        model: animaDef.params.checkpoint,
        vae: animaDef.params.vae,
        textEncoder: animaDef.params.text_encoder,
        denoise: animaDef.params.denoise,
        width: 832, height: 1216, steps: 20, cfg: 4.5,
        sampler: 'er_sde', scheduler: 'simple', preset: 'custom',
        negative: animaDef.params.negative,
        loras: engineApi.buildDefaultComfyLoraSlots(),
    });
check('新規 anima の同梱ワークフローは新版（%vae% 等）',
    [fresh.anima.comfyWorkflows[2].id, fresh.anima.comfyWorkflows[2].json],
    [animaDef.id, JSON.stringify(animaDef.object, null, 2)]);
check('2ref は sampler/scheduler がワークフロー側に固定値で残る（プリセットに項目なし）',
    {
        sampler: twoRefDef.object['13'].inputs.sampler_name,
        scheduler: twoRefDef.object['13'].inputs.scheduler,
        hasSamplerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'sampler'),
        hasSchedulerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'scheduler'),
    },
    { sampler: 'euler', scheduler: 'simple', hasSamplerParam: false, hasSchedulerParam: false });

// ── LoRA: loras は空。Anima だけが Power Lora Loader で %loraN% を受け取る ──
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    check(def.name + ' の loras は空', def.params.loras, []);
});
check('Anima 以外の同梱プリセットに %loraN% プレースホルダは無い',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS
        .filter(def => def.id !== 'wf-bundled-anima-snapref-artist-asym')
        .filter(def => /%lora(?:[1-4]|_str[1-4])%/.test(JSON.stringify(def.object)))
        .map(def => def.id),
    []);
checkTrue('Anima は %lora1%/%lora_str1% を持つ',
    /%lora1%/.test(JSON.stringify(animaDef.object)) && /%lora_str1%/.test(JSON.stringify(animaDef.object)));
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
check('anima はユーザー1件 + 同梱1件', existing.anima.comfyWorkflows.length, 2);
check('anima 同梱は Anima SnapRef（同梱・実績）',
    [existing.anima.comfyWorkflows[1].id, existing.anima.comfyWorkflows[1].name],
    ['wf-bundled-anima-snapref-artist-asym', 'Anima SnapRef ArtistMix Asym (同梱・実績)']);
check('h3 は空のまま', existing.h3.comfyWorkflows, []);
check('ユーザーワークフローは先頭で無変更', existing.krea2.comfyWorkflows[0], userWorkflow);
check('anima のユーザーワークフローは先頭で無変更', existing.anima.comfyWorkflows[0], userWorkflow);
check('anima にパラメータは適用される（checkpoint は model へ）',
    [existing.anima.comfyModel, existing.anima.comfySteps, existing.anima.comfyCfg,
        existing.anima.comfyWidth, existing.anima.comfyHeight,
        existing.anima.comfySampler, existing.anima.comfyScheduler,
        existing.anima.comfyNegativePrompt],
    [animaDef.params.checkpoint, 20, 4.5, 832, 1216, 'er_sde', 'simple', animaDef.params.negative]);
check('ユーザーが使用中ならアクティブを奪わない',
    [existing.krea2.comfyActiveWorkflowId, existing.moss.comfyActiveWorkflowId, existing.anima.comfyActiveWorkflowId],
    ['wf-user-krea', 'wf-user-krea', 'wf-user-krea']);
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
check('空 anima のアクティブは先頭同梱 Anima SnapRef',
    [emptyEngines.anima.comfyWorkflows.map(workflow => workflow.name), emptyEngines.anima.comfyActiveWorkflowId],
    [['Anima SnapRef ArtistMix Asym (同梱・実績)'], 'wf-bundled-anima-snapref-artist-asym']);

// ── 旧バージョンマーカー(1)の既存インストールは Anima 1件だけを一度追加 ──
const oldInstall = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyModel: 'old-anima.safetensors',
            comfySteps: 12,
            comfyNegativePrompt: 'old anima negative',
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                userWorkflow,
                { id: 'wf-bundled-krea2-identity-anime', name: 'Krea2 Identity Anime', json: userJson },
                { id: 'wf-bundled-krea2-identity-real', name: 'Krea2 Identity Real', json: userJson },
                { id: 'wf-bundled-krea2-identity-2ref-anime', name: 'Krea2 Identity 2ref Anime', json: userJson },
            ],
            comfyActiveWorkflowId: 'wf-bundled-krea2-identity-anime',
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                userWorkflow,
                { id: 'wf-bundled-moss-snapref-house', name: 'Moss SnapRef House', json: userJson },
            ],
            comfyActiveWorkflowId: 'wf-bundled-moss-snapref-house',
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({
        source: { comfyWorkflows: [], comfyActiveWorkflowId: '' },
        defaultWorkflows: false,
    }),
};
const oldMarkerSync = engineApi.syncBundledPresetsWithVersion(oldInstall, 1);
check('旧マーカー(1)から適用される', [oldMarkerSync.applied, oldMarkerSync.changed], [true, true]);
check('旧マーカー(1)でも Anima 同梱は1件だけ追加',
    [oldInstall.anima.comfyWorkflows.length, oldInstall.anima.comfyWorkflows[1].id],
    [2, 'wf-bundled-anima-snapref-artist-asym']);
check('旧マーカー(1)で既存 Krea2/Moss 同梱は重複追加しない',
    [oldInstall.krea2.comfyWorkflows.length, oldInstall.moss.comfyWorkflows.length], [4, 2]);
check('旧マーカー(1)でもユーザーワークフローは無変更',
    [oldInstall.anima.comfyWorkflows[0], oldInstall.krea2.comfyWorkflows[0].json],
    [userWorkflow, userJson]);
check('旧マーカー(1)でも Anima の値はプリセット由来へ',
    [oldInstall.anima.comfyModel, oldInstall.anima.comfySteps, oldInstall.anima.comfyNegativePrompt],
    [animaDef.params.checkpoint, 20, animaDef.params.negative]);
const afterOldMarker = JSON.stringify(oldInstall);
const oldMarkerSecond = engineApi.syncBundledPresetsWithVersion(oldInstall, oldMarkerSync.version);
check('Anima 同梱は現行マーカーで復活・重複しない',
    [oldMarkerSecond.applied, oldMarkerSecond.changed, JSON.stringify(oldInstall)],
    [false, false, afterOldMarker]);

// ── A3c: v2 同梱 Anima（未編集は差し替え、編集済みは保護して別名追加） ──
const oldAnimaObject = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: '%model%', weight_dtype: 'default' } },
    '2': {
        class_type: 'CLIPLoader',
        inputs: { clip_name: 'Anima\\qwen_3_06b_base.safetensors', type: 'stable_diffusion', device: 'default' },
    },
    '3': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_vae.safetensors' } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['2', 0] } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '%negative_prompt%', clip: ['2', 0] } },
    '7': { class_type: 'EmptyLatentImage', inputs: { width: '%width%', height: '%height%', batch_size: 1 } },
    '8': {
        class_type: 'SnapRefSimple',
        inputs: {
            model: ['1', 0], clip: ['2', 0], vae: ['3', 0],
            adapter: 'Anima\\制御系\\snapref_v3.safetensors',
            reference: '%ref1%', reference_2: '%ref2%', mode: 'Character & Style',
            strength: 0.75, fidelity: 0.5, two_characters: true, strength_2: 1,
        },
    },
    '9': {
        class_type: 'KSampler',
        inputs: {
            model: ['8', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0],
            seed: '%seed%', steps: '%steps%', cfg: '%cfg%',
            sampler_name: '%sampler%', scheduler: '%scheduler%', denoise: 1,
        },
    },
    '10': { class_type: 'VAEDecode', inputs: { samples: ['9', 0], vae: ['3', 0] } },
    '11': {
        class_type: 'SaveImage',
        inputs: { filename_prefix: 'LINEApp/_gen', images: ['10', 0] },
    },
};
const oldAnimaJson = JSON.stringify(oldAnimaObject, null, 2);
const newAnimaJson = JSON.stringify(animaDef.object, null, 2);
const oldBundledWorkflow = {
    id: 'wf-bundled-anima-snapref-artist-asym',
    name: 'Anima SnapRef ArtistMix Asym (同梱・実績)',
    json: oldAnimaJson,
};

// 未編集の同梱は同じ id・同じ位置で新版 JSON に差し替わり、パラメータも再適用される
const unmodifiedInstall = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, oldBundledWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'old-vae.safetensors',
            comfyTextEncoder: 'old-te.safetensors',
            comfyDenoise: 0.25,
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const replaceSync = engineApi.syncBundledPresetsWithVersion(unmodifiedInstall, 2);
check('旧バージョン(2)の未編集同梱は差分あり', [replaceSync.applied, replaceSync.changed], [true, true]);
check('未編集同梱は同じ位置・同じ id・同じ名前で置き換わる',
    [unmodifiedInstall.anima.comfyWorkflows.length, unmodifiedInstall.anima.comfyWorkflows[1].id,
        unmodifiedInstall.anima.comfyWorkflows[1].name],
    [2, 'wf-bundled-anima-snapref-artist-asym', 'Anima SnapRef ArtistMix Asym (同梱・実績)']);
check('未編集同梱の JSON が新版になる',
    unmodifiedInstall.anima.comfyWorkflows[1].json, newAnimaJson);
check('未編集同梱の置換でパラメータが再適用される',
    [unmodifiedInstall.anima.comfyVae, unmodifiedInstall.anima.comfyTextEncoder, unmodifiedInstall.anima.comfyDenoise,
        unmodifiedInstall.anima.comfyModel],
    [animaDef.params.vae, animaDef.params.text_encoder, animaDef.params.denoise, animaDef.params.checkpoint]);
check('未編集同梱の置換でユーザーの使用中ワークフローは変わらない',
    [unmodifiedInstall.anima.comfyWorkflows[0], unmodifiedInstall.anima.comfyActiveWorkflowId],
    [userWorkflow, 'wf-user-krea']);

// 利用者が編集した同梱は残し、新版は別名・別 id で追加する
const editedAnima = JSON.parse(oldAnimaJson);
editedAnima['8'].inputs.strength = 0.9;
const editedJson = JSON.stringify(editedAnima, null, 2);
const editedInstall = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [{
                id: 'wf-bundled-anima-snapref-artist-asym',
                name: 'Anima SnapRef ArtistMix Asym (同梱・実績)',
                json: editedJson,
            }],
            comfyActiveWorkflowId: 'wf-bundled-anima-snapref-artist-asym',
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const editedSync = engineApi.syncBundledPresetsWithVersion(editedInstall, 2);
check('編集済み同梱がある場合は changed=true', [editedSync.applied, editedSync.changed], [true, true]);
check('編集済み同梱は無変更のまま残る',
    editedInstall.anima.comfyWorkflows[0],
    {
        id: 'wf-bundled-anima-snapref-artist-asym',
        name: 'Anima SnapRef ArtistMix Asym (同梱・実績)',
        json: editedJson,
    });
check('編集済みの場合は新版が別名・別 id で追加される',
    editedInstall.anima.comfyWorkflows.slice(1).map(workflow => [workflow.id, workflow.name, workflow.json]),
    [[
        'wf-bundled-anima-snapref-artist-asym-2',
        'Anima SnapRef ArtistMix Asym (同梱・実績) (2)',
        newAnimaJson,
    ]]);
check('編集済み同梱の追加でも選択中のワークフローは奪わない',
    editedInstall.anima.comfyActiveWorkflowId, 'wf-bundled-anima-snapref-artist-asym');
check('編集済み同梱の追加でもパラメータは適用される',
    [editedInstall.anima.comfyVae, editedInstall.anima.comfyTextEncoder, editedInstall.anima.comfyDenoise],
    [animaDef.params.vae, animaDef.params.text_encoder, animaDef.params.denoise]);
const editedAfter = JSON.stringify(editedInstall);
const editedRetry = engineApi.syncBundledPresetsWithVersion(editedInstall, 2);
check('同じ旧バージョンで再同期しても新版を重複追加しない',
    [editedRetry.changed, JSON.stringify(editedInstall)], [false, editedAfter]);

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
