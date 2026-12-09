/**
 * @file jump-picker-dialog.js
 * @description 全版本章节快速跳转选择器弹窗（支持任意版本/小节/后日谈直达 + 指定场景 + 跳过梗概预检）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { computeJumpContextPlan } from '../core/jump-handoff.js';
import { createWbSyncBox, mountConfirmDialog } from './confirm-dialog.js';
import { btn, el, stripSceneColon } from './dom-kit.js';
import { appendChoiceHints } from './folio-ledger.js';
import { applyDialogSwipeShield } from './interaction-utils.js';

/**
 * 打开全版本章节快速跳转弹窗
 */
export function openJumpModalDialog(shadowRoot, { storyMap, currentVerIdx, currentPartIdx, currentIsPS, currentVersion = '', getScenesForChapter, onConfirmJump }) {
  const doc = shadowRoot?.ownerDocument;
  if (!doc || !Array.isArray(storyMap) || storyMap.length === 0) return;

  const dialog = el(doc, 'dialog', 'advance-confirm');
  dialog.setAttribute('aria-label', '选择目标章节跳转');
  const store = new DisposableStore();
  applyDialogSwipeShield(dialog, store);

  let selectedV = Number.isInteger(currentVerIdx) && storyMap[currentVerIdx] ? currentVerIdx : 0;
  let selectedP = Number.isInteger(currentPartIdx) ? Math.max(0, Math.min(currentPartIdx, storyMap[selectedV].parts.length - 1)) : 0;

  const header = el(doc, 'header');
  const closeBtn = btn(doc, '×', 'icon-btn');
  closeBtn.setAttribute('aria-label', '关闭');
  header.append(el(doc, 'h2', '', '选择目标章节跳转'), closeBtn);
  dialog.append(header);

  appendChoiceHints(doc, dialog);

  const listBox = el(doc, 'div', 'jump-list-scroll');
  const sceneSelect = el(doc, 'select');
  sceneSelect.setAttribute('aria-label', '选择跳转场景');

  let currentScenes = [];
  const refreshScenes = () => {
    const verObj = storyMap[selectedV];
    currentScenes = verObj ? (getScenesForChapter?.(verObj.version, selectedP + 1) || []).map(stripSceneColon).filter(Boolean) : [];
    sceneSelect.replaceChildren();
    sceneSelect.add(new Option('从篇首或已保存进度开始', ''));
    for (const sc of currentScenes) sceneSelect.add(new Option(sc, sc));
  };

  storyMap.forEach((ver, vIdx) => {
    const grp = el(doc, 'div');
    grp.append(el(doc, 'div', 'jump-ver-title', `v${ver.version}`));
    ver.parts.forEach((title, pIdx) => {
      const isCur = vIdx === currentVerIdx && pIdx === currentPartIdx;
      const isSel = vIdx === selectedV && pIdx === selectedP;
      const itemBtn = el(doc, 'button', `jump-part-btn${isSel ? ' is-selected' : ''}`);
      itemBtn.type = 'button';
      itemBtn.dataset.v = String(vIdx);
      itemBtn.dataset.p = String(pIdx);
      itemBtn.append(el(doc, 'span', '', `P${pIdx + 1} · ${title}`));
      if (isCur) itemBtn.append(el(doc, 'small', 'comp-badge is-gold', currentIsPS ? '当前 · 后日谈' : '当前'));
      grp.append(itemBtn);
    });
    listBox.append(grp);
  });

  const sceneLabel = el(doc, 'label', 'jump-scene-label', '指定场景（可选）');
  sceneSelect.className = 'jump-scene-select';
  sceneLabel.append(sceneSelect);
  refreshScenes();

  const psLabel = el(doc, 'label', 'radio-row');
  const psCheck = doc.createElement('input');
  psCheck.type = 'checkbox';
  psCheck.checked = Boolean(currentIsPS);
  psLabel.append(psCheck, doc.createTextNode('跳转后直接进入该章节的后日谈（日常模式）'));

  const fromVer = currentVersion || storyMap[currentVerIdx]?.version || '';
  const fromInfo = {
    majorVerIdx: Number.isInteger(currentVerIdx) ? currentVerIdx : 0,
    partIdx: Number.isInteger(currentPartIdx) ? currentPartIdx : 0,
    isPostScript: Boolean(currentIsPS),
    version: fromVer,
  };
  const computeCurrentPlan = () => {
    const targetVer = storyMap[selectedV]?.version || '';
    return computeJumpContextPlan(fromInfo, {
      majorVerIdx: selectedV,
      partIdx: selectedP,
      isPostScript: Boolean(psCheck.checked),
      version: targetVer,
    }, storyMap);
  };

  const syncBox = createWbSyncBox(doc, computeCurrentPlan(), true);
  let userTouchedSync = false;
  store.listen(syncBox.checkbox, 'change', () => { userTouchedSync = true; });
  const refreshWbSync = () => { syncBox.update(computeCurrentPlan(), userTouchedSync); };

  store.listen(listBox, 'click', (e) => {
    const targetBtn = e.target?.closest?.('.jump-part-btn');
    if (!targetBtn) return;
    selectedV = parseInt(targetBtn.dataset.v || '0', 10);
    selectedP = parseInt(targetBtn.dataset.p || '0', 10);
    listBox.querySelectorAll('.jump-part-btn').forEach((n) => n.classList.toggle('is-selected', n === targetBtn));
    refreshScenes();
    refreshWbSync();
  });
  store.listen(psCheck, 'change', refreshWbSync);

  const cancelBtn = btn(doc, '取消', 'quiet-btn');
  const confirmBtn = btn(doc, '确认跳转', 'primary-btn');
  const foot = el(doc, 'div', 'confirm-buttons');
  foot.append(cancelBtn, confirmBtn);

  dialog.append(listBox, sceneLabel, psLabel, syncBox.box, foot);

  const finishClose = () => {
    try { if (dialog.open) dialog.close(); } catch { /* ignore */ }
    store.dispose();
    dialog.remove();
  };

  store.listen(closeBtn, 'click', finishClose);
  store.listen(cancelBtn, 'click', finishClose);
  store.listen(confirmBtn, 'click', () => {
    const idx = sceneSelect.selectedIndex;
    const pickedScene = idx > 0 ? currentScenes[idx - 1] || sceneSelect.value || '' : '';
    const nextScene = idx > 0 ? currentScenes[idx] || '' : '';
    const plan = computeCurrentPlan();
    const choice = {
      v: selectedV,
      p: selectedP,
      ps: Boolean(psCheck.checked),
      sceneLabel: pickedScene,
      nextSceneLabel: nextScene,
    };
    const wbMeta = {
      syncSkippedSummaries: plan.hasSkippedContext && Boolean(syncBox.checkbox.checked),
      skippedVersions: plan.skippedFullVersions,
      skippedLeadingParts: plan.skippedLeadingParts,
      skippedRangeLabels: plan.skippedRangeLabels,
      jumpPlan: plan,
    };
    finishClose();
    onConfirmJump?.(choice, wbMeta);
  });
  store.listen(dialog, 'cancel', (e) => { e.preventDefault(); finishClose(); });

  mountConfirmDialog(shadowRoot, dialog);
  listBox.querySelector('.jump-part-btn.is-selected')?.scrollIntoView?.({ block: 'center' });
}
