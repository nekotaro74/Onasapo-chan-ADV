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
        unet: 'Krea2\\Krea2_for comic\\krea2_turbo_anime_int8_convrot.safetensors',
    },
    {
        def: realDef, powerId: '14', samplerId: '11', modelConsumerId: '8', clipConsumerIds: ['9', '10'],
        unet: 'Krea2\\kroma-v0.3-txtfusion-edition-turbo-int8-convrot-simple.safetensors',
    },
    {
        def: twoRefDef, powerId: '16', samplerId: '13', modelConsumerId: '10', clipConsumerIds: ['11', '12'],
        unet: 'Krea2\\Krea2_for comic\\krea2_turbo_anime_int8_convrot.safetensors',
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
    check(def.name + ' の unet_name はトークン化されない', def.object['1'].inputs.unet_name, unet);
    checkTrue(def.name + ' に %model% / %checkpoint% は入らない',
        !JSON.stringify(def.object).includes('%model%') && !JSON.stringify(def.object).includes('%checkpoint%'));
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
check('Moss SnapRef の unet_name はトークン化されない',
    mossDef.object['1'].inputs.unet_name, 'Moss Image\\CottonMoss_test_turbo.safetensors');
checkTrue('Moss SnapRef に %model% / %checkpoint% は入らない',
    !JSON.stringify(mossDef.object).includes('%model%') && !JSON.stringify(mossDef.object).includes('%checkpoint%'));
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

// ── v3（A3c まで）の同梱オブジェクト。A3d の v3→v4 差し替え検証で使う ──
const KREA2_TE_V3 = 'Krea2\\Krea2-Engineer-V1-fp8_scaled.safetensors';
const KREA2_VAE_V3 = 'qwen_image_vae.safetensors';
const MOSS_TE_V3 = 'Moss Image\\qwen3.5_9b_int8_convrot.safetensors';
const MOSS_VAE_V3 = 'Moss Image\\flux2-vae_small.safetensors';
const buildOldV3Krea = (def, { powerId, samplerId, modelConsumerId, clipConsumerIds }) => {
    const old = JSON.parse(JSON.stringify(def.object));
    if (old['2'].inputs.clip_name !== '%text_encoder%' || old['3'].inputs.vae_name !== '%vae%'
        || old[samplerId].inputs.denoise !== '%denoise%') {
        throw new Error('v3 旧オブジェクトの逆構築前提が崩れています: ' + def.name);
    }
    old['2'].inputs.clip_name = KREA2_TE_V3;
    old['3'].inputs.vae_name = KREA2_VAE_V3;
    old[samplerId].inputs.denoise = 1;
    old[modelConsumerId].inputs.model = ['4', 0];
    clipConsumerIds.forEach(id => { old[id].inputs.clip = ['4', 1]; });
    delete old[powerId];
    return old;
};
const oldV3Objects = {};
kreaA3dCases.forEach(item => {
    oldV3Objects[item.def.id] = buildOldV3Krea(item.def, item);
});
{
    const old = JSON.parse(JSON.stringify(mossDef.object));
    if (old['2'].inputs.clip_name !== '%text_encoder%' || old['3'].inputs.vae_name !== '%vae%'
        || old['9'].inputs.denoise !== '%denoise%') {
        throw new Error('v3 旧オブジェクトの逆構築前提が崩れています: ' + mossDef.name);
    }
    old['2'].inputs.clip_name = MOSS_TE_V3;
    old['3'].inputs.vae_name = MOSS_VAE_V3;
    old['9'].inputs.denoise = 1;
    old['7'].inputs.model = ['1', 0];
    old['4'].inputs.clip = ['2', 0];
    old['5'].inputs.clip = ['2', 0];
    delete old['15'];
    oldV3Objects[mossDef.id] = old;
}
check('v3 前回同梱は A3d で内容が変わった4件（Anima は含めない）',
    Object.keys(engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS),
    [animeDef.id, realDef.id, twoRefDef.id, mossDef.id]);
check('v3 前回同梱は A3d 変更前の固定値そのもの',
    engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS, oldV3Objects);
check('v3 前回同梱の Anima キーは無い',
    Object.prototype.hasOwnProperty.call(engineApi.BUNDLED_PRESETS_PREVIOUS_OBJECTS, animaDef.id), false);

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
                {
                    id: 'wf-bundled-krea2-identity-anime',
                    name: 'Krea2 Identity Anime',
                    json: JSON.stringify(oldV3Objects['wf-bundled-krea2-identity-anime'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-real',
                    name: 'Krea2 Identity Real',
                    json: JSON.stringify(oldV3Objects['wf-bundled-krea2-identity-real'], null, 2),
                },
                {
                    id: 'wf-bundled-krea2-identity-2ref-anime',
                    name: 'Krea2 Identity 2ref Anime',
                    json: JSON.stringify(oldV3Objects['wf-bundled-krea2-identity-2ref-anime'], null, 2),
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
                    json: JSON.stringify(oldV3Objects['wf-bundled-moss-snapref-house'], null, 2),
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
check('旧マーカー(1)の既存 Krea2/Moss 同梱は同じ位置で v4 JSON に置換される',
    [oldInstall.krea2.comfyWorkflows[1].json, oldInstall.krea2.comfyWorkflows[2].json,
        oldInstall.krea2.comfyWorkflows[3].json, oldInstall.moss.comfyWorkflows[1].json],
    [JSON.stringify(animeDef.object, null, 2), JSON.stringify(realDef.object, null, 2),
        JSON.stringify(twoRefDef.object, null, 2), JSON.stringify(mossDef.object, null, 2)]);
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

// ── A3d: v3 → v4（未編集の前回同梱は差し替え、編集済みは保護して別名追加、Anima は不変） ──
const oldV3Json = (id) => JSON.stringify(oldV3Objects[id], null, 2);
const kreaV3Workflows = [animeDef, realDef, twoRefDef].map(def => ({
    id: def.id,
    name: def.name,
    json: oldV3Json(def.id),
}));
const mossV3Workflow = { id: mossDef.id, name: mossDef.name, json: oldV3Json(mossDef.id) };
const v3AnimaJson = JSON.stringify(animaDef.object, null, 2);
const v3AnimaWorkflow = { id: animaDef.id, name: animaDef.name, json: v3AnimaJson };

const unmodifiedV3Install = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, v3AnimaWorkflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'anima-old-vae.safetensors',
            comfyTextEncoder: 'anima-old-te.safetensors',
            comfyDenoise: 0.5,
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, ...kreaV3Workflows],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'old-vae.safetensors',
            comfyTextEncoder: 'old-te.safetensors',
            comfyDenoise: 0.25,
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, mossV3Workflow],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'old-moss-vae.safetensors',
            comfyTextEncoder: 'old-moss-te.safetensors',
            comfyDenoise: 0.5,
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const v3Sync = engineApi.syncBundledPresetsWithVersion(unmodifiedV3Install, 3);
check('v3 の未編集インストールは v4 へ同期される',
    [v3Sync.applied, v3Sync.changed, v3Sync.version], [true, true, 4]);
check('v3 の未編集 Krea2 3件は同じ位置・id・名前で v4 に置き換わる',
    unmodifiedV3Install.krea2.comfyWorkflows,
    [userWorkflow, ...[animeDef, realDef, twoRefDef].map(def => ({
        id: def.id,
        name: def.name,
        json: JSON.stringify(def.object, null, 2),
    }))]);
check('v3 の未編集 Moss は同じ位置・id・名前で v4 に置き換わる',
    unmodifiedV3Install.moss.comfyWorkflows,
    [userWorkflow, { id: mossDef.id, name: mossDef.name, json: JSON.stringify(mossDef.object, null, 2) }]);
check('v3→v4 で内容の変わらない Anima は触られない',
    unmodifiedV3Install.anima.comfyWorkflows,
    [userWorkflow, v3AnimaWorkflow]);
check('v3 置換で Krea2/Moss のパラメータが既定値から再適用される',
    [
        unmodifiedV3Install.krea2.comfyVae, unmodifiedV3Install.krea2.comfyTextEncoder, unmodifiedV3Install.krea2.comfyDenoise,
        unmodifiedV3Install.moss.comfyVae, unmodifiedV3Install.moss.comfyTextEncoder, unmodifiedV3Install.moss.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
    ]);
check('v3→v4 で Anima のパラメータは再適用されない',
    [unmodifiedV3Install.anima.comfyVae, unmodifiedV3Install.anima.comfyTextEncoder, unmodifiedV3Install.anima.comfyDenoise],
    ['anima-old-vae.safetensors', 'anima-old-te.safetensors', 0.5]);
check('v3 置換でも使用中のユーザーワークフローは変わらない',
    [unmodifiedV3Install.krea2.comfyActiveWorkflowId, unmodifiedV3Install.moss.comfyActiveWorkflowId],
    ['wf-user-krea', 'wf-user-krea']);

// 編集済みの v3 同梱は残し、v4 を別名・別 id で追加する（Anima は不変なので追加しない）
const editedKreaReal = JSON.parse(oldV3Json(realDef.id));
editedKreaReal['8'].inputs.ref_boost = 9;
const editedKreaRealJson = JSON.stringify(editedKreaReal, null, 2);
const editedMoss = JSON.parse(oldV3Json(mossDef.id));
editedMoss['12'].inputs.strength = 0.5;
const editedMossJson = JSON.stringify(editedMoss, null, 2);
const editedAnima = JSON.parse(v3AnimaJson);
editedAnima['8'].inputs.strength = 0.9;
const editedAnimaJson = JSON.stringify(editedAnima, null, 2);
const editedV3Install = {
    anima: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [userWorkflow, { id: animaDef.id, name: animaDef.name, json: editedAnimaJson }],
            comfyActiveWorkflowId: 'wf-user-krea',
            comfyVae: 'anima-old-vae.safetensors',
        },
        defaultWorkflows: false,
    }),
    krea2: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [
                userWorkflow,
                kreaV3Workflows[0],
                { id: realDef.id, name: realDef.name, json: editedKreaRealJson },
                kreaV3Workflows[2],
            ],
            comfyActiveWorkflowId: realDef.id,
        },
        defaultWorkflows: false,
    }),
    moss: engineApi.createIllustrationEngineState({
        source: {
            comfyWorkflows: [{ id: mossDef.id, name: mossDef.name, json: editedMossJson }],
            comfyActiveWorkflowId: mossDef.id,
        },
        defaultWorkflows: false,
    }),
    h3: engineApi.createIllustrationEngineState({ defaultWorkflows: false }),
};
const editedV3Sync = engineApi.syncBundledPresetsWithVersion(editedV3Install, 3);
check('v3 の編集済み同梱があっても changed=true', [editedV3Sync.applied, editedV3Sync.changed], [true, true]);
check('編集済み v3 Krea2 Real は残り、未編集は同じ位置で置換、新版は別名・別 id で追加',
    editedV3Install.krea2.comfyWorkflows.map(w => [w.id, w.name, w.json]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json],
        [animeDef.id, animeDef.name, JSON.stringify(animeDef.object, null, 2)],
        [realDef.id, realDef.name, editedKreaRealJson],
        [twoRefDef.id, twoRefDef.name, JSON.stringify(twoRefDef.object, null, 2)],
        [realDef.id + '-2', realDef.name + ' (2)', JSON.stringify(realDef.object, null, 2)],
    ]);
check('編集済み v3 Moss は残り、新版は別名・別 id で追加',
    editedV3Install.moss.comfyWorkflows.map(w => [w.id, w.name, w.json]),
    [
        [mossDef.id, mossDef.name, editedMossJson],
        [mossDef.id + '-2', mossDef.name + ' (2)', JSON.stringify(mossDef.object, null, 2)],
    ]);
check('v3 で内容の変わらない編集済み Anima は残り、新版を重複追加しない',
    editedV3Install.anima.comfyWorkflows.map(w => [w.id, w.name, w.json]),
    [
        [userWorkflow.id, userWorkflow.name, userWorkflow.json],
        [animaDef.id, animaDef.name, editedAnimaJson],
    ]);
check('編集済み v3 同梱の残存でも選択中ワークフローは奪わない',
    [editedV3Install.krea2.comfyActiveWorkflowId, editedV3Install.moss.comfyActiveWorkflowId],
    [realDef.id, mossDef.id]);
check('編集済み v3 同梱の追加でもパラメータはプリセット既定へ',
    [
        editedV3Install.krea2.comfyVae, editedV3Install.krea2.comfyTextEncoder, editedV3Install.krea2.comfyDenoise,
        editedV3Install.moss.comfyVae, editedV3Install.moss.comfyTextEncoder, editedV3Install.moss.comfyDenoise,
    ],
    [
        animeDef.params.vae, animeDef.params.text_encoder, animeDef.params.denoise,
        mossDef.params.vae, mossDef.params.text_encoder, mossDef.params.denoise,
    ]);
const editedV3After = JSON.stringify(editedV3Install);
const editedV3Retry = engineApi.syncBundledPresetsWithVersion(editedV3Install, 3);
check('同じ旧バージョン(3)で再同期しても v4 を重複追加しない',
    [editedV3Retry.changed, JSON.stringify(editedV3Install)], [false, editedV3After]);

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
