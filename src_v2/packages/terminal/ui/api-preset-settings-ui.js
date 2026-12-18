/**
 * @file api-preset-settings-ui.js
 * @description API 设置页「生成预设」卡片绑定：使用内置预设防误触确认、子树收起记忆、工具调用三档分段器与思维链状态同步
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FX_THINK_MODE_NAMES } from '../data/ai-prompts-data.js';
import { WAVE_SPLIT_RULES, ZHUYIN_MAP, SENSITIVE_WORDS_EN, SENSITIVE_WORDS_ZH } from '../data/prompt-shield-dict.js';
import {
  TOOL_CALL_MODES,
  detectModelAdaptProfile,
  isMeowssiahToolModeEnabled,
  normalizeJbEnhanceOptions,
  normalizeToolCallMode,
  resolveAutoAdaptModel,
} from '../core/prompt-shield-config.js';
import { detectExternalTuringConflict } from '../core/tool-call-turing.js';
import { getHostDoc, getHostWin } from '../core/host-env.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from '../core/storage-config.js';
import { fxAutoDetectModelSource, fxDetectThinkingMode } from '../core/ai-generate.js';
import { createSettingsBinder } from './kit/settings-form.js';
import { setConditionalVisible } from './kit/conditional-fold.js';
import { confirmDialog } from './kit/dialog.js';

export const VALID_THINK_MODES = new Set(['gemini', 'gflash', 'glm', 'deepseek']);
export const EXTERNAL_TURING_CONFLICT_SUFFIX = '（检测到外部图灵脚本运行中，建议二选一）';
export { normalizeToolCallMode };

export const TOOL_CALL_MODE_HINTS = Object.freeze({
  off: '不使用工具封装，直接以文本发送与输出',
  langchao: '常规文字输出，兼容大多数渠道',
  meowssiah: '工具通道分离思考与正文，适合易截断渠道',
  turing: '对话整体走工具格式，适合强审查渠道',
});

export function normalizeSelectableToolMode(rawMode) {
  const key = typeof rawMode === 'string' ? rawMode.trim().toLowerCase() : '';
  if (key === TOOL_CALL_MODES.OFF) return TOOL_CALL_MODES.OFF;
  return normalizeToolCallMode(rawMode);
}

export const DISABLE_BUILTIN_PRESET_CONFIRM = Object.freeze({
  title: '关闭内置预设？',
  message:
    '关闭后，终端将改用你当前的酒馆主预设进行生成，可能会出现以下情况：\n' +
    '1. 若主预设关闭了世界书占位符或裁剪上下文，部分角色设定可能加载不全，容易出现人设偏移或 OOC。\n' +
    '2. 回复可能不遵循飞讯格式，或混入主预设自带的状态栏、选项等面板。\n\n' +
    '仅建议在内置预设无法破限或持续输出异常时关闭。确定要切换吗？',
  cancelText: '取消',
  confirmText: '确认关闭',
  danger: true,
});

export const detectExternalTuringRunning = (hostWin = getHostWin()) => detectExternalTuringConflict(hostWin);

export const resolveToolCallModeFromOptions = (rawOpts) => {
  const norm = normalizeJbEnhanceOptions(rawOpts);
  return norm.tool_call ? norm.tool_call_mode : TOOL_CALL_MODES.OFF;
};

export function formatToolCallModeHint(mode, { externalTuringRunning = false } = {}) {
  const safeMode = normalizeSelectableToolMode(mode);
  const base = TOOL_CALL_MODE_HINTS[safeMode] || TOOL_CALL_MODE_HINTS.langchao;
  return safeMode === 'turing' && externalTuringRunning ? `${base}${EXTERNAL_TURING_CONFLICT_SUFFIX}` : base;
}

export function formatAutoAdaptStatus({ model = '', via = '', jbEnhance = true, externalTuringRunning = false } = {}) {
  const profile = detectModelAdaptProfile(model);
  const rawMode = jbEnhance ? profile.toolCallMode : TOOL_CALL_MODES.OFF;
  const effMode = rawMode === TOOL_CALL_MODES.OFF ? TOOL_CALL_MODES.OFF : normalizeToolCallMode(rawMode);
  const thinkLabel = FX_THINK_MODE_NAMES[profile.thinkingMode] || profile.thinkingMode;
  const modelTag = model || '未设置';
  const head = via ? `当前模型（${via}）：${modelTag} → ` : `当前模型：${modelTag} → `;
  if (effMode === TOOL_CALL_MODES.TURING) {
    return `${head}图灵模式${externalTuringRunning ? EXTERNAL_TURING_CONFLICT_SUFFIX : ''}`;
  }
  if (effMode === TOOL_CALL_MODES.MEOWSSIAH) return `${head}小猫之神模式`;
  if (effMode === TOOL_CALL_MODES.LANGCHAO) return `${head}浪潮 · ${thinkLabel}`;
  return `${head}直出 · ${thinkLabel}`;
}

export function readPresetSettingsSnapshot(cfg) {
  const src = cfg && typeof cfg === 'object' ? cfg : {};
  const api = src.fx_custom_api || {};
  const jbOpts = normalizeJbEnhanceOptions(src.jb_enhance_options);
  const autoAdapt = resolveAutoAdaptModel(src);
  return {
    use_builtin_preset: src.use_builtin_preset !== false,
    auto_adapt_model: autoAdapt,
    jb_enhance: src.jb_enhance !== false,
    jb_tool_call: Boolean(jbOpts.tool_call),
    jb_tool_call_mode: resolveToolCallModeFromOptions(src.jb_enhance_options),
    jb_random_perturb: Boolean(jbOpts.random_perturb),
    jb_keyword_replace: Boolean(jbOpts.keyword_replace),
    thinking_mode_auto: autoAdapt,
    thinking_mode: VALID_THINK_MODES.has(api.thinking_mode) ? api.thinking_mode : 'gemini',
  };
}

function renderWordlistOnce(doc) {
  const wlEl = doc.getElementById('fx-jb-wordlist');
  if (!wlEl || wlEl.innerHTML) return;
  const splitWords = WAVE_SPLIT_RULES.map((r) => r.target);
  const zyKeys = Object.keys(ZHUYIN_MAP);
  wlEl.innerHTML = [
    '<summary>查看词表</summary><div class="fx-jb-wordlist-body">',
    `<div><b>关键词拆分（${splitWords.length}）：</b>${escHtml(splitWords.join('、'))}</div>`,
    `<div><b>注音转换（${zyKeys.length}）：</b>${escHtml(zyKeys.join('、'))}</div>`,
    `<div><b>中文零宽（${SENSITIVE_WORDS_ZH.length}）：</b>${escHtml(SENSITIVE_WORDS_ZH.join('、'))}</div>`,
    `<div><b>英文零宽（${SENSITIVE_WORDS_EN.length}）：</b>${escHtml(SENSITIVE_WORDS_EN.join(', '))}</div></div>`,
  ].join('');
}

/** 绑定 API 设置页「生成预设」卡片交互 */
export function bindApiPresetSettings({
  doc = getHostDoc(), hostWin = getHostWin(), store,
  getConfig = getFxGlobalConfig, saveConfig = saveFxGlobalConfig, confirm = confirmDialog,
  detectModelSource = fxAutoDetectModelSource, detectThinkingMode = fxDetectThinkingMode,
} = {}) {
  const noop = { sync: () => {}, read: () => readPresetSettingsSnapshot(getConfig()), updateThinkUI: () => {} };
  if (!doc || !store) return noop;

  let disposed = false;
  let confirmingDisable = false;
  store.add(() => { disposed = true; });
  const byId = (id) => doc.getElementById(id);

  const syncToolModeUi = (rawMode, { jbEnhance = true } = {}) => {
    const mode = normalizeSelectableToolMode(rawMode);
    const hiddenEl = byId('fx-jb-tool-mode');
    if (hiddenEl) hiddenEl.value = mode;
    const segEl = byId('fx-jb-tool-mode-seg');
    if (segEl) {
      const allowMeowssiah = isMeowssiahToolModeEnabled();
      for (const btn of Array.from(segEl.querySelectorAll('button[data-val]'))) {
        const val = btn.getAttribute('data-val');
        if (val === 'meowssiah') btn.hidden = !allowMeowssiah;
        const active = val === mode;
        btn.classList?.toggle('on', active);
        btn.setAttribute?.('aria-pressed', String(active));
      }
    }
    const toolWrap = byId('fx-jb-tool-output-wrap');
    toolWrap?.classList?.toggle('is-disabled', !jbEnhance);
    const hintEl = byId('fx-jb-tool-mode-hint');
    if (hintEl) {
      hintEl.textContent = jbEnhance
        ? formatToolCallModeHint(mode, { externalTuringRunning: detectExternalTuringRunning(hostWin) })
        : '加强破限已关闭，当前不使用工具调用';
    }
  };

  const updateThinkUI = () => {
    const autoOn = Boolean(byId('fx-api-think-auto')?.checked);
    const jbOn = Boolean(byId('fx-cfg-jbenhance')?.checked);
    const toolMode = normalizeSelectableToolMode(byId('fx-jb-tool-mode')?.value);
    const extTuring = detectExternalTuringRunning(hostWin);
    byId('fx-api-think-manual')?.classList?.toggle('is-open', !autoOn);
    const infoEl = byId('fx-api-think-auto-info');
    setConditionalVisible(infoEl, autoOn, { display: 'block' });
    if (infoEl && autoOn) {
      const src = detectModelSource();
      infoEl.textContent = formatAutoAdaptStatus({
        model: src?.model || '', via: src?.via || '', jbEnhance: jbOn, externalTuringRunning: extTuring,
      });
    }
    syncToolModeUi(toolMode, { jbEnhance: jbOn });
    const effManualTool = jbOn ? toolMode : TOOL_CALL_MODES.OFF;
    const isToolOverride = effManualTool === TOOL_CALL_MODES.TURING || effManualTool === TOOL_CALL_MODES.MEOWSSIAH;
    const thinkWrap = byId('fx-api-think-select-wrap');
    if (thinkWrap) thinkWrap.hidden = isToolOverride;
    const overrideHint = byId('fx-api-think-override-hint');
    if (overrideHint) {
      overrideHint.hidden = !isToolOverride;
      overrideHint.textContent = effManualTool === TOOL_CALL_MODES.MEOWSSIAH
        ? '小猫之神模式内置规划格式，无需单独选择思维链'
        : '图灵模式内置规划格式，无需单独选择思维链';
    }
  };

  const applyBuiltinVisibility = (useBuiltin, { immediate = false } = {}) => {
    const on = Boolean(useBuiltin);
    setConditionalVisible(byId('fx-builtin-preset-options'), on, { immediate });
    setConditionalVisible(byId('fx-builtin-preset-off-hint'), !on, { hidden: true, immediate });
  };

  const persistSubOptions = async (next) => {
    const cfg = getConfig();
    const curApi = cfg.fx_custom_api || {};
    const mode = normalizeSelectableToolMode(next.jb_tool_call_mode);
    const autoAdapt = next.thinking_mode_auto !== false;
    await saveConfig({
      ...cfg,
      auto_adapt_model: autoAdapt,
      jb_enhance: Boolean(next.jb_enhance),
      jb_enhance_options: normalizeJbEnhanceOptions({
        tool_call: mode !== TOOL_CALL_MODES.OFF,
        tool_call_mode: mode === TOOL_CALL_MODES.OFF ? TOOL_CALL_MODES.LANGCHAO : mode,
        random_perturb: Boolean(next.jb_random_perturb),
        keyword_replace: Boolean(next.jb_keyword_replace),
      }),
      fx_custom_api: {
        ...curApi,
        thinking_mode_auto: autoAdapt,
        thinking_mode: VALID_THINK_MODES.has(next.thinking_mode) ? next.thinking_mode : 'gemini',
      },
    });
  };

  const subBinder = createSettingsBinder({
    root: '#fx-builtin-preset-options', doc, disposables: store,
    load: () => readPresetSettingsSnapshot(getConfig()),
    save: persistSubOptions,
    fields: {
      jb_enhance: { type: 'checkbox', selector: '#fx-cfg-jbenhance', defaultValue: true },
      jb_tool_call_mode: { type: 'seg', selector: '#fx-jb-tool-mode-seg', hiddenSelector: '#fx-jb-tool-mode', buttonSelector: 'button[data-val]', defaultValue: 'langchao' },
      jb_random_perturb: { type: 'checkbox', selector: '#fx-cfg-jb-random-perturb', defaultValue: true },
      jb_keyword_replace: { type: 'checkbox', selector: '#fx-cfg-jb-keyword-replace', defaultValue: true },
      thinking_mode_auto: { type: 'checkbox', selector: '#fx-api-think-auto', defaultValue: true },
      thinking_mode: { type: 'select', selector: '#fx-api-think-select', defaultValue: 'gemini' },
    },
    onSync: (snap) => {
      setConditionalVisible(byId('fx-jb-options'), Boolean(snap.jb_enhance), { immediate: true });
      renderWordlistOnce(doc);
      updateThinkUI();
    },
    onChange: (next, changedKey) => {
      if (changedKey === 'jb_enhance') setConditionalVisible(byId('fx-jb-options'), Boolean(next.jb_enhance));
      if (changedKey === 'thinking_mode_auto' || changedKey === 'jb_enhance' || changedKey === 'jb_tool_call_mode') updateThinkUI();
    },
  });

  const builtinEl = byId('fx-use-builtin-preset');
  if (builtinEl) {
    store.listen(builtinEl, 'change', async () => {
      if (!builtinEl.checked) {
        builtinEl.checked = true;
        if (confirmingDisable) return;
        confirmingDisable = true;
        try {
          const ok = await confirm(DISABLE_BUILTIN_PRESET_CONFIRM);
          if (!ok || disposed) return;
          builtinEl.checked = false;
          applyBuiltinVisibility(false);
          await saveConfig({ ...getConfig(), use_builtin_preset: false });
        } finally { confirmingDisable = false; }
        return;
      }
      applyBuiltinVisibility(true);
      updateThinkUI();
      await saveConfig({ ...getConfig(), use_builtin_preset: true });
    });
  }

  return {
    sync(cfgOverride = null) {
      const snap = readPresetSettingsSnapshot(cfgOverride || getConfig());
      if (builtinEl) builtinEl.checked = snap.use_builtin_preset;
      applyBuiltinVisibility(snap.use_builtin_preset, { immediate: true });
      subBinder.sync(snap);
      return snap;
    },
    read: () => ({
      ...subBinder.read(),
      use_builtin_preset: builtinEl ? Boolean(builtinEl.checked) : getConfig()?.use_builtin_preset !== false,
    }),
    updateThinkUI,
  };
}
