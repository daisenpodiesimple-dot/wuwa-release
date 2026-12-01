/**
 * @file settings-modals-ui.js
 * @description 终端全局设置弹窗（外观、记忆阈值、记录注入三模式、缓存清理与重置）
 */

import { getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  createDefaultGlobalConfig,
  getFxGlobalConfig,
  saveFxGlobalConfig,
} from '../core/storage-config.js';
import { fxClearImageCache, fxPreloadImages } from '../core/image-cache.js';
import {
  syncAllPendingFeixunRecords,
  toggleHideInjectedText,
} from '../core/physical-sync.js';
import {
  removeFeixunWorldbook,
  syncFeixunToWorldbook,
} from '../core/worldbook-sync.js';
import {
  getProactiveConfig,
  saveProactiveConfig,
} from '../core/proactive-engine.js';
import { fxApplyAppearanceConfig, fxResetPanelPosition } from './shell-layout.js';
import { buildContactList } from './contact-list-ui.js';
import {
  fillProactiveSettingsUI,
  bindProactiveModalsEvents,
} from './proactive-modals-ui.js';

export function fxSyncSeg(segId, val) {
  const p$ = getJQ();
  if (!p$) return;
  p$('#' + segId + ' button').removeClass('on').filter(`[data-val="${val}"]`).addClass('on');
}

export function fxPaintSlider(el) {
  if (!el) return;
  const mn = parseFloat(el.min) || 0;
  const mx = parseFloat(el.max);
  const range = (Number.isNaN(mx) ? 100 : mx) - mn;
  const pct = range > 0 ? ((parseFloat(el.value) - mn) / range) * 100 : 0;
  el.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

export function fxPaintSliders() {
  const p$ = getJQ();
  if (!p$) return;
  p$('.fx-set-scope input[type="range"]').each(function () { fxPaintSlider(this); });
}

export function bindNumEdit(sliderId, numId, min, max, isFloat) {
  const p$ = getJQ();
  if (!p$) return;
  const $s = p$('#' + sliderId);
  const $n = p$('#' + numId);
  const clamp = (v) => {
    let n = parseFloat(v);
    if (Number.isNaN(n)) n = parseFloat($s.val());
    n = Math.min(max, Math.max(min, n));
    return isFloat ? Math.round(n * 10) / 10 : Math.round(n);
  };
  $s.on('input change', function () { $n.val($s.val()); });
  $n.on('change', function () {
    const v = clamp(p$(this).val());
    p$(this).val(v);
    $s.val(v).trigger('change');
  });
}

export function bindSettingsModalsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  const initSettingsUI = () => {
    const cfg = getFxGlobalConfig();
    p$('#fx-cfg-opacity').val(cfg.panel_opacity); p$('#val-opacity').val(cfg.panel_opacity);
    p$('#fx-cfg-fontsize').val(cfg.ui_font_size); p$('#val-fontsize').val(cfg.ui_font_size);
    fxApplyAppearanceConfig(cfg);
    p$('#fx-cfg-retain').val(cfg.retain_raw_count); p$('#val-retain').val(cfg.retain_raw_count);
    p$('#fx-cfg-exclude').val(cfg.exclude_summary_count); p$('#val-exclude').val(cfg.exclude_summary_count);
    p$('#fx-cfg-chunk').val(cfg.summary_chunk_size); p$('#val-chunk').val(cfg.summary_chunk_size);
    p$('#fx-cfg-msgmax').val(cfg.private_msg_count_max); p$('#val-msgmax').val(cfg.private_msg_count_max);
    p$('#fx-cfg-msgmin').val(cfg.msg_count_min); p$('#val-msgmin').val(cfg.msg_count_min);
    p$('#fx-cfg-grpresp').val(cfg.group_responder_max); p$('#val-grpresp').val(cfg.group_responder_max);
    p$('#fx-cfg-antimech').prop('checked', cfg.anti_mechanical);
    p$('#fx-cfg-thinkenhance').prop('checked', cfg.think_enhance !== false);
    p$('#fx-cfg-hideinject').prop('checked', Boolean(cfg.hide_injected_text));
    p$('#fx-cfg-autofixtime').prop('checked', Boolean(cfg.auto_fix_time));

    const injectMode = cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both' ? cfg.inject_mode : 'chat';
    p$('#fx-cfg-injectmode').val(injectMode);
    fxSyncSeg('fx-seg-inject', injectMode === 'worldbook' ? 'wb' : injectMode);
    p$('#fx-cfg-injectdepth').val(cfg.inject_depth ?? 4);
    p$('#fx-injectdepth-row').css('display', injectMode === 'worldbook' || injectMode === 'both' ? 'flex' : 'none');

    fillProactiveSettingsUI(fxSyncSeg);
    fxPaintSliders();
  };

  const saveSettings = async () => {
    const cur = getFxGlobalConfig();
    const m = p$('#fx-cfg-injectmode').val();
    const newCfg = {
      ...cur,
      panel_opacity: Math.max(50, Math.min(100, parseInt(p$('#fx-cfg-opacity').val(), 10) || 100)),
      ui_font_size: Math.max(11, Math.min(20, parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13)),
      retain_raw_count: parseInt(p$('#fx-cfg-retain').val(), 10),
      exclude_summary_count: parseInt(p$('#fx-cfg-exclude').val(), 10),
      summary_chunk_size: parseInt(p$('#fx-cfg-chunk').val(), 10),
      private_msg_count_max: parseInt(p$('#fx-cfg-msgmax').val(), 10),
      group_msg_count_max: parseInt(p$('#fx-cfg-msgmax').val(), 10),
      msg_count_min: parseInt(p$('#fx-cfg-msgmin').val(), 10),
      group_responder_max: parseInt(p$('#fx-cfg-grpresp').val(), 10),
      anti_mechanical: p$('#fx-cfg-antimech').is(':checked'),
      think_enhance: p$('#fx-cfg-thinkenhance').is(':checked'),
      hide_injected_text: p$('#fx-cfg-hideinject').is(':checked'),
      auto_fix_time: p$('#fx-cfg-autofixtime').is(':checked'),
      inject_mode: m === 'worldbook' || m === 'both' ? m : 'chat',
      fx_custom_api: cur.fx_custom_api || createDefaultGlobalConfig().fx_custom_api,
    };
    await saveFxGlobalConfig(newCfg);
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false, 1, false);
  };

  p$('#fx-settings-btn').on('click', () => { initSettingsUI(); p$('#fx-settings-modal').css('display', 'flex'); });
  p$('#fx-close-settings').on('click', () => p$('#fx-settings-modal').hide());

  bindNumEdit('fx-cfg-opacity', 'val-opacity', 50, 100, false);
  bindNumEdit('fx-cfg-fontsize', 'val-fontsize', 11, 20, false);
  bindNumEdit('fx-cfg-retain', 'val-retain', 5, 20, false);
  bindNumEdit('fx-cfg-exclude', 'val-exclude', 0, 20, false);
  bindNumEdit('fx-cfg-chunk', 'val-chunk', 5, 20, false);
  bindNumEdit('fx-cfg-msgmax', 'val-msgmax', 1, 5, false);
  bindNumEdit('fx-cfg-msgmin', 'val-msgmin', 1, 5, false);
  bindNumEdit('fx-cfg-grpresp', 'val-grpresp', 1, 4, false);
  bindNumEdit('fx-cfg-profloor', 'val-profloor', 2, 20, false);
  bindNumEdit('fx-cfg-proprob', 'val-proprob', 5, 100, false);

  p$('#fx-cfg-opacity, #fx-cfg-fontsize').on('input', function () {
    fxPaintSlider(this);
    fxApplyAppearanceConfig({
      panel_opacity: parseInt(p$('#fx-cfg-opacity').val(), 10) || 100,
      ui_font_size: parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13,
    });
  });

  p$('#fx-settings-modal input[type="range"]').on('input change', function (ev) {
    const minVal = parseInt(this.min, 10) || 0;
    const maxVal = parseInt(this.max, 10) || 20;
    const val = Math.max(minVal, Math.min(maxVal, parseInt(p$(this).val(), 10)));
    p$(this).val(val);
    fxPaintSlider(this);
    if (this.id === 'fx-cfg-msgmax') {
      const $min = p$('#fx-cfg-msgmin');
      if (parseInt($min.val(), 10) > val) { $min.val(val); p$('#val-msgmin').val(val); fxPaintSlider($min[0]); }
    } else if (this.id === 'fx-cfg-msgmin') {
      const $max = p$('#fx-cfg-msgmax');
      if (parseInt($max.val(), 10) < val) { $max.val(val); p$('#val-msgmax').val(val); fxPaintSlider($max[0]); }
    }
    if (ev.type === 'change' && this.id !== 'fx-cfg-profloor' && this.id !== 'fx-cfg-proprob') saveSettings();
  });

  p$('.fx-num-up, .fx-num-dn').on('click', function () {
    const id = p$(this).attr('data-for');
    const $n = p$('#' + id);
    if (!$n.length) return;
    const step = parseFloat($n.attr('step')) || 1;
    let v = parseFloat($n.val());
    if (Number.isNaN(v)) v = 0;
    v += p$(this).hasClass('fx-num-up') ? step : -step;
    $n.val(v).trigger('change');
  });

  p$('#fx-cfg-antimech, #fx-cfg-thinkenhance, #fx-cfg-autofixtime').on('change', saveSettings);
  p$('#fx-cfg-hideinject').on('change', function () {
    const isHide = p$(this).is(':checked');
    setTimeout(async () => {
      const cur = getFxGlobalConfig();
      cur.hide_injected_text = isHide;
      await saveFxGlobalConfig(cur);
      await toggleHideInjectedText(isHide);
    }, 0);
  });

  p$('#fx-seg-inject button').on('click', function () {
    const rawVal = p$(this).attr('data-val');
    const targetMode = rawVal === 'wb' ? 'worldbook' : rawVal === 'both' ? 'both' : 'chat';
    const $modeInput = p$('#fx-cfg-injectmode');
    const prevMode = $modeInput.val() || 'chat';
    if (prevMode === targetMode) return;
    $modeInput.data('prevMode', prevMode).val(targetMode).trigger('change');
  });

  p$('#fx-cfg-injectmode').on('change', async function () {
    const $input = p$(this);
    const newMode = $input.val() || 'chat';
    const prevMode = $input.data('prevMode') || getFxGlobalConfig().inject_mode || 'chat';
    const revert = () => { $input.val(prevMode); fxSyncSeg('fx-seg-inject', prevMode === 'worldbook' ? 'wb' : prevMode); };

    if (newMode === 'worldbook') {
      if (!hostConfirm('⚠️ 确定要切换为【世界书注入模式】吗？\n\n切换后：\n1. 新的通讯记录将静默写入角色绑定的世界书，条目以系统消息的形式注入在对话的指定深度处，正文保持干净。\n2. 代价：AI对飞讯内容的注意力会下降（深度数字越小注意力越强，可在下方注入深度中调整）。\n3. 之前已注入正文的消息保持不变，系统将自动为您开启【隐藏正文注入】开关。')) { revert(); return; }
      fxSyncSeg('fx-seg-inject', 'wb');
      p$('#fx-injectdepth-row').css('display', 'flex');
      p$('#fx-cfg-hideinject').prop('checked', true);
      await saveSettings();
      await toggleHideInjectedText(true);
      await syncFeixunToWorldbook();
      notify('success', '已切换至世界书模式并自动隐藏原正文气泡。');
    } else if (newMode === 'both') {
      if (!hostConfirm('⚠️ 确定要切换为【共存注入模式】吗？\n\n这是世界书和正文共存飞讯记录的模式：\n1. 通讯记录将同时注入正文楼层与角色绑定的世界书（可在下方调节世界书注入深度）。\n2. 此模式消耗 Token 最多，但能最大程度保留飞讯记忆。\n3. 切换后将自动为您关闭【隐藏正文注入】，并同步补齐世界书条目与正文未注入记录。\n\n您确定要继续吗？')) { revert(); return; }
      fxSyncSeg('fx-seg-inject', 'both');
      p$('#fx-injectdepth-row').css('display', 'flex');
      p$('#fx-cfg-hideinject').prop('checked', false);
      await saveSettings();
      await toggleHideInjectedText(false);
      await syncFeixunToWorldbook();
      await syncAllPendingFeixunRecords();
      notify('success', '已切换至正文与世界书共存模式！');
    } else {
      if (!hostConfirm('⚠️ 确定要切回【正文注入模式】吗？\n\n【高危提醒】：\n如果您在世界书模式下累积了大量新的通讯记录，切回该模式后，这些未被注入的记录将会【立刻】被【一次性全部物理追加】到当前最新楼层中！\n系统将自动为您关闭【隐藏正文注入】。\n\n您确定要继续吗？')) { revert(); return; }
      fxSyncSeg('fx-seg-inject', 'chat');
      p$('#fx-injectdepth-row').css('display', 'none');
      p$('#fx-cfg-hideinject').prop('checked', false);
      await saveSettings();
      await toggleHideInjectedText(false);
      await removeFeixunWorldbook();
      await syncAllPendingFeixunRecords();
      notify('success', '已切回正文注入模式，世界书已卸载，未同步记录已注入正文！');
    }
  });

  p$('#fx-cfg-injectdepth').on('change', async function () {
    let v = parseInt(p$(this).val(), 10);
    if (Number.isNaN(v)) v = 4;
    v = Math.max(0, Math.min(20, v));
    p$(this).val(v);
    const g = getFxGlobalConfig();
    g.inject_depth = v;
    await saveFxGlobalConfig(g);
    if (g.inject_mode === 'worldbook' || g.inject_mode === 'both') syncFeixunToWorldbook();
  });

  bindProactiveModalsEvents(fxSyncSeg);

  p$('#fx-reset-panel-pos').on('click', (e) => { e.stopPropagation(); fxResetPanelPosition(true); p$('#fx-settings-modal').hide(); });
  p$('#fx-reset-default-settings').on('click', async (e) => {
    e.stopPropagation();
    if (!hostConfirm('⚠️ 确定要将终端全局设置全部恢复为默认值吗？\n\n将会重置：基础外观（透明度/字号）、记忆与上下文、回复行为、记录注入（切回正文模式并显示正文注入）、主动消息（含黑白名单）等所有设置项。\n（不会清除独立配置中的自定义 API 密钥与预设）')) return;
    const cur = getFxGlobalConfig();
    const wasUsingWb = cur.inject_mode === 'worldbook' || cur.inject_mode === 'both';
    const wasHidingInject = Boolean(cur.hide_injected_text);
    const def = createDefaultGlobalConfig();
    def.fx_custom_api = cur.fx_custom_api || def.fx_custom_api;
    def.fx_custom_api_presets = cur.fx_custom_api_presets || {};
    def.proactive = { enabled: true, mode: 'default', whitelist: [], blacklist: [], affinity_threshold: 50, floor_gap: 6, probability: 30, affinity_weight: true, suppress_streak: true };
    await saveFxGlobalConfig(def);
    await saveProactiveConfig({ ...getProactiveConfig(), ...def.proactive });
    if (wasHidingInject) await toggleHideInjectedText(false);
    if (wasUsingWb) { await removeFeixunWorldbook(); await syncAllPendingFeixunRecords(); }
    initSettingsUI();
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false, 1, false);
    notify('success', '所有终端全局设置已恢复为默认设置！');
  });
  p$('#fx-clear-img-cache').on('click', async () => {
    p$('#fx-settings-modal').hide();
    await fxClearImageCache();
    if (!uiState.currentChatChar) buildContactList();
    notify('info', '已清除图片缓存，正在重新加载...');
    await fxPreloadImages(true);
  });
}
