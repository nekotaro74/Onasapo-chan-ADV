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
    BUNDLED_PRESETS_PREVIOUS_OBJECTS,
    buildDefaultIllustrationEngines,
    createIllustrationEngineState,
    normalizeIllustrationEnginesMap,
    syncBundledPresetsWithVersion,
    addBundledPresetsToEngine,
    applyBundledPresetParams,
    switchActiveWorkflowPure,
    buildDefaultComfyLoraSlots,
    DEFAULT_ILLUSTRATION_NEGATIVE_PROMPT,
    ILLUSTRATION_ENGINE_IDS,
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
// A3e の各プリセット既定モデル
const KREA2_ANIME_MODEL = 'Krea2\\Krea2_for comic\\krea2_turbo_anime_int8_convrot.safetensors';
const KREA2_REAL_MODEL = 'Krea2\\kroma-v0.3-txtfusion-edition-turbo-int8-convrot-simple.safetensors';
const MOSS_MODEL = 'Moss Image\\CottonMoss_test_turbo.safetensors';
const ANIMA_MODEL = 'Anima\\A21_絵師タグ対応学習_Fn-Mix-Anima-V4.1.safetensors';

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
        model: animaDef.params.model, steps: animaDef.params.steps, cfg: animaDef.params.cfg,
        sampler: animaDef.params.sampler, scheduler: animaDef.params.scheduler,
        width: animaDef.params.width, height: animaDef.params.height,
        negative: animaDef.params.negative,
        text_encoder: animaDef.params.text_encoder, vae: animaDef.params.vae, denoise: animaDef.params.denoise,
    },
    {
        model: ANIMA_MODEL,
        steps: 20, cfg: 4.5, sampler: 'er_sde', scheduler: 'simple',
        width: 832, height: 1216,
        negative: 'worst quality, low quality, score_1, score_2, score_3, artist name, blurry, jpeg artifacts, chromatic aberration, bad anatomy, bad hands, extra arms, extra fingers, missing fingers, watermark, signature, text',
        text_encoder: 'Anima\\qwen_3_06b_base.safetensors',
        vae: 'qwen_image_vae.safetensors',
        denoise: 1,
    });
check('Anima SnapRef の params は model に統一（旧 checkpoint キーは残さない）',
    [Object.prototype.hasOwnProperty.call(animaDef.params, 'model'),
        Object.prototype.hasOwnProperty.call(animaDef.params, 'checkpoint')],
    [true, false]);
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

// ── A3d: Krea2 3件・Moss 1件へ %text_encoder% / %vae% / %denoise% / Power LoRA ──
const powerLoraInputs = (model, clip) => ({
    PowerLoraLoaderHeaderWidget: { type: 'PowerLoraLoaderHeaderWidget' },
    lora_1: { on: false, lora: '%lora1%', strength: '%lora_str1%' },
    lora_2: { on: false, lora: '%lora2%', strength: '%lora_str2%' },
    lora_3: { on: false, lora: '%lora3%', strength: '%lora_str3%' },
    lora_4: { on: false, lora: '%lora4%', strength: '%lora_str4%' },
    model,
    clip,
});
const A3D_TOKENS = ['%vae%', '%text_encoder%', '%denoise%', '%lora1%', '%lora_str1%', '%lora4%', '%lora_str4%'];
const checkA3dTokens = (def) => check(def.name + ' に VAE/テキストエンコーダ/denoise/LoRA のプレースホルダがある',
    A3D_TOKENS.map(token => JSON.stringify(def.object).includes(token)),
    A3D_TOKENS.map(() => true));
const refsToNode = (object, targetId) => {
    const refs = [];
    Object.keys(object).forEach(nodeId => {
        const visit = (value, keyPath) => {
            if (Array.isArray(value)) {
                if (value.length === 2 && value[0] === targetId) {
                    refs.push([nodeId, keyPath.join('.'), value]);
                } else {
                    value.forEach((item, index) => visit(item, keyPath.concat(String(index))));
                }
            } else if (value && typeof value === 'object') {
                Object.keys(value).forEach(key => visit(value[key], keyPath.concat(key)));
            }
        };
        visit(object[nodeId].inputs, []);
    });
    return refs;
};

const kreaA3dCases = [
    {
        def: animeDef, powerId: '14', samplerId: '11', modelConsumerId: '8', clipConsumerIds: ['9', '10'],
        unet: KREA2_ANIME_MODEL,
    },
    {
        def: realDef, powerId: '14', samplerId: '11', modelConsumerId: '8', clipConsumerIds: ['9', '10'],
        unet: KREA2_REAL_MODEL,
    },
    {
        def: twoRefDef, powerId: '16', samplerId: '13', modelConsumerId: '10', clipConsumerIds: ['11', '12'],
        unet: KREA2_ANIME_MODEL,
    },
];
kreaA3dCases.forEach(({ def, powerId, samplerId, modelConsumerId, clipConsumerIds, unet }) => {
    checkA3dTokens(def);
    check(def.name + ' の CLIPLoader/VAELoader/KSampler はトークン',
        [def.object['2'].inputs.clip_name, def.object['3'].inputs.vae_name, def.object[samplerId].inputs.denoise],
        ['%text_encoder%', '%vae%', '%denoise%']);
    check(def.name + ' の params 既定は v3 の固定値と同じ',
        [def.params.text_encoder, def.params.vae, def.params.denoise],
        ['Krea2\\Krea2-Engineer-V1-fp8_scaled.safetensors', 'qwen_image_vae.safetensors', 1.0]);
    check(def.name + ' の unet_name は %model%', def.object['1'].inputs.unet_name, '%model%');
    check(def.name + ' の params.model は現在の unet 値', def.params.model, unet);
    checkTrue(def.name + ' に %checkpoint% は入らない',
        !JSON.stringify(def.object).includes('%checkpoint%'));
    check(def.name + ' の固定 Identity Edit LoRA(4) は不変',
        {
            class_type: def.object['4'].class_type,
            model: def.object['4'].inputs.model,
            clip: def.object['4'].inputs.clip,
            lora_name: def.object['4'].inputs.lora_name,
            strength_model: def.object['4'].inputs.strength_model,
            strength_clip: def.object['4'].inputs.strength_clip,
        },
        {
            class_type: 'LoraLoader',
            model: ['1', 0],
            clip: ['2', 0],
            lora_name: 'Krea2\\編集系\\krea2_identity_edit_v2.safetensors',
            strength_model: 1,
            strength_clip: 1,
        });
    check(def.name + ' の Power Lora Loader(' + powerId + ')',
        { class_type: def.object[powerId].class_type, inputs: def.object[powerId].inputs },
        { class_type: 'Power Lora Loader (rgthree)', inputs: powerLoraInputs(['4', 0], ['4', 1]) });
    const rewiring = { model: def.object[modelConsumerId].inputs.model };
    clipConsumerIds.forEach(id => { rewiring['clip_' + id] = def.object[id].inputs.clip; });
    const expectedRewiring = { model: [powerId, 0] };
    clipConsumerIds.forEach(id => { expectedRewiring['clip_' + id] = [powerId, 1]; });
    check(def.name + ' の node 4 消費者だけが Power LoRA へ付替わる', rewiring, expectedRewiring);
    check(def.name + ' の node 4 参照は Power LoRA のみ', refsToNode(def.object, '4'), [
        [powerId, 'model', ['4', 0]],
        [powerId, 'clip', ['4', 1]],
    ]);
});

checkA3dTokens(mossDef);
check('Moss SnapRef の CLIPLoader/VAELoader/KSampler はトークン',
    [mossDef.object['2'].inputs.clip_name, mossDef.object['3'].inputs.vae_name, mossDef.object['9'].inputs.denoise],
    ['%text_encoder%', '%vae%', '%denoise%']);
check('Moss SnapRef の params 既定は v3 の固定値と同じ',
    [mossDef.params.text_encoder, mossDef.params.vae, mossDef.params.denoise],
    ['Moss Image\\qwen3.5_9b_int8_convrot.safetensors', 'Moss Image\\flux2-vae_small.safetensors', 1.0]);
check('Moss SnapRef の unet_name は %model%', mossDef.object['1'].inputs.unet_name, '%model%');
check('Moss SnapRef の params.model は現在の unet 値', mossDef.params.model, MOSS_MODEL);
checkTrue('Moss SnapRef に %checkpoint% は入らない',
    !JSON.stringify(mossDef.object).includes('%checkpoint%'));
check('Moss SnapRef のデコード専用 MOSSFET VAE(14) は固定のまま',
    {
        class_type: mossDef.object['14'].class_type,
        vae_name: mossDef.object['14'].inputs.vae_name,
        decode_vae: mossDef.object['10'].inputs.vae,
    },
    {
        class_type: 'MOSSFETVAELoader',
        vae_name: 'Moss Image\\mossfet_v2.safetensors',
        decode_vae: ['14', 0],
    });
check('Moss SnapRef の Power Lora Loader(15)',
    { class_type: mossDef.object['15'].class_type, inputs: mossDef.object['15'].inputs },
    { class_type: 'Power Lora Loader (rgthree)', inputs: powerLoraInputs(['1', 0], ['2', 0]) });
check('Moss SnapRef の配線は SLG と CLIPTextEncode だけ付替わる',
    {
        slg_model: mossDef.object['7'].inputs.model,
        positive_clip: mossDef.object['4'].inputs.clip,
        negative_clip: mossDef.object['5'].inputs.clip,
        snapref_model: mossDef.object['12'].inputs.model,
        snapref_vae: mossDef.object['12'].inputs.vae,
        sampler_model: mossDef.object['9'].inputs.model,
    },
    {
        slg_model: ['15', 0],
        positive_clip: ['15', 1],
        negative_clip: ['15', 1],
        snapref_model: ['7', 0],
        snapref_vae: ['3', 0],
        sampler_model: ['12', 0],
    });
check('Moss SnapRef の node 1 / node 2 参照は Power LoRA のみ',
    [refsToNode(mossDef.object, '1'), refsToNode(mossDef.object, '2')],
    [
        [['15', 'model', ['1', 0]]],
        [['15', 'clip', ['2', 0]]],
    ]);
check('Moss SnapRef の SnapRefMoss(12) 設定は固定値のまま',
    {
        adapter: mossDef.object['12'].inputs.adapter,
        strength: mossDef.object['12'].inputs.strength,
        fidelity: mossDef.object['12'].inputs.fidelity,
    },
    { adapter: 'snapref_moss_v1_pre1.safetensors', strength: 1, fidelity: 0.25 });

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
    comfyModel: animaDef.params.model,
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
check('新規 krea2 の初期 comfyModel は使用中の Anime プリセット由来', fresh.krea2.comfyModel, KREA2_ANIME_MODEL);
check('新規 moss の初期 comfyModel は使用中の Moss プリセット由来', fresh.moss.comfyModel, MOSS_MODEL);
check('新規 anima の初期 comfyModel は従来どおり Anima プリセット由来', fresh.anima.comfyModel, ANIMA_MODEL);
check('各ワークフローエントリに bundledModel が保存される（krea2）',
    fresh.krea2.comfyWorkflows.map(w => w.bundledModel),
    [KREA2_ANIME_MODEL, KREA2_REAL_MODEL, KREA2_ANIME_MODEL]);
check('各ワークフローエントリに bundledModel が保存される（moss）',
    fresh.moss.comfyWorkflows.map(w => w.bundledModel), [MOSS_MODEL]);
check('各ワークフローエントリに bundledModel が保存される（anima 同梱のみ、既定2件は無し）',
    fresh.anima.comfyWorkflows.map(w => w.bundledModel),
    [undefined, undefined, ANIMA_MODEL]);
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
        model: animaDef.params.model,
        vae: animaDef.params.vae,
        textEncoder: animaDef.params.text_encoder,
        denoise: animaDef.params.denoise,
        width: 832, height: 1216, steps: 20, cfg: 4.5,
        sampler: 'er_sde', scheduler: 'simple', preset: 'custom',
        negative: animaDef.params.negative,
        loras: engineApi.buildDefaultComfyLoraSlots(),
    });
check('新規 anima の同梱ワークフローは新版（%vae% 等）',
    [fresh.anima.comfyWorkflows[2].id, fresh.anima.comfyWorkflows[2].json, fresh.anima.comfyWorkflows[2].bundledModel],
    [animaDef.id, JSON.stringify(animaDef.object, null, 2), ANIMA_MODEL]);
check('2ref は sampler/scheduler がワークフロー側に固定値で残る（プリセットに項目なし）',
    {
        sampler: twoRefDef.object['13'].inputs.sampler_name,
        scheduler: twoRefDef.object['13'].inputs.scheduler,
        hasSamplerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'sampler'),
        hasSchedulerParam: Object.prototype.hasOwnProperty.call(twoRefDef.params, 'scheduler'),
    },
    { sampler: 'euler', scheduler: 'simple', hasSamplerParam: false, hasSchedulerParam: false });

// ── LoRA: loras は空。全プリセットが Power Lora Loader で %loraN% を受け取る ──
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    check(def.name + ' の loras は空', def.params.loras, []);
    checkTrue(def.name + ' は Power Lora Loader を持つ',
        Object.values(def.object).some(node => node.class_type === 'Power Lora Loader (rgthree)'));
});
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
check('anima にパラメータは適用される（使用中はユーザーワークフローなのでモデルは上書きしない）',
    [existing.anima.comfyModel, existing.anima.comfySteps, existing.anima.comfyCfg,
        existing.anima.comfyWidth, existing.anima.comfyHeight,
        existing.anima.comfySampler, existing.anima.comfyScheduler,
        existing.anima.comfyNegativePrompt],
    ['', 20, 4.5, 832, 1216, 'er_sde', 'simple', animaDef.params.negative]);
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
    ['Krea2 Identity Anime', 'ユーザーが使う同じ id', 'Krea2 Identity Anime (2)',
        'Krea2 Identity Real', 'Krea2 Identity 2ref Anime']);
check('同 id のユーザーワークフローと衝突した同梱は別 id で追加される',
    colliding.krea2.comfyWorkflows[3].id, 'wf-bundled-krea2-identity-real-2');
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

// ── A3e: 全5件の %model% トークン・params.model・bundledModel ──────────
const EXPECTED_MODELS = {
    [animeDef.id]: KREA2_ANIME_MODEL,
    [realDef.id]: KREA2_REAL_MODEL,
    [twoRefDef.id]: KREA2_ANIME_MODEL,
    [mossDef.id]: MOSS_MODEL,
    [animaDef.id]: ANIMA_MODEL,
};
engineApi.BUNDLED_ILLUSTRATION_PRESETS.forEach(def => {
    const body = JSON.stringify(def.object);
    check(def.name + ' に %model% が含まれる', body.includes('%model%'), true);
    check(def.name + ' に %checkpoint% は含まれない', body.includes('%checkpoint%'), false);
    check(def.name + ' の node 1 unet_name は %model%', def.object['1'].inputs.unet_name, '%model%');
    check(def.name + ' の params.model は規定値', def.params.model, EXPECTED_MODELS[def.id]);
    check(def.name + ' は params.checkpoint を持たない',
        Object.prototype.hasOwnProperty.call(def.params, 'checkpoint'), false);
});

// applyBundledPresetParams は model と旧 checkpoint の両方を受け付ける
{
    const modelState = { comfyModel: '' };
    engineApi.applyBundledPresetParams(modelState, { model: 'model-new.safetensors' });
    check('applyBundledPresetParams は params.model を comfyModel へ入れる',
        modelState.comfyModel, 'model-new.safetensors');
    const legacyState = { comfyModel: '' };
    engineApi.applyBundledPresetParams(legacyState, { checkpoint: 'checkpoint-old.safetensors' });
    check('applyBundledPresetParams は旧 checkpoint キーも受け付ける',
        legacyState.comfyModel, 'checkpoint-old.safetensors');
}

// ── v4（A3d まで）の同梱オブジェクト。A3e の v4→v5 差し替え検証で使う ──
const oldV4Objects = {};
kreaA3dCases.forEach(({ def, unet }) => {
    const old = JSON.parse(JSON.stringify(def.object));
    if (old['1'].inputs.unet_name !== '%model%') {
        throw new Error('v4 旧オブジェクトの逆構築前提が崩れています: ' + def.name);
    }
    old['1'].inputs.unet_name = unet;
    oldV4Objects[def.id] = old;
});
{
    const old = JSON.parse(JSON.stringify(mossDef.object));
    if (old['1'].inputs.unet_name !== '%model%') {
        throw new Error('v4 旧オブジェクトの逆構築前提が崩れています: ' + mossDef.name);
    }
    old['1'].inputs.unet_name = MOSS_MODEL;
    oldV4Objects[mossDef.id] = old;
}
check('v4 前回同梱は A3e で内容が変わった4件（Anima は含めない）',
    Object.keys(engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS),
    [animeDef.id, realDef.id, twoRefDef.id, mossDef.id]);
check('v4 前回同梱は A3d までの固定 unet そのもの',
    engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS, oldV4Objects);
check('v4 前回同梱の Anima キーは無い',
    Object.prototype.hasOwnProperty.call(engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS, animaDef.id), false);

// ── A3e: 使用中ワークフローの切り替えで bundledModel を comfyModel へ写す ──
{
    const switching = engineApi.createIllustrationEngineState({
        engineId: 'krea2',
        source: {
            comfyWorkflows: JSON.parse(JSON.stringify(fresh.krea2.comfyWorkflows)),
            comfyActiveWorkflowId: animeDef.id,
            comfyModel: KREA2_ANIME_MODEL,
        },
        defaultWorkflows: false,
    });
    check('読み込み正規化で bundledModel が保持される',
        switching.comfyWorkflows.map(w => w.bundledModel),
        [KREA2_ANIME_MODEL, KREA2_REAL_MODEL, KREA2_ANIME_MODEL]);
    const toReal = engineApi.switchActiveWorkflowPure(switching, realDef.id);
    check('krea2 Anime → Real で Real の既定モデルへ切り替わる',
        [toReal, switching.comfyActiveWorkflowId, switching.comfyModel],
        [true, realDef.id, KREA2_REAL_MODEL]);
    const toTwoRef = engineApi.switchActiveWorkflowPure(switching, twoRefDef.id);
    check('krea2 Real → 2ref Anime で 2ref Anime の既定モデルへ切り替わる',
        [toTwoRef, switching.comfyActiveWorkflowId, switching.comfyModel],
        [true, twoRefDef.id, KREA2_ANIME_MODEL]);
    const toAnime = engineApi.switchActiveWorkflowPure(switching, animeDef.id);
    check('krea2 2ref Anime → Anime で Anime の既定モデルへ切り替わる',
        [toAnime, switching.comfyActiveWorkflowId, switching.comfyModel],
        [true, animeDef.id, KREA2_ANIME_MODEL]);
    // 同じワークフローを選び直しても手動編集を戻さない（切替ではない）
    switching.comfyModel = 'manual-keep.safetensors';
    const sameAgain = engineApi.switchActiveWorkflowPure(switching, animeDef.id);
    check('同じワークフローの再選択では手動編集モデルを保持',
        [sameAgain, switching.comfyModel], [false, 'manual-keep.safetensors']);
    // bundledModel を持たないユーザーワークフローへ切り替えてもモデルは触らない
    switching.comfyWorkflows.push({ id: 'wf-user-plain', name: 'ユーザー', json: userJson });
    const toUser = engineApi.switchActiveWorkflowPure(switching, 'wf-user-plain');
    check('ユーザーワークフローへの切替では comfyModel を変えない',
        [toUser, switching.comfyActiveWorkflowId, switching.comfyModel],
        [false, 'wf-user-plain', 'manual-keep.safetensors']);
    checkTrue('activateWorkflow が switchActiveWorkflowPure を通る',
        html.includes('switchActiveWorkflowPure(s, id);'));
}

// ── A3e: 手動編集は生成時・通常再読み込み（バージョン同じ）で上書きされない ──
{
    const manualEngine = engineApi.createIllustrationEngineState({
        engineId: 'krea2',
        source: {
            comfyWorkflows: JSON.parse(JSON.stringify(fresh.krea2.comfyWorkflows)),
            comfyActiveWorkflowId: animeDef.id,
            comfyModel: KREA2_ANIME_MODEL,
            comfyVae: animeDef.params.vae,
            comfyTextEncoder: animeDef.params.text_encoder,
        },
        defaultWorkflows: false,
    });
    manualEngine.comfyModel = 'manual-model.safetensors';
    const preparedManual = illustrationUtils.prepareWorkflow(animeDef.object, manualEngine);
    checkTrue('生成時 prepareWorkflow が手動編集モデルで通る', preparedManual.ok, preparedManual.error);
    check('生成時の %model% は手動編集した comfyModel のまま',
        preparedManual.object['1'].inputs.unet_name, 'manual-model.safetensors');
    const reloaded = engineApi.normalizeIllustrationEnginesMap({
        krea2: JSON.parse(JSON.stringify(manualEngine)),
    });
    check('通常再読み込みで手動編集 comfyModel と bundledModel が保持される',
        [reloaded.krea2.comfyModel, reloaded.krea2.comfyWorkflows.map(w => w.bundledModel)],
        ['manual-model.safetensors', [KREA2_ANIME_MODEL, KREA2_REAL_MODEL, KREA2_ANIME_MODEL]]);
    const afterReload = JSON.stringify(reloaded);
    const reloadSync = engineApi.syncBundledPresetsWithVersion(reloaded, engineApi.BUNDLED_PRESETS_VERSION);
    check('バージョン同じ再読み込みでは同期もモデルも変わらない',
        [reloadSync.applied, reloadSync.changed, JSON.stringify(reloaded)],
        [false, false, afterReload]);
}

// ── 旧バージョンマーカー(1)の既存インストールは v4 同梱を v5 へ置換し Anima を1件追加 ──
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
                {
                    id: 'wf-bundled-krea2-identity-anime',
                    name: 'Krea2 Identity Anime',
                    json: JSON.stringify(oldV4Objects['wf-bundled-krea2-identity-anime'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-real',
                    name: 'Krea2 Identity Real',
                    json: JSON.stringify(oldV4Objects['wf-bundled-krea2-identity-real'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-2ref-anime',
                    name: 'Krea2 Identity 2ref Anime',
                    json: JSON.stringify(oldV4Objects['wf-bundled-krea2-identity-2ref-anime'], null, 2),
                },
            ],
            comfyActiveWorkflowId: 'wf-bundled-krea2-identity-anime',
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                userWorkflow,
                {
                    id: 'wf-bundled-moss-snapref-house',
                    name: 'Moss SnapRef House',
                    json: JSON.stringify(oldV4Objects['wf-bundled-moss-snapref-house'], null, 2),
                },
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
check('旧マーカー(1)の既存 Krea2/Moss 同梱は同じ位置で v5 JSON に置換される',
    [oldInstall.krea2.comfyWorkflows[1].json, oldInstall.krea2.comfyWorkflows[2].json,
        oldInstall.krea2.comfyWorkflows[3].json, oldInstall.moss.comfyWorkflows[1].json],
    [JSON.stringify(animeDef.object, null, 2), JSON.stringify(realDef.object, null, 2),
        JSON.stringify(twoRefDef.object, null, 2), JSON.stringify(mossDef.object, null, 2)]);
check('旧マーカー(1)の置換エントリに bundledModel が入る',
    [oldInstall.krea2.comfyWorkflows[1].bundledModel, oldInstall.krea2.comfyWorkflows[2].bundledModel,
        oldInstall.krea2.comfyWorkflows[3].bundledModel, oldInstall.moss.comfyWorkflows[1].bundledModel],
    [KREA2_ANIME_MODEL, KREA2_REAL_MODEL, KREA2_ANIME_MODEL, MOSS_MODEL]);
check('旧マーカー(1)でもユーザーワークフローは無変更',
    [oldInstall.anima.comfyWorkflows[0], oldInstall.krea2.comfyWorkflows[0].json],
    [userWorkflow, userJson]);
check('旧マーカー(1)でも Anima のパラメータは適用されるが使用中ユーザーのモデルは上書きしない',
    [oldInstall.anima.comfyModel, oldInstall.anima.comfySteps, oldInstall.anima.comfyNegativePrompt],
    ['old-anima.safetensors', 20, animaDef.params.negative]);
check('旧マーカー(1)で使用中の Krea2/Moss はプリセット既定モデルになる',
    [oldInstall.krea2.comfyModel, oldInstall.moss.comfyModel],
    [KREA2_ANIME_MODEL, MOSS_MODEL]);
const afterOldMarker = JSON.stringify(oldInstall);
const oldMarkerSecond = engineApi.syncBundledPresetsWithVersion(oldInstall, oldMarkerSync.version);
check('Anima 同梱は現行マーカーで復活・重複しない',
    [oldMarkerSecond.applied, oldMarkerSecond.changed, JSON.stringify(oldInstall)],
    [false, false, afterOldMarker]);

// ── A3e: 未編集の v4 同梱は同じ位置・id・名前で v5 へ置換され、bundledModel が付く ──
const oldV4Json = (id) => JSON.stringify(oldV4Objects[id], null, 2);
const kreaV4Workflows = [animeDef, realDef, twoRefDef].map(def => ({
    id: def.id,
    name: def.name,
    json: oldV4Json(def.id),
}));
const mossV4Workflow = { id: mossDef.id, name: mossDef.name, json: oldV4Json(mossDef.id) };
const v4AnimaJson = JSON.stringify(animaDef.object, null, 2);
const v4AnimaWorkflow = { id: animaDef.id, name: animaDef.name, json: v4AnimaJson };

const unmodifiedV4Install = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, v4AnimaWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyModel: 'manual-anima.safetensors',
            comfyVae: 'anima-old-vae.safetensors',
            comfyTextEncoder: 'anima-old-te.safetensors',
            comfyDenoise: 0.5,
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, ...kreaV4Workflows],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyModel: 'manual-krea.safetensors',
            comfyVae: 'old-vae.safetensors',
            comfyTextEncoder: 'old-te.safetensors',
            comfyDenoise: 0.25,
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, mossV4Workflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyModel: 'manual-moss.safetensors',
            comfyVae: 'old-moss-vae.safetensors',
            comfyTextEncoder: 'old-moss-te.safetensors',
            comfyDenoise: 0.5,
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const v4Sync = engineApi.syncBundledPresetsWithVersion(unmodifiedV4Install, 4);
check('v4 の未編集インストールは v5 へ同期される',
    [v4Sync.applied, v4Sync.changed, v4Sync.version], [true, true, 5]);
check('v4 の未編集 Krea2 3件は同じ位置・id・名前で v5 に置換され bundledModel が付く',
    unmodifiedV4Install.krea2.comfyWorkflows,
    [userWorkflow, ...[animeDef, realDef, twoRefDef].map(def => ({
        id: def.id,
        name: def.name,
        json: JSON.stringify(def.object, null, 2),
        bundledModel: EXPECTED_MODELS[def.id],
    }))]);
check('v4 の未編集 Moss は同じ位置・id・名前で v5 に置換され bundledModel が付く',
    unmodifiedV4Install.moss.comfyWorkflows,
    [userWorkflow, {
        id: mossDef.id,
        name: mossDef.name,
        json: JSON.stringify(mossDef.object, null, 2),
        bundledModel: MOSS_MODEL,
    }]);
check('v4→v5 でワークフロー内容の変わらない Anima は JSON を保ち bundledModel だけ付く',
    unmodifiedV4Install.anima.comfyWorkflows,
    [userWorkflow, {
        id: animaDef.id,
        name: animaDef.name,
        json: v4AnimaJson,
        bundledModel: ANIMA_MODEL,
    }]);
check('v4→v5 で置換された Krea2/Moss の非モデルパラメータは既定値から再適用される',
    [
        unmodifiedV4Install.krea2.comfyVae, unmodifiedV4Install.krea2.comfyTextEncoder, unmodifiedV4Install.krea2.comfyDenoise,
        unmodifiedV4Install.moss.comfyVae, unmodifiedV4Install.moss.comfyTextEncoder, unmodifiedV4Install.moss.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
    ]);
check('v4→v5 で Anima のパラメータは再適用されない',
    [unmodifiedV4Install.anima.comfyVae, unmodifiedV4Install.anima.comfyTextEncoder, unmodifiedV4Install.anima.comfyDenoise],
    ['anima-old-vae.safetensors', 'anima-old-te.safetensors', 0.5]);
check('v4→v5 でも使用中のユーザーワークフローと手動編集モデルは変わらない',
    [unmodifiedV4Install.krea2.comfyActiveWorkflowId, unmodifiedV4Install.moss.comfyActiveWorkflowId,
        unmodifiedV4Install.anima.comfyActiveWorkflowId,
        unmodifiedV4Install.krea2.comfyModel, unmodifiedV4Install.moss.comfyModel, unmodifiedV4Install.anima.comfyModel],
    ['wf-user-krea', 'wf-user-krea', 'wf-user-krea',
        'manual-krea.safetensors', 'manual-moss.safetensors', 'manual-anima.safetensors']);

// 使用中が Real のときは追加・同期で Anime のモデルに上書きされない（逆方向の確認）
{
    const activeRealInstall = {
        anima: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
        krea2: engineApi.createIllustrationEngineState({
            source: {
                comfyWorkflows: kreaV4Workflows.map(w => Object.assign({}, w)),
                comfyActiveWorkflowId: realDef.id,
                comfyModel: KREA2_ANIME_MODEL,
            },
            defaultWorkflows: false,
        }),
        moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
        h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    };
    engineApi.syncBundledPresetsWithVersion(activeRealInstall, 4);
    check('v4→v5 で使用中が Real なら Anime ではなく Real の既定モデルになる',
        [activeRealInstall.krea2.comfyActiveWorkflowId, activeRealInstall.krea2.comfyModel],
        [realDef.id, KREA2_REAL_MODEL]);
    // 既に v5 の状態で更に 2ref を足しても、使用中でない Anime/2ref のモデルにはならない
    activeRealInstall.krea2.comfyWorkflows = activeRealInstall.krea2.comfyWorkflows.filter(w => w.id !== twoRefDef.id);
    activeRealInstall.krea2.comfyModel = KREA2_ANIME_MODEL;
    engineApi.addBundledPresetsToEngine(activeRealInstall.krea2, 'krea2');
    check('Real 使用中に 2ref を追加しても Anime/2ref ではなく使用中の Real の既定モデルになる',
        [activeRealInstall.krea2.comfyActiveWorkflowId, activeRealInstall.krea2.comfyModel],
        [realDef.id, KREA2_REAL_MODEL]);
}

// 編集済みの v4 同梱は残し、v5 を別名・別 id で追加する（Anima は内容不変なので追加しない）
const editedV4Real = JSON.parse(oldV4Json(realDef.id));
editedV4Real['8'].inputs.ref_boost = 9;
const editedV4RealJson = JSON.stringify(editedV4Real, null, 2);
const editedV4Moss = JSON.parse(oldV4Json(mossDef.id));
editedV4Moss['12'].inputs.strength = 0.5;
const editedV4MossJson = JSON.stringify(editedV4Moss, null, 2);
const editedV4Anima = JSON.parse(v4AnimaJson);
editedV4Anima['8'].inputs.strength = 0.9;
const editedV4AnimaJson = JSON.stringify(editedV4Anima, null, 2);
const editedV4Install = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, { id: animaDef.id, name: animaDef.name, json: editedV4AnimaJson }],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'anima-old-vae.safetensors',
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                userWorkflow,
                kreaV4Workflows[0],
                { id: realDef.id, name: realDef.name, json: editedV4RealJson },
                kreaV4Workflows[2],
            ],
            comfyActiveWorkflowId: realDef.id,
            comfyModel: 'manual-real.safetensors',
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [{ id: mossDef.id, name: mossDef.name, json: editedV4MossJson }],
            comfyActiveWorkflowId: mossDef.id,
            comfyModel: 'manual-moss.safetensors',
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const editedV4Sync = engineApi.syncBundledPresetsWithVersion(editedV4Install, 4);
check('v4 の編集済み同梱があっても changed=true', [editedV4Sync.applied, editedV4Sync.changed], [true, true]);
check('編集済み v4 Krea2 Real は残り、未編集は同じ位置で置換、新版は別名・別 id で追加',
    editedV4Install.krea2.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json, null],
        [animeDef.id, animeDef.name, JSON.stringify(animeDef.object, null, 2), KREA2_ANIME_MODEL],
        [realDef.id, realDef.name, editedV4RealJson, null],
        [twoRefDef.id, twoRefDef.name, JSON.stringify(twoRefDef.object, null, 2), KREA2_ANIME_MODEL],
        [realDef.id + '-2', realDef.name + ' (2)', JSON.stringify(realDef.object, null, 2), KREA2_REAL_MODEL],
    ]);
check('編集済み v4 Moss は残り、新版は別名・別 id で追加',
    editedV4Install.moss.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [mossDef.id, mossDef.name, editedV4MossJson, null],
        [mossDef.id + '-2', mossDef.name + ' (2)', JSON.stringify(mossDef.object, null, 2), MOSS_MODEL],
    ]);
check('v4 で内容の変わらない編集済み Anima は残り、新版を重複追加しない',
    editedV4Install.anima.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json, null],
        [animaDef.id, animaDef.name, editedV4AnimaJson, null],
    ]);
check('編集済み v4 同梱の残存でも選択中ワークフローは奪わない',
    [editedV4Install.krea2.comfyActiveWorkflowId, editedV4Install.moss.comfyActiveWorkflowId],
    [realDef.id, mossDef.id]);
check('編集済みの使用中エントリには bundledModel が付かず手動編集モデルも上書きされない',
    [editedV4Install.krea2.comfyModel, editedV4Install.moss.comfyModel],
    ['manual-real.safetensors', 'manual-moss.safetensors']);
check('編集済み v4 同梱の追加でも非モデルパラメータはプリセット既定へ',
    [
        editedV4Install.krea2.comfyVae, editedV4Install.krea2.comfyTextEncoder, editedV4Install.krea2.comfyDenoise,
        editedV4Install.moss.comfyVae, editedV4Install.moss.comfyTextEncoder, editedV4Install.moss.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
    ]);
check('編集済み v4 Anima のパラメータは再適用されない',
    editedV4Install.anima.comfyVae, 'anima-old-vae.safetensors');
const editedV4After = JSON.stringify(editedV4Install);
const editedV4Retry = engineApi.syncBundledPresetsWithVersion(editedV4Install, 4);
check('同じ旧バージョン(4)で再同期しても v5 を重複追加しない',
    [editedV4Retry.changed, JSON.stringify(editedV4Install)], [false, editedV4After]);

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
