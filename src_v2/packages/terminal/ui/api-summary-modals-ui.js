/**
 * @file api-summary-modals-ui.js
 * @description 飞讯独立自定义 API 预设弹窗与记忆归档日志查看/编辑/重置弹窗
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FX_THINK_MODE_NAMES } from '../data/ai-prompts-data.js';
import {
  getJQ,
  notify,
  resolveApiFn,
  apiUpdateVariablesWith,
  apiDeleteVariable,
  hostConfirm,
  hostPrompt,
} from '../core/host-env.js';
import { uiState, uiHooks, withStoreLock } from '../core/state.js';
import {
  fxEncodeKey,
  fxDecodeKey,
  getFxGlobalConfig,
  saveFxGlobalConfig,
  getFeixunLogs,
  saveFeixunLogs,
  getFxSummaries,
  saveFxSummaries,
} from '../core/storage-config.js';
import {
  fxAutoDetectModelSource,
  fxDetectThinkingMode,
} from '../core/ai-generate.js';
import { checkAndEnqueueSummaries } from '../core/summary-engine.js';
import {
  bindNumEdit,
  fxPaintSlider,
  fxPaintSliders,
} from './settings-modals-ui.js';
import { openOverlayView } from './shell-layout.js';
import { openFxModal, closeFxModal } from './drag-tabs-helper.js';

let openApiViewImpl = () => {};

export function openApiSettingsView() {
  openApiViewImpl();
}

export function bindApiAndSummaryModalsEvents(disposables) {
  const p$ = getJQ();
  if (!p$) return;

  const stopThinkPolling = () => {
    if (uiState.thinkPollTimer) {
      clearInterval(uiState.thinkPollTimer);
      uiState.thinkPollTimer = null;
    }
  };
  disposables.add(stopThinkPolling);

  const updateThinkUI = () => {
    const autoOn = p$('#fx-api-think-auto').is(':checked');
    p$('#fx-api-think-manual').toggleClass('is-open', !autoOn);
    p$('#fx-api-think-auto-info').css('display', autoOn ? 'block' : 'none');
    if (autoOn) {
      const src = fxAutoDetectModelSource();
      const m = fxDetectThinkingMode(src.model);
      p$('#fx-api-think-auto-info').text(
        `当前自动模式为：${FX_THINK_MODE_NAMES[m] || m}（${src.via} 模型：${src.model || '未设置'}）`
      );
    }
  };

  const refreshPresetDropdown = (selected) => {
    const presets = getFxGlobalConfig().fx_custom_api_presets || {};
    const $sel = p$('#fx-api-preset').empty().append('<option value="">— 未选预设 —</option>');
    Object.keys(presets).forEach((name) => $sel.append(`<option value="${escHtml(name)}">${escHtml(name)}</option>`));
    if (selected) $sel.val(selected);
  };

  const initApiUI = () => {
    const cfg = getFxGlobalConfig();
    const api = cfg.fx_custom_api || { enabled: false, apiurl: '', key_enc: '', model: '', temperature: 1 };
    p$('#fx-api-enable').prop('checked', Boolean(api.enabled));
    p$('#fx-api-url').val(api.apiurl || '');
    p$('#fx-api-key').val(api.key_enc ? fxDecodeKey(api.key_enc) : '');
    p$('#fx-api-model').val(api.model || '');
    p$('#fx-api-temp-val').val(api.temperature ?? 1);
    p$('#fx-api-temp').val(api.temperature ?? 1);
    p$('#fx-api-fields').toggleClass('is-open', Boolean(api.enabled));
    fxPaintSliders();
    p$('#fx-api-stream').prop('checked', Boolean(api.should_stream));
    p$('#fx-cfg-jbenhance').prop('checked', cfg.jb_enhance !== false);
    p$('#fx-api-think-auto').prop('checked', api.thinking_mode_auto !== false);
    p$('#fx-api-think-select').val(
      ['gemini', 'gflash', 'glm', 'deepseek'].includes(api.thinking_mode) ? api.thinking_mode : 'gemini'
    );
    updateThinkUI();
    refreshPresetDropdown();
    const $sel = p$('#fx-api-modelselect').empty().append('<option value="">点击右侧获取</option>');
    if (Array.isArray(api.model_list)) {
      api.model_list.forEach((m) => $sel.append(`<option value="${escHtml(m)}">${escHtml(m)}</option>`));
      if (api.model) $sel.val(api.model);
    }
  };

  const saveApiSettings = async () => {
    const cfg = getFxGlobalConfig();
    cfg.fx_custom_api = {
      enabled: p$('#fx-api-enable').is(':checked'),
      apiurl: String(p$('#fx-api-url').val() || ''),
      key_enc: fxEncodeKey(String(p$('#fx-api-key').val() || '')),
      model: String(p$('#fx-api-model').val() || p$('#fx-api-modelselect').val() || ''),
      source: 'openai',
      temperature: parseFloat(p$('#fx-api-temp').val()) || 1,
      thinking_mode_auto: p$('#fx-api-think-auto').is(':checked'),
      should_stream: p$('#fx-api-stream').is(':checked'),
      thinking_mode: String(p$('#fx-api-think-select').val() || 'gemini'),
      model_list: (cfg.fx_custom_api || {}).model_list || [],
    };
    await saveFxGlobalConfig(cfg);
  };

  bindNumEdit('fx-api-temp', 'fx-api-temp-val', 0, 2, true);
  p$('#fx-api-temp').on('input change', function () {
    fxPaintSlider(this);
    p$('#fx-api-temp-val').val(parseFloat(p$(this).val()).toFixed(1));
    saveApiSettings();
  });

  openApiViewImpl = () => {
    openOverlayView('api', {
      beforeSync: () => initApiUI(),
      afterSync: () => {
        stopThinkPolling();
        uiState.thinkPollTimer = setInterval(() => { try { updateThinkUI(); } catch { /* ignore */ } }, 2000);
      },
    });
  };

  p$('#fx-api-btn').on('click', () => openApiViewImpl());

  p$('#fx-api-preset').on('change', async function () {
    const name = p$(this).val();
    if (!name) return;
    const cfg = getFxGlobalConfig();
    const preset = (cfg.fx_custom_api_presets || {})[name];
    if (!preset) return;
    cfg.fx_custom_api = { ...preset };
    await saveFxGlobalConfig(cfg);
    initApiUI();
    p$('#fx-api-preset').val(name);
    notify('success', '已切换到预设：' + name);
  });

  p$('#fx-api-preset-saveas').on('click', async () => {
    const name = hostPrompt('输入预设名称：');
    if (!name || !name.trim()) return;
    const trimName = name.trim();
    const cfg = getFxGlobalConfig();
    if (!cfg.fx_custom_api_presets) cfg.fx_custom_api_presets = {};
    const autoThink = p$('#fx-api-think-auto').is(':checked');
    cfg.fx_custom_api_presets[trimName] = {
      enabled: p$('#fx-api-enable').is(':checked'),
      apiurl: String(p$('#fx-api-url').val() || ''),
      key_enc: fxEncodeKey(String(p$('#fx-api-key').val() || '')),
      model: String(p$('#fx-api-model').val() || p$('#fx-api-modelselect').val() || ''),
      source: 'openai',
      temperature: parseFloat(p$('#fx-api-temp').val()) || 1,
      thinking_mode_auto: autoThink,
      should_stream: p$('#fx-api-stream').is(':checked'),
      ...(autoThink ? {} : { thinking_mode: String(p$('#fx-api-think-select').val() || 'gemini') }),
      model_list: (cfg.fx_custom_api || {}).model_list || [],
    };
    await saveFxGlobalConfig(cfg);
    refreshPresetDropdown(trimName);
    notify('success', '已保存预设：' + trimName);
  });

  p$('#fx-api-preset-del').on('click', async () => {
    const name = String(p$('#fx-api-preset').val() || '');
    if (!name) return;
    if (!hostConfirm(`确认删除预设「${name}」？`)) return;
    try {
      const ok = await apiUpdateVariablesWith((v) => {
        if (v.fx_global_config?.fx_custom_api_presets?.[name]) {
          delete v.fx_global_config.fx_custom_api_presets[name];
        }
        return v;
      }, { type: 'global' });
      if (!ok) await apiDeleteVariable(`fx_global_config.fx_custom_api_presets.${name}`, { type: 'global' });
    } catch (err) {
      notify('error', '删除预设失败：' + (err.message || err));
    }
    refreshPresetDropdown();
    notify('success', '已删除预设：' + name);
  });

  p$('#fx-api-enable').on('change', function () {
    p$('#fx-api-fields').toggleClass('is-open', p$(this).is(':checked'));
    saveApiSettings();
  });
  p$('#fx-api-url, #fx-api-key').on('input change', saveApiSettings);
  p$('#fx-api-model').on('input change', () => { saveApiSettings(); updateThinkUI(); });
  p$('#fx-api-think-auto').on('change', () => { updateThinkUI(); saveApiSettings(); });
  p$('#fx-api-stream, #fx-api-think-select').on('change', saveApiSettings);
  p$('#fx-cfg-jbenhance').on('change', async function () {
    const cfg = getFxGlobalConfig();
    cfg.jb_enhance = p$(this).is(':checked');
    await saveFxGlobalConfig(cfg);
  });
  p$('#fx-api-modelselect').on('change', function () {
    const m = p$(this).val();
    if (m) p$('#fx-api-model').val(m);
    saveApiSettings();
    updateThinkUI();
  });
  p$('#fx-api-fetchmodels').on('click', async () => {
    const url = String(p$('#fx-api-url').val() || '').trim();
    const key = String(p$('#fx-api-key').val() || '');
    if (!url) { notify('warning', '请先填写API地址'); return; }
    const getModelListFn = resolveApiFn('getModelList');
    if (!getModelListFn) { notify('error', '当前酒馆助手环境不支持 getModelList'); return; }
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
      notify('success', `获取到 ${(models || []).length} 个模型`);
    } catch (e) {
      notify('error', '获取模型列表失败: ' + (e.message || e));
    } finally {
      p$('#fx-api-fetchmodels').text('获取');
    }
  });

  // ===== 记忆归档日志弹窗 =====
  const renderSummaryList = () => {
    const ck = uiState.currentChatChar;
    if (!ck) return;
    const summaries = getFxSummaries()[ck] || [];
    const $list = p$('#fx-summary-list').empty();
    if (summaries.length === 0) {
      $list.append('<div style="text-align:center; padding:30px 0; color:var(--s-muted); font-size:12.5px;">暂无记忆归档记录<br><span style="font-size:11px; opacity:0.7;">(聊天记录达到阈值后将自动生成)</span></div>');
      return;
    }
    summaries.forEach((sum) => {
      $list.append(`
        <div class="fx-set-card fx-summary-item" data-id="${escHtml(sum.summaryId)}">
          <i class="fa-solid fa-trash-can fx-delete-sum" title="删除此归档，并将原消息退回“未总结”状态"></i>
          <div class="fx-sum-meta">
            <div class="fx-sum-meta-row"><span><i class="fa-solid fa-flag"></i>起：${escHtml(sum.startTime)}</span><span class="fx-sum-id">${escHtml(sum.startMsgId)}</span></div>
            <div class="fx-sum-meta-row"><span><i class="fa-solid fa-flag-checkered"></i>止：${escHtml(sum.endTime)}</span><span class="fx-sum-id">${escHtml(sum.endMsgId)}</span></div>
          </div>
          <div class="fx-sum-content" title="点击修改总结内容">${escHtml(sum.content)}</div>
        </div>
      `);
    });
  };

  p$('#fx-summary-btn').on('click', () => { renderSummaryList(); openFxModal('#fx-summary-modal'); });
  p$('#fx-close-summary').on('click', () => closeFxModal('#fx-summary-modal'));
  p$('#fx-refresh-summary').on('click', () => {
    checkAndEnqueueSummaries();
    notify('success', '已触发重新扫描，若有符合条件的数据，将自动在后台进行记忆归档。');
    closeFxModal('#fx-summary-modal');
  });

  p$('#fx-reset-summaries').on('click', async () => {
    const charKey = uiState.currentChatChar;
    if (!charKey) return;
    const sums = getFxSummaries()[charKey] || [];
    if (sums.length === 0) { notify('info', '当前聊天暂无归档记录，无需重置。'); return; }
    if (!hostConfirm(`确定要重置当前聊天的全部记忆归档吗？\n\n将删除全部 ${sums.length} 条归档，把所有相关消息回退为「未总结」状态，并立即自动重新扫描与归档。`)) return;
    try {
      await withStoreLock(async () => {
        const allSummaries = getFxSummaries();
        allSummaries[charKey] = [];
        await saveFxSummaries(allSummaries);
        const allLogs = getFeixunLogs();
        if (allLogs[charKey]) {
          allLogs[charKey].forEach((m) => { m.isSummarized = false; });
          await saveFeixunLogs(allLogs);
        }
      });
      renderSummaryList();
      notify('success', `已删除 ${sums.length} 条归档，全部消息回退为未总结，开始自动重新归档。`);
      checkAndEnqueueSummaries();
    } catch (e) {
      notify('error', '归档重置失败：' + (e.message || e));
    }
  });

  p$('#fx-summary-list').on('click', '.fx-delete-sum', async function (e) {
    e.stopPropagation();
    if (!hostConfirm('确定要删除这条记忆归档吗？\n\n删除后，其所包含的原始聊天记录将被退回“未总结”状态。系统将在下一次刷新时将其重新打包归档。')) return;
    const summaryId = p$(this).closest('.fx-summary-item').attr('data-id');
    const charKey = uiState.currentChatChar;
    if (!charKey || !summaryId) return;
    const target = (getFxSummaries()[charKey] || []).find((s) => s.summaryId === summaryId);
    if (!target) return;
    const coveredIds = target.coveredMsgIds || [];
    await withStoreLock(async () => {
      const freshSummaries = getFxSummaries();
      const freshList = freshSummaries[charKey] || [];
      const idx = freshList.findIndex((s) => s.summaryId === summaryId);
      if (idx !== -1) freshList.splice(idx, 1);
      await saveFxSummaries(freshSummaries);
      const allLogs = getFeixunLogs();
      if (allLogs[charKey]) {
        allLogs[charKey].forEach((msg) => {
          if (coveredIds.includes(msg.globalMsgId)) msg.isSummarized = false;
        });
        await saveFeixunLogs(allLogs);
      }
    });
    notify('info', '已删除记忆归档，并成功释放相关的源聊天记录。');
    renderSummaryList();
  });

  p$('#fx-summary-list').on('click', '.fx-sum-content', function () {
    const $item = p$(this).closest('.fx-summary-item');
    if ($item.find('.fx-sum-edit-area').length) return;
    const summaryId = $item.attr('data-id');
    const charKey = uiState.currentChatChar;
    const target = (getFxSummaries()[charKey] || []).find((s) => s.summaryId === summaryId);
    if (!target) return;
    const original = target.content;
    $item.find('.fx-sum-content').replaceWith(`
      <div class="fx-sum-edit-wrap">
        <textarea class="fx-set-input fx-sum-edit-area">${escHtml(original)}</textarea>
        <div class="fx-sum-edit-ops">
          <button type="button" class="fx-set-btn" data-op="cancel">取消</button>
          <button type="button" class="fx-set-btn acc" data-op="save">保存</button>
        </div>
      </div>
    `);
    const $area = $item.find('.fx-sum-edit-area').trigger('focus');
    $item.find('.fx-sum-edit-ops button').on('click', async function () {
      if (p$(this).attr('data-op') === 'cancel') { renderSummaryList(); return; }
      const newText = String($area.val() || '').trim();
      if (!newText) { notify('warning', '总结内容不能为空。'); return; }
      if (newText === original) { renderSummaryList(); return; }
      let edited = false;
      await withStoreLock(async () => {
        const freshSummaries = getFxSummaries();
        const editTarget = (freshSummaries[charKey] || []).find((s) => s.summaryId === summaryId);
        if (editTarget) {
          editTarget.content = newText;
          await saveFxSummaries(freshSummaries);
          edited = true;
        }
      });
      if (edited) notify('success', '总结已手动修改，下次注入上下文时生效。');
      renderSummaryList();
    });
  });
}
