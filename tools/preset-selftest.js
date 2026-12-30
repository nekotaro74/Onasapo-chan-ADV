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
check('A5a Anima SnapRef の SnapRefSimple は参照トークン化され params に既定値を持つ',
    {
        mode: animaDef.object['8'].inputs.mode,
        strength: animaDef.object['8'].inputs.strength,
        fidelity: animaDef.object['8'].inputs.fidelity,
        two_characters: animaDef.object['8'].inputs.two_characters,
        strength_2: animaDef.object['8'].inputs.strength_2,
        adapter: animaDef.object['8'].inputs.adapter,
        params: [animaDef.params.strength, animaDef.params.fidelity, animaDef.params.strength_2],
    },
    {
        mode: 'Character & Style', strength: '%ref_strength%', fidelity: '%ref_fidelity%',
        two_characters: true, strength_2: '%ref_strength2%',
        adapter: 'Anima\\制御系\\snapref_v3.safetensors',
        params: [0.75, 0.5, 1],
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
check('A5a Moss SnapRef の SnapRefMoss(12) は参照トークン化され params に既定値を持つ',
    {
        adapter: mossDef.object['12'].inputs.adapter,
        strength: mossDef.object['12'].inputs.strength,
        fidelity: mossDef.object['12'].inputs.fidelity,
        weight_1: mossDef.object['12'].inputs.weight_1,
        weight_2: mossDef.object['12'].inputs.weight_2,
        params: [mossDef.params.strength, mossDef.params.fidelity, mossDef.params.weight_1, mossDef.params.weight_2],
    },
    {
        adapter: 'snapref_moss_v1_pre1.safetensors',
        strength: '%ref_strength%', fidelity: '%ref_fidelity%',
        weight_1: '%ref_weight1%', weight_2: '%ref_weight2%',
        params: [1, 0.25, 1, 1],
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

// ── A5a: 参照・編集パラメータのトークン化・UI 状態・切替・保存 ──────────
const REF_TOKEN_FIELDS = [
    ['ref_strength', 'comfyRefStrength', 1.0],
    ['ref_fidelity', 'comfyRefFidelity', 0.5],
    ['ref_strength2', 'comfyRefStrength2', 1.0],
    ['ref_weight1', 'comfyRefWeight1', 1.0],
    ['ref_weight2', 'comfyRefWeight2', 1.0],
    ['ref_boost', 'comfyRefBoost', 2.0],
    ['ref_boost_a', 'comfyRefBoostA', 1.0],
];
const defaultRefEngine = engineApi.createIllustrationEngineState({ defaultWorkflows: false });
REF_TOKEN_FIELDS.forEach(([token, field, defaultValue]) => {
    checkTrue('A5a builtinTokens に ' + token + ' がある',
        illustrationUtils.builtinTokens().includes(token));
    checkTrue('A5a deferredTokens に ' + token + ' は入らない',
        !illustrationUtils.deferredTokens().includes(token));
    check('A5a カスタムプレースホルダ名に ' + token + ' は使えない',
        illustrationUtils.normalizeCustomToken(token), '');
    check('A5a engine 既定値 ' + field, defaultRefEngine[field], defaultValue);
});

check('A5a Krea2 Anime/Real の node 8 は ref_boost トークン',
    [animeDef.object['8'].inputs.ref_boost, animeDef.object['8'].inputs.ref_boost_a,
        realDef.object['8'].inputs.ref_boost, realDef.object['8'].inputs.ref_boost_a],
    ['%ref_boost%', '%ref_boost_a%', '%ref_boost%', '%ref_boost_a%']);
check('A5a Krea2 2ref の node 10 は ref_boost トークン',
    [twoRefDef.object['10'].inputs.ref_boost, twoRefDef.object['10'].inputs.ref_boost_a],
    ['%ref_boost%', '%ref_boost_a%']);
check('A5a Krea2 の params 既定（Anime/Real は 2/1、2ref は 2.5/1）',
    [[animeDef.params.ref_boost, animeDef.params.ref_boost_a],
        [realDef.params.ref_boost, realDef.params.ref_boost_a],
        [twoRefDef.params.ref_boost, twoRefDef.params.ref_boost_a]],
    [[2, 1], [2, 1], [2.5, 1]]);
check('A5a 全5件のワークフローに参照トークンが入る', engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => {
    const text = JSON.stringify(def.object);
    return ['%ref_strength%', '%ref_fidelity%', '%ref_strength2%', '%ref_weight1%', '%ref_weight2%',
        '%ref_boost%', '%ref_boost_a%'].filter(token => text.includes(token)).sort();
}), [
    ['%ref_boost%', '%ref_boost_a%'],
    ['%ref_boost%', '%ref_boost_a%'],
    ['%ref_boost%', '%ref_boost_a%'],
    ['%ref_fidelity%', '%ref_strength%', '%ref_weight1%', '%ref_weight2%'],
    ['%ref_fidelity%', '%ref_strength%', '%ref_strength2%'],
]);
check('A5a 同梱プリセット params の参照既定値',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => {
        const p = def.params;
        return [p.strength, p.fidelity, p.strength_2, p.weight_1, p.weight_2, p.ref_boost, p.ref_boost_a];
    }),
    [
        [undefined, undefined, undefined, undefined, undefined, 2, 1],
        [undefined, undefined, undefined, undefined, undefined, 2, 1],
        [undefined, undefined, undefined, undefined, undefined, 2.5, 1],
        [1, 0.25, undefined, 1, 1, undefined, undefined],
        [0.75, 0.5, 1, undefined, undefined, undefined, undefined],
    ]);

// トークンは whole-value で数値として差し込まれる（文字列にならない）
const numericOverride = Object.assign({}, state.settings, {
    comfyRefStrength: 0.61, comfyRefFidelity: 0.42, comfyRefStrength2: 0.83,
    comfyRefWeight1: 0.91, comfyRefWeight2: 0.72,
    comfyRefBoost: 2.5, comfyRefBoostA: 1.25,
});
const preparedNumeric = illustrationUtils.prepareWorkflow({
    '1': { class_type: 'SnapRefSimple', inputs: {
        strength: '%ref_strength%', fidelity: '%ref_fidelity%', strength_2: '%ref_strength2%',
        weight_1: '%ref_weight1%', weight_2: '%ref_weight2%',
        ref_boost: '%ref_boost%', ref_boost_a: '%ref_boost_a%',
        note: 'boost=%ref_boost%',
    } },
    '9': { class_type: 'SaveImage', inputs: { images: null } },
}, numericOverride);
checkTrue('A5a 数値トークンの prepareWorkflow が通る', preparedNumeric.ok, preparedNumeric.error);
check('A5a whole-value トークンは数値として入り、文中は文字列になる',
    [typeof preparedNumeric.object['1'].inputs.strength, preparedNumeric.object['1'].inputs.strength,
        typeof preparedNumeric.object['1'].inputs.fidelity, preparedNumeric.object['1'].inputs.fidelity,
        typeof preparedNumeric.object['1'].inputs.strength_2, preparedNumeric.object['1'].inputs.strength_2,
        typeof preparedNumeric.object['1'].inputs.weight_1, preparedNumeric.object['1'].inputs.weight_1,
        typeof preparedNumeric.object['1'].inputs.weight_2, preparedNumeric.object['1'].inputs.weight_2,
        typeof preparedNumeric.object['1'].inputs.ref_boost, preparedNumeric.object['1'].inputs.ref_boost,
        typeof preparedNumeric.object['1'].inputs.ref_boost_a, preparedNumeric.object['1'].inputs.ref_boost_a,
        preparedNumeric.object['1'].inputs.note],
    ['number', 0.61, 'number', 0.42, 'number', 0.83, 'number', 0.91, 'number', 0.72,
        'number', 2.5, 'number', 1.25, 'boost=2.5']);
const preparedDefaults = illustrationUtils.prepareWorkflow({
    '1': { class_type: 'Krea2EditModelPatch', inputs: { ref_boost: '%ref_boost%', ref_boost_a: '%ref_boost_a%' } },
    '9': { class_type: 'SaveImage', inputs: { images: null } },
}, state.settings);
check('A5a 未設定時の数値トークンは既定値になる',
    [preparedDefaults.object['1'].inputs.ref_boost, preparedDefaults.object['1'].inputs.ref_boost_a],
    [2.0, 1.0]);
kreaA3dCases.forEach(({ def, modelConsumerId }) => {
    const prepared = illustrationUtils.prepareWorkflow(def.object, numericOverride);
    checkTrue('A5a ' + def.name + ' は数値トークン込みで prepareWorkflow が通る', prepared.ok, prepared.error);
    check('A5a ' + def.name + ' の ref_boost は数値で差し込まれる',
        [prepared.object[modelConsumerId].inputs.ref_boost, prepared.object[modelConsumerId].inputs.ref_boost_a,
            typeof prepared.object[modelConsumerId].inputs.ref_boost],
        [2.5, 1.25, 'number']);
});
{
    const preparedMoss = illustrationUtils.prepareWorkflow(mossDef.object, numericOverride);
    check('A5a Moss の参照パラメータは数値で差し込まれる',
        [preparedMoss.object['12'].inputs.strength, preparedMoss.object['12'].inputs.fidelity,
            preparedMoss.object['12'].inputs.weight_1, preparedMoss.object['12'].inputs.weight_2],
        [0.61, 0.42, 0.91, 0.72]);
    const preparedAnima = illustrationUtils.prepareWorkflow(animaDef.object, numericOverride);
    check('A5a Anima の参照パラメータは数値で差し込まれる',
        [preparedAnima.object['8'].inputs.strength, preparedAnima.object['8'].inputs.fidelity,
            preparedAnima.object['8'].inputs.strength_2],
        [0.61, 0.42, 0.83]);
}
{
    const mapped = {};
    engineApi.applyBundledPresetParams(mapped, {
        strength: 0.8, fidelity: 0.3, strength_2: 0.9,
        weight_1: 0.7, weight_2: 0.6, ref_boost: 3.5, ref_boost_a: 2,
    }, { includeModel: false });
    check('A5a applyBundledPresetParams が参照パラメータを新フィールドへ写す',
        [mapped.comfyRefStrength, mapped.comfyRefFidelity, mapped.comfyRefStrength2,
            mapped.comfyRefWeight1, mapped.comfyRefWeight2, mapped.comfyRefBoost, mapped.comfyRefBoostA],
        [0.8, 0.3, 0.9, 0.7, 0.6, 3.5, 2]);
}
check('A5a 同梱エントリは bundledParams を保存する',
    engineApi.BUNDLED_ILLUSTRATION_PRESETS.map(def => {
        const state = engineApi.createIllustrationEngineState({
            source: {
                comfyWorkflows: JSON.parse(JSON.stringify(fresh[def.engine].comfyWorkflows)),
                comfyActiveWorkflowId: def.id,
            },
            defaultWorkflows: false,
        });
        const record = state.comfyWorkflows.find(w => w.id === def.id);
        return record && record.bundledParams;
    }),
    [
        { ref_boost: 2, ref_boost_a: 1 },
        { ref_boost: 2, ref_boost_a: 1 },
        { ref_boost: 2.5, ref_boost_a: 1 },
        { strength: 1, fidelity: 0.25, weight_1: 1, weight_2: 1 },
        { strength: 0.75, fidelity: 0.5, strength_2: 1 },
    ]);

// 切替: Krea2 Anime → 2ref で comfyRefBoost 2 → 2.5、Anima 切替で strength/fidelity/strength_2
{
    const switchingRefs = engineApi.createIllustrationEngineState({
        engineId: 'krea2',
        source: {
            comfyWorkflows: JSON.parse(JSON.stringify(fresh.krea2.comfyWorkflows)),
            comfyActiveWorkflowId: animeDef.id,
        },
        defaultWorkflows: false,
    });
    check('A5a Krea2 Anime の初期参照パラメータ',
        [switchingRefs.comfyRefBoost, switchingRefs.comfyRefBoostA], [2, 1]);
    const toTwoRefRefs = engineApi.switchActiveWorkflowPure(switchingRefs, twoRefDef.id);
    check('A5a Krea2 Anime → 2ref で comfyRefBoost が 2 → 2.5',
        [toTwoRefRefs, switchingRefs.comfyRefBoost, switchingRefs.comfyRefBoostA], [true, 2.5, 1]);
    const toAnimeRefs = engineApi.switchActiveWorkflowPure(switchingRefs, animeDef.id);
    check('A5a Krea2 2ref → Anime で comfyRefBoost が 2.5 → 2',
        [toAnimeRefs, switchingRefs.comfyRefBoost, switchingRefs.comfyRefBoostA], [true, 2, 1]);

    const switchingAnima = engineApi.createIllustrationEngineState({
        engineId: 'anima',
        source: {
            comfyWorkflows: JSON.parse(JSON.stringify(fresh.anima.comfyWorkflows)),
            comfyActiveWorkflowId: 'wf-anima-turbo',
        },
        defaultWorkflows: false,
    });
    switchingAnima.comfyRefStrength = 0.2;
    switchingAnima.comfyRefFidelity = 0.9;
    switchingAnima.comfyRefStrength2 = 0.3;
    const toAnimaBundled = engineApi.switchActiveWorkflowPure(switchingAnima, animaDef.id);
    check('A5a Anima 同梱への切替で strength/fidelity/strength_2 が既定値になる',
        [toAnimaBundled, switchingAnima.comfyModel,
            switchingAnima.comfyRefStrength, switchingAnima.comfyRefFidelity, switchingAnima.comfyRefStrength2],
        [true, ANIMA_MODEL, 0.75, 0.5, 1]);
    const toAnimaTurbo = engineApi.switchActiveWorkflowPure(switchingAnima, 'wf-anima-turbo');
    check('A5a 同梱から通常ワークフローへ切替では参照パラメータを触らない',
        [toAnimaTurbo, switchingAnima.comfyRefStrength, switchingAnima.comfyRefFidelity, switchingAnima.comfyRefStrength2],
        [false, 0.75, 0.5, 1]);

    // 手動編集は同じワークフローの再選択・通常再読み込みで保持される
    switchingRefs.comfyRefBoost = 3.75;
    const sameRefs = engineApi.switchActiveWorkflowPure(switchingRefs, animeDef.id);
    check('A5a 同じワークフローの再選択では手動編集の参照パラメータを保持',
        [sameRefs, switchingRefs.comfyRefBoost], [false, 3.75]);
    const reloadedRefs = engineApi.normalizeIllustrationEnginesMap({
        krea2: JSON.parse(JSON.stringify(switchingRefs)),
    });
    check('A5a 通常再読み込みで手動編集 comfyRefBoost と bundledParams を保持',
        [reloadedRefs.krea2.comfyRefBoost,
            reloadedRefs.krea2.comfyWorkflows.map(w => w.bundledParams && w.bundledParams.ref_boost)],
        [3.75, [2, 2, 2.5]]);
    const reloadedSnapshot = JSON.stringify(reloadedRefs);
    const refReloadSync = engineApi.syncBundledPresetsWithVersion(reloadedRefs, engineApi.BUNDLED_PRESETS_VERSION);
    check('A5a バージョン同じ再読み込みでは参照パラメータが変わらない',
        [refReloadSync.applied, refReloadSync.changed, JSON.stringify(reloadedRefs)],
        [false, false, reloadedSnapshot]);
    const prepManualRefs = illustrationUtils.prepareWorkflow(
        realDef.object, Object.assign({}, reloadedRefs.krea2, state.settings, {
            comfyRefBoost: reloadedRefs.krea2.comfyRefBoost,
        }));
    check('A5a 手動編集 comfyRefBoost が生成時の %ref_boost% に入る',
        [prepManualRefs.ok, prepManualRefs.object && prepManualRefs.object['8'].inputs.ref_boost],
        [true, 3.75]);
}

// ── v5 の同梱オブジェクト（A5a で参照パラメータをトークン化する前の固定値）──
const oldV5Objects = {};
{
    const cloneV5 = (def) => {
        const old = JSON.parse(JSON.stringify(def.object));
        return old;
    };
    const oldAnime = cloneV5(animeDef);
    oldAnime['8'].inputs.ref_boost = 2;
    oldAnime['8'].inputs.ref_boost_a = 1;
    oldV5Objects[animeDef.id] = oldAnime;
    const oldReal = cloneV5(realDef);
    oldReal['8'].inputs.ref_boost = 2;
    oldReal['8'].inputs.ref_boost_a = 1;
    oldV5Objects[realDef.id] = oldReal;
    const oldTwoRef = cloneV5(twoRefDef);
    oldTwoRef['10'].inputs.ref_boost = 2.5;
    oldTwoRef['10'].inputs.ref_boost_a = 1;
    oldV5Objects[twoRefDef.id] = oldTwoRef;
    const oldMoss = cloneV5(mossDef);
    oldMoss['12'].inputs.strength = 1;
    oldMoss['12'].inputs.fidelity = 0.25;
    oldMoss['12'].inputs.weight_1 = 1;
    oldMoss['12'].inputs.weight_2 = 1;
    oldV5Objects[mossDef.id] = oldMoss;
    const oldAnima = cloneV5(animaDef);
    oldAnima['8'].inputs.strength = 0.75;
    oldAnima['8'].inputs.fidelity = 0.5;
    oldAnima['8'].inputs.strength_2 = 1;
    oldV5Objects[animaDef.id] = oldAnima;
}
check('v5 前回同梱は全5件（A5a で全件内容が変わる）',
    Object.keys(engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS),
    [animeDef.id, realDef.id, twoRefDef.id, mossDef.id, animaDef.id]);
check('v5 前回同梱は参照パラメータが固定値の旧オブジェクトそのもの',
    engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS, oldV5Objects);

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

// ── 旧バージョンマーカー(1)の既存インストールは v5 同梱を v6 へ置換し Anima を1件追加 ──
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
                    json: JSON.stringify(oldV5Objects['wf-bundled-krea2-identity-anime'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-real',
                    name: 'Krea2 Identity Real',
                    json: JSON.stringify(oldV5Objects['wf-bundled-krea2-identity-real'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-2ref-anime',
                    name: 'Krea2 Identity 2ref Anime',
                    json: JSON.stringify(oldV5Objects['wf-bundled-krea2-identity-2ref-anime'], null, 2),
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
                    json: JSON.stringify(oldV5Objects['wf-bundled-moss-snapref-house'], null, 2),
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
check('旧マーカー(1)の既存 Krea2/Moss 同梱は同じ位置で v6 JSON に置換される',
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

// ── A5a: 未編集の v5 同梱は同じ位置・id・名前で v6 へ置換され、bundledModel / bundledParams が付く ──
const oldV5Json = (id) => JSON.stringify(oldV5Objects[id], null, 2);
const kreaV5Workflows = [animeDef, realDef, twoRefDef].map(def => ({
    id: def.id,
    name: def.name,
    json: oldV5Json(def.id),
}));
const mossV5Workflow = { id: mossDef.id, name: mossDef.name, json: oldV5Json(mossDef.id) };
const v5AnimaJson = oldV5Json(animaDef.id);
const v5AnimaWorkflow = { id: animaDef.id, name: animaDef.name, json: v5AnimaJson };
const EXPECTED_BUNDLED_PARAMS = {
    [animeDef.id]: { ref_boost: 2, ref_boost_a: 1 },
    [realDef.id]: { ref_boost: 2, ref_boost_a: 1 },
    [twoRefDef.id]: { ref_boost: 2.5, ref_boost_a: 1 },
    [mossDef.id]: { strength: 1, fidelity: 0.25, weight_1: 1, weight_2: 1 },
    [animaDef.id]: { strength: 0.75, fidelity: 0.5, strength_2: 1 },
};

const unmodifiedV5Install = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, v5AnimaWorkflow],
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
            comfyWorkflows: [userWorkflow, ...kreaV5Workflows],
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
            comfyWorkflows: [userWorkflow, mossV5Workflow],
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
const v5Sync = engineApi.syncBundledPresetsWithVersion(unmodifiedV5Install, 5);
check('v5 の未編集インストールは v6 へ同期される',
    [v5Sync.applied, v5Sync.changed, v5Sync.version], [true, true, 6]);
check('v5 の未編集 Krea2 3件は同じ位置・id・名前で v6 に置換され bundledModel / bundledParams が付く',
    unmodifiedV5Install.krea2.comfyWorkflows,
    [userWorkflow, ...[animeDef, realDef, twoRefDef].map(def => ({
        id: def.id,
        name: def.name,
        json: JSON.stringify(def.object, null, 2),
        bundledModel: EXPECTED_MODELS[def.id],
        bundledParams: EXPECTED_BUNDLED_PARAMS[def.id],
    }))]);
check('v5 の未編集 Moss は同じ位置・id・名前で v6 に置換され bundledModel / bundledParams が付く',
    unmodifiedV5Install.moss.comfyWorkflows,
    [userWorkflow, {
        id: mossDef.id,
        name: mossDef.name,
        json: JSON.stringify(mossDef.object, null, 2),
        bundledModel: MOSS_MODEL,
        bundledParams: EXPECTED_BUNDLED_PARAMS[mossDef.id],
    }]);
check('v5→v6 で未編集 Anima も同じ位置・id・名前で v6 に置換され bundledModel / bundledParams が付く',
    unmodifiedV5Install.anima.comfyWorkflows,
    [userWorkflow, {
        id: animaDef.id,
        name: animaDef.name,
        json: JSON.stringify(animaDef.object, null, 2),
        bundledModel: ANIMA_MODEL,
        bundledParams: EXPECTED_BUNDLED_PARAMS[animaDef.id],
    }]);
check('v5→v6 で置換された全エンジンの非モデルパラメータは既定値から再適用される',
    [
        unmodifiedV5Install.krea2.comfyVae, unmodifiedV5Install.krea2.comfyTextEncoder, unmodifiedV5Install.krea2.comfyDenoise,
        unmodifiedV5Install.moss.comfyVae, unmodifiedV5Install.moss.comfyTextEncoder, unmodifiedV5Install.moss.comfyDenoise,
        unmodifiedV5Install.anima.comfyVae, unmodifiedV5Install.anima.comfyTextEncoder, unmodifiedV5Install.anima.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
        animaDef.params.vae, animaDef.params.text_encoder, animaDef.params.denoise,
    ]);
check('v5→v6 で参照・編集パラメータも先頭プリセット既定から再適用される',
    [
        unmodifiedV5Install.krea2.comfyRefBoost, unmodifiedV5Install.krea2.comfyRefBoostA,
        unmodifiedV5Install.moss.comfyRefStrength, unmodifiedV5Install.moss.comfyRefFidelity,
        unmodifiedV5Install.moss.comfyRefWeight1, unmodifiedV5Install.moss.comfyRefWeight2,
        unmodifiedV5Install.anima.comfyRefStrength, unmodifiedV5Install.anima.comfyRefFidelity,
        unmodifiedV5Install.anima.comfyRefStrength2,
    ],
    [2, 1, 1, 0.25, 1, 1, 0.75, 0.5, 1]);
check('v5→v6 でも使用中のユーザーワークフローと手動編集モデルは変わらない',
    [unmodifiedV5Install.krea2.comfyActiveWorkflowId, unmodifiedV5Install.moss.comfyActiveWorkflowId,
        unmodifiedV5Install.anima.comfyActiveWorkflowId,
        unmodifiedV5Install.krea2.comfyModel, unmodifiedV5Install.moss.comfyModel, unmodifiedV5Install.anima.comfyModel],
    ['wf-user-krea', 'wf-user-krea', 'wf-user-krea',
        'manual-krea.safetensors', 'manual-moss.safetensors', 'manual-anima.safetensors']);

// 使用中が Real のときは追加・同期で Anime のモデルに上書きされない（逆方向の確認）
{
    const activeRealInstall = {
        anima: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
        krea2: engineApi.createIllustrationEngineState({
            source: {
                comfyWorkflows: kreaV5Workflows.map(w => Object.assign({}, w)),
                comfyActiveWorkflowId: realDef.id,
                comfyModel: KREA2_ANIME_MODEL,
            },
            defaultWorkflows: false,
        }),
        moss: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
        h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
    };
    engineApi.syncBundledPresetsWithVersion(activeRealInstall, 5);
    check('v5→v6 で使用中が Real なら Anime ではなく Real の既定モデルになる',
        [activeRealInstall.krea2.comfyActiveWorkflowId, activeRealInstall.krea2.comfyModel,
            activeRealInstall.krea2.comfyRefBoost, activeRealInstall.krea2.comfyRefBoostA],
        [realDef.id, KREA2_REAL_MODEL, 2, 1]);
    // 既に v6 の状態で更に 2ref を足しても、使用中でない Anime/2ref のモデルにはならない
    activeRealInstall.krea2.comfyWorkflows = activeRealInstall.krea2.comfyWorkflows.filter(w => w.id !== twoRefDef.id);
    activeRealInstall.krea2.comfyModel = KREA2_ANIME_MODEL;
    engineApi.addBundledPresetsToEngine(activeRealInstall.krea2, 'krea2');
    check('Real 使用中に 2ref を追加しても Anime/2ref ではなく使用中の Real の既定モデルになる',
        [activeRealInstall.krea2.comfyActiveWorkflowId, activeRealInstall.krea2.comfyModel],
        [realDef.id, KREA2_REAL_MODEL]);
}

// 編集済みの v5 同梱は残し、v6 を別名・別 id で追加する（全5件が内容変更）
const editedV4Real = JSON.parse(oldV5Json(realDef.id));
editedV4Real['8'].inputs.ref_boost = 9;
const editedV4RealJson = JSON.stringify(editedV4Real, null, 2);
const editedV4Moss = JSON.parse(oldV5Json(mossDef.id));
editedV4Moss['12'].inputs.strength = 0.5;
const editedV4MossJson = JSON.stringify(editedV4Moss, null, 2);
const editedV4Anima = JSON.parse(v5AnimaJson);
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
                kreaV5Workflows[0],
                { id: realDef.id, name: realDef.name, json: editedV4RealJson },
                kreaV5Workflows[2],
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
const editedV4Sync = engineApi.syncBundledPresetsWithVersion(editedV4Install, 5);
check('v5 の編集済み同梱があっても changed=true', [editedV4Sync.applied, editedV4Sync.changed], [true, true]);
check('編集済み v5 Krea2 Real は残り、未編集は同じ位置で置換、新版は別名・別 id で追加',
    editedV4Install.krea2.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json, null],
        [animeDef.id, animeDef.name, JSON.stringify(animeDef.object, null, 2), KREA2_ANIME_MODEL],
        [realDef.id, realDef.name, editedV4RealJson, null],
        [twoRefDef.id, twoRefDef.name, JSON.stringify(twoRefDef.object, null, 2), KREA2_ANIME_MODEL],
        [realDef.id + '-2', realDef.name + ' (2)', JSON.stringify(realDef.object, null, 2), KREA2_REAL_MODEL],
    ]);
check('編集済み v5 Moss は残り、新版は別名・別 id で追加',
    editedV4Install.moss.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [mossDef.id, mossDef.name, editedV4MossJson, null],
        [mossDef.id + '-2', mossDef.name + ' (2)', JSON.stringify(mossDef.object, null, 2), MOSS_MODEL],
    ]);
check('編集済み v5 Anima は残り、新版は別名・別 id で追加',
    editedV4Install.anima.comfyWorkflows.map(w => [w.id, w.name, w.json, w.bundledModel || null]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json, null],
        [animaDef.id, animaDef.name, editedV4AnimaJson, null],
        [animaDef.id + '-2', animaDef.name + ' (2)', JSON.stringify(animaDef.object, null, 2), ANIMA_MODEL],
    ]);
check('編集済み v5 同梱の残存でも選択中ワークフローは奪わない',
    [editedV4Install.krea2.comfyActiveWorkflowId, editedV4Install.moss.comfyActiveWorkflowId],
    [realDef.id, mossDef.id]);
check('編集済みの使用中エントリには bundledModel / bundledParams が付かず手動編集モデルも上書きされない',
    [editedV4Install.krea2.comfyModel, editedV4Install.moss.comfyModel,
        editedV4Install.krea2.comfyWorkflows[2].bundledParams, editedV4Install.moss.comfyWorkflows[0].bundledParams],
    ['manual-real.safetensors', 'manual-moss.safetensors', undefined, undefined]);
check('編集済み v5 同梱の追加でも非モデルパラメータはプリセット既定へ',
    [
        editedV4Install.krea2.comfyVae, editedV4Install.krea2.comfyTextEncoder, editedV4Install.krea2.comfyDenoise,
        editedV4Install.moss.comfyVae, editedV4Install.moss.comfyTextEncoder, editedV4Install.moss.comfyDenoise,
        editedV4Install.anima.comfyVae, editedV4Install.anima.comfyTextEncoder, editedV4Install.anima.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
        animaDef.params.vae, animaDef.params.text_encoder, animaDef.params.denoise,
    ]);
const editedV4After = JSON.stringify(editedV4Install);
const editedV4Retry = engineApi.syncBundledPresetsWithVersion(editedV4Install, 5);
check('同じ旧バージョン(5)で再同期しても v6 を重複追加しない',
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
