/**
 * @file api-summary-modals-ui.js
 * @description 飞讯独立自定义 API 设置视图与预设管理（记忆归档弹窗已拆至 summary-modal-ui.js 并在此兼容重导出）
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { FX_THINK_MODE_NAMES } from '../data/ai-prompts-data.js';
import { WAVE_SPLIT_RULES, ZHUYIN_MAP, SENSITIVE_WORDS_EN, SENSITIVE_WORDS_ZH } from '../data/prompt-shield-dict.js';
import { normalizeJbEnhanceOptions } from '../core/prompt-shield-config.js';
import {
  getHostDoc,
  getJQ,
  resolveApiFn,
  apiUpdateVariablesWith,
  apiDeleteVariable,
} from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  fxEncodeKey,
  fxDecodeKey,
  getFxGlobalConfig,
  saveFxGlobalConfig,
} from '../core/storage-config.js';
import {
  fxAutoDetectModelSource,
  fxDetectThinkingMode,
} from '../core/ai-generate.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { createSettingsBinder } from './kit/settings-form.js';
import { confirmDialog, promptDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { openOverlayView } from './shell-layout.js';
import { clearThinkPolling } from './shell/shell-router.js';
import {
  renderSummaryList,
  openSummaryModal,
  bindSummaryModalEvents,
} from './summary-modal-ui.js';

export { clearThinkPolling, renderSummaryList, openSummaryModal, bindSummaryModalEvents };

const VALID_THINK_MODES = new Set(['gemini', 'gflash', 'glm', 'deepseek']);
let openApiViewImpl = () => {};
let activeApiStore = null;

/** 打开独立自定义 API 设置视图 */
export function openApiSettingsView() {
  uiHooks.ensureRouteMounted?.('overlay:api');
  openApiViewImpl();
}

function readFlatApiModel() {
  const cfg = getFxGlobalConfig();
  const api = cfg.fx_custom_api || {};
  const jbOpts = normalizeJbEnhanceOptions(cfg.jb_enhance_options);
  return {
    enabled: Boolean(api.enabled),
    apiurl: api.apiurl || '',
    key_raw: api.key_enc ? fxDecodeKey(api.key_enc) : '',
    model: api.model || '',
    temperature: api.temperature ?? 1,
    should_stream: Boolean(api.should_stream),
    jb_enhance: cfg.jb_enhance !== false,
    jb_tool_call: jbOpts.tool_call,
    jb_random_perturb: jbOpts.random_perturb,
    jb_keyword_replace: jbOpts.keyword_replace,
    thinking_mode_auto: api.thinking_mode_auto !== false,
    thinking_mode: VALID_THINK_MODES.has(api.thinking_mode) ? api.thinking_mode : 'gemini',
  };
}

/** 绑定独立 API 设置与记忆归档弹窗事件 */
export function bindApiAndSummaryModalsEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  activeApiStore?.dispose();
  const store = new DisposableStore();
  activeApiStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:api-settings', () => { activeApiStore?.dispose(); activeApiStore = null; }, { scope: 'teardown' });
  store.add(() => {
    clearThinkPolling();
    if (activeApiStore === store) activeApiStore = null;
  });

  const updateThinkUI = () => {
    const autoOn = p$('#fx-api-think-auto').is(':checked');
    const toolCallOn = p$('#fx-cfg-jbenhance').is(':checked') && p$('#fx-cfg-jb-tool-call').is(':checked');
    p$('#fx-api-think-manual').toggleClass('is-open', !autoOn);
    p$('#fx-api-think-auto-info').css('display', autoOn || toolCallOn ? 'block' : 'none');
    if (autoOn) {
      const src = fxAutoDetectModelSource();
      const m = fxDetectThinkingMode(src.model);
      const base = `当前自动模式为：${FX_THINK_MODE_NAMES[m] || m}（${src.via} 模型：${src.model || '未设置'}）`;
      p$('#fx-api-think-auto-info').text(toolCallOn ? `${base}；已启用工具调用分离思考与正文` : base);
    } else if (toolCallOn) {
      p$('#fx-api-think-auto-info').text('已启用工具调用分离思考与正文');
    }
  };

  const refreshPresetDropdown = (selected) => {
    const presets = getFxGlobalConfig().fx_custom_api_presets || {};
    const $sel = p$('#fx-api-preset').empty().append('<option value="">— 未选预设 —</option>');
    Object.keys(presets).forEach((name) => $sel.append(`<option value="${escHtml(name)}">${escHtml(name)}</option>`));
    if (selected) $sel.val(selected);
  };

  const syncModelSelectOptions = () => {
    const api = getFxGlobalConfig().fx_custom_api || {};
    const $sel = p$('#fx-api-modelselect').empty().append('<option value="">点击右侧获取</option>');
    if (Array.isArray(api.model_list)) {
      api.model_list.forEach((m) => $sel.append(`<option value="${escHtml(m)}">${escHtml(m)}</option>`));
      if (api.model) $sel.val(api.model);
    }
  };

  const persistFlatApiModel = async (next) => {
    const cfg = getFxGlobalConfig();
    const curApi = cfg.fx_custom_api || {};
    const selectedModel = String(next.model || p$('#fx-api-modelselect').val() || '');
    cfg.jb_enhance = Boolean(next.jb_enhance);
    cfg.jb_enhance_options = normalizeJbEnhanceOptions({
      tool_call: next.jb_tool_call,
      random_perturb: next.jb_random_perturb,
      keyword_replace: next.jb_keyword_replace,
    });
    cfg.fx_custom_api = {
      enabled: Boolean(next.enabled),
      apiurl: String(next.apiurl || ''),
      key_enc: fxEncodeKey(String(next.key_raw || '')),
      model: selectedModel,
      source: 'openai',
      temperature: Number.isFinite(Number(next.temperature)) ? Number(next.temperature) : 1,
      thinking_mode_auto: next.thinking_mode_auto !== false,
      should_stream: Boolean(next.should_stream),
      thinking_mode: VALID_THINK_MODES.has(next.thinking_mode) ? next.thinking_mode : 'gemini',
      model_list: curApi.model_list || [],
    };
    await saveFxGlobalConfig(cfg);
  };

  const apiBinder = createSettingsBinder({
    root: '#fx-view-api',
    doc,
    disposables: store,
    load: readFlatApiModel,
    save: persistFlatApiModel,
    fields: {
      enabled: { type: 'checkbox', selector: '#fx-api-enable', defaultValue: false },
      apiurl: { type: 'text', selector: '#fx-api-url', defaultValue: '', saveOnInput: true },
      key_raw: { type: 'text', selector: '#fx-api-key', defaultValue: '', saveOnInput: true },
      model: { type: 'text', selector: '#fx-api-model', defaultValue: '', saveOnInput: true },
      temperature: { type: 'range', selector: '#fx-api-temp', numberSelector: '#fx-api-temp-val', min: 0, max: 2, step: 0.1, precision: 1, defaultValue: 1 },
      should_stream: { type: 'checkbox', selector: '#fx-api-stream', defaultValue: false },
      jb_enhance: { type: 'checkbox', selector: '#fx-cfg-jbenhance', defaultValue: true },
      jb_tool_call: { type: 'checkbox', selector: '#fx-cfg-jb-tool-call', defaultValue: false },
      jb_random_perturb: { type: 'checkbox', selector: '#fx-cfg-jb-random-perturb', defaultValue: true },
      jb_keyword_replace: { type: 'checkbox', selector: '#fx-cfg-jb-keyword-replace', defaultValue: true },
      thinking_mode_auto: { type: 'checkbox', selector: '#fx-api-think-auto', defaultValue: true },
      thinking_mode: { type: 'select', selector: '#fx-api-think-select', defaultValue: 'gemini' },
    },
    onSync: (snap) => {
      p$('#fx-api-fields').toggleClass('is-open', Boolean(snap.enabled));
      p$('#fx-jb-options').toggleClass('is-open', Boolean(snap.jb_enhance));
      const wlEl = doc.getElementById('fx-jb-wordlist');
      if (wlEl && !wlEl.innerHTML) {
        const splitWords = WAVE_SPLIT_RULES.map((r) => r.target);
        const zyKeys = Object.keys(ZHUYIN_MAP);
        wlEl.innerHTML = [
          `<summary>查看词表</summary>`,
          '<div class="fx-jb-wordlist-body">',
          `<div><b>关键词拆分（${splitWords.length}）：</b>${escHtml(splitWords.join('、'))}</div>`,
          `<div><b>注音转换（${zyKeys.length}）：</b>${escHtml(zyKeys.join('、'))}</div>`,
          `<div><b>中文零宽（${SENSITIVE_WORDS_ZH.length}）：</b>${escHtml(SENSITIVE_WORDS_ZH.join('、'))}</div>`,
          `<div><b>英文零宽（${SENSITIVE_WORDS_EN.length}）：</b>${escHtml(SENSITIVE_WORDS_EN.join(', '))}</div>`,
          '</div>',
        ].join('');
      }
      updateThinkUI();
      refreshPresetDropdown();
      syncModelSelectOptions();
    },
    onChange: (next, changedKey) => {
      if (changedKey === 'enabled') p$('#fx-api-fields').toggleClass('is-open', Boolean(next.enabled));
      if (changedKey === 'jb_enhance') p$('#fx-jb-options').toggleClass('is-open', Boolean(next.jb_enhance));
      if (changedKey === 'model' || changedKey === 'thinking_mode_auto' || changedKey === 'jb_enhance' || changedKey === 'jb_tool_call' || changedKey === 'enabled') updateThinkUI();
    },
  });

  const initApiUI = () => apiBinder.sync();

  openApiViewImpl = () => {
    openOverlayView('api', {
      beforeSync: initApiUI,
      afterSync: () => {
        clearThinkPolling();
        uiState.thinkPollTimer = setInterval(() => {
          if (uiState.disposed || uiState.activeOverlayView !== 'api') {
            clearThinkPolling();
            return;
          }
          try { updateThinkUI(); } catch { /* ignore */ }
        }, 2000);
      },
    });
  };

  const listenById = (id, ev, fn) => {
    const el = doc.getElementById(id);
    if (el) store.listen(el, ev, fn);
  };

  listenById('fx-api-btn', 'click', () => openApiViewImpl());

  listenById('fx-api-preset', 'change', async (e) => {
    const name = String(e.target?.value || '');
    if (!name) return;
    const cfg = getFxGlobalConfig();
    const preset = (cfg.fx_custom_api_presets || {})[name];
    if (!preset) return;
    cfg.fx_custom_api = { ...preset };
    await saveFxGlobalConfig(cfg);
    initApiUI();
    p$('#fx-api-preset').val(name);
    showToast(`已切换到预设：${name}`, { type: 'success' });
  });

  listenById('fx-api-preset-saveas', 'click', async () => {
    const name = await promptDialog({
      title: '另存为预设',
      message: '请输入预设名称：',
      placeholder: '输入预设名称',
      trim: true,
      validate: (v) => (v ? true : '预设名称不能为空'),
    });
    if (!name) return;
    const snap = apiBinder.read();
    const cfg = getFxGlobalConfig();
    if (!cfg.fx_custom_api_presets) cfg.fx_custom_api_presets = {};
    const autoThink = Boolean(snap.thinking_mode_auto);
    cfg.fx_custom_api_presets[name] = {
      enabled: Boolean(snap.enabled),
      apiurl: String(snap.apiurl || ''),
      key_enc: fxEncodeKey(String(snap.key_raw || '')),
      model: String(snap.model || p$('#fx-api-modelselect').val() || ''),
      source: 'openai',
      temperature: Number.isFinite(Number(snap.temperature)) ? Number(snap.temperature) : 1,
      thinking_mode_auto: autoThink,
      should_stream: Boolean(snap.should_stream),
      ...(autoThink ? {} : { thinking_mode: VALID_THINK_MODES.has(snap.thinking_mode) ? snap.thinking_mode : 'gemini' }),
      model_list: cfg.fx_custom_api?.model_list || [],
    };
    await saveFxGlobalConfig(cfg);
    refreshPresetDropdown(name);
    showToast(`已保存预设：${name}`, { type: 'success' });
  });

  listenById('fx-api-preset-del', 'click', async () => {
    const name = String(p$('#fx-api-preset').val() || '');
    if (!name) return;
    const ok = await confirmDialog({
      title: '删除预设',
      message: `确认删除预设「${name}」？`,
      danger: true,
    });
    if (!ok) return;
    try {
      const done = await apiUpdateVariablesWith((v) => {
        if (v.fx_global_config?.fx_custom_api_presets?.[name]) {
          delete v.fx_global_config.fx_custom_api_presets[name];
        }
        return v;
      }, { type: 'global' });
      if (!done) await apiDeleteVariable(`fx_global_config.fx_custom_api_presets.${name}`, { type: 'global' });
      refreshPresetDropdown();
      showToast(`已删除预设：${name}`, { type: 'success' });
    } catch (err) {
      showToast(`删除预设失败：${err.message || err}`, { type: 'error' });
    }
  });

  listenById('fx-api-modelselect', 'change', async (e) => {
    const m = String(e.target?.value || '');
    if (m) p$('#fx-api-model').val(m);
    await apiBinder.save(m ? { model: m } : null);
    updateThinkUI();
  });

  listenById('fx-api-fetchmodels', 'click', async () => {
    const url = String(p$('#fx-api-url').val() || '').trim();
    const key = String(p$('#fx-api-key').val() || '');
    if (!url) { showToast('请先填写 API 地址', { type: 'warning' }); return; }
    const getModelListFn = resolveApiFn('getModelList');
    if (!getModelListFn) { showToast('当前环境不支持获取模型列表', { type: 'error' }); return; }
    p$('#fx-api-fetchmodels').text('...');
    try {
      const models = await getModelListFn({ apiurl: url, key: key || undefined });
      const $sel = p$('#fx-api-modelselect').empty().append('<option value="">选择模型</option>');
      (models || []).forEach((m) => $sel.append(`<option value="${escHtml(m)}">${escHtml(m)}</option>`));
      const cfg = getFxGlobalConfig();
      if (cfg.fx_custom_api) {
        cfg.fx_custom_api.model_list = models || [];
        await saveFxGlobalConfig(cfg);
      }
      showToast(`获取到 ${(models || []).length} 个模型`, { type: 'success' });
    } catch (e) {
      showToast(`获取模型列表失败：${e.message || e}`, { type: 'error' });
    } finally {
      p$('#fx-api-fetchmodels').text('获取');
    }
  });

  bindSummaryModalEvents(store);
}
