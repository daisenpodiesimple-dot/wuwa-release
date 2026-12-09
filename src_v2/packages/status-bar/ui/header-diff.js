/**
 * @file header-diff.js
 * @description 顶栏 DOM 细粒度 Diff 更新辅助（地点/战斗芯片、天气环境胶囊、在场角色条）
 */

import { byId } from '../core/dom-scope.js';
import { state } from '../core/state-settings.js';

export function updateHeadLoc(headLoc, locText, isCombat, cached) {
  if (!headLoc) return;
  const doc = headLoc.ownerDocument;
  let txtSpan = headLoc.querySelector('.loc-place-item > .txt-gradient');
  if (!txtSpan) {
    headLoc.innerHTML = '';
    const placeItem = doc.createElement('span');
    placeItem.className = 'loc-place-item';
    txtSpan = doc.createElement('span');
    txtSpan.className = 'txt-gradient head-editable';
    txtSpan.setAttribute('data-head-field', 'loc');
    txtSpan.setAttribute('title', '双击修改地点');
    placeItem.appendChild(txtSpan);
    headLoc.appendChild(placeItem);
    cached.loc = '';
    cached.combat = null;
  }
  if (cached.combat !== isCombat) {
    cached.combat = isCombat;
    let combatEl = headLoc.querySelector('.env-chip.combat');
    if (isCombat && !combatEl) {
      combatEl = doc.createElement('span');
      combatEl.className = 'env-chip combat';
      combatEl.textContent = '⚔ 战斗中';
      headLoc.insertBefore(combatEl, headLoc.firstChild);
    } else if (!isCombat && combatEl) {
      combatEl.remove();
    }
  }
  if (cached.loc !== locText || txtSpan.textContent !== locText) {
    cached.loc = locText;
    txtSpan.textContent = locText;
  }
}

export function updateHeadEnv(envBox, weatherText, envText, cached) {
  if (!envBox) return;
  const sig = `${weatherText}\0${envText}`;
  if (cached.env === sig) return;
  cached.env = sig;
  const doc = envBox.ownerDocument;
  envBox.innerHTML = '';
  if (weatherText) {
    const el = doc.createElement('span');
    el.className = 'env-chip head-editable';
    el.setAttribute('data-head-field', 'weather');
    el.setAttribute('title', '双击修改天气');
    el.textContent = weatherText;
    envBox.appendChild(el);
  }
  if (envText) {
    const el = doc.createElement('span');
    el.className = 'env-chip head-editable';
    el.setAttribute('data-head-field', 'env');
    el.setAttribute('title', '双击修改环境状态');
    el.textContent = envText;
    envBox.appendChild(el);
  }
  envBox.hidden = !(weatherText || envText);
}

export function updateHeadParty(partyEl, roles, tideCard, cached) {
  if (!partyEl) return;
  const presentKeys = Object.keys(roles).filter((k) => String(roles[k]?.是否在场) === 'true');
  const isCharsActive = Boolean(byId('page-chars')?.classList.contains('active') && (!tideCard || tideCard.classList.contains('expanded')));
  const activeName = isCharsActive && state.currentActiveChar ? String(state.currentActiveChar) : '';
  const sig = presentKeys.join('\0');

  if (cached.partySig !== sig) {
    cached.partySig = sig;
    cached.partyActive = activeName;
    partyEl.innerHTML = '';
    if (presentKeys.length === 0) {
      partyEl.hidden = true;
      return;
    }
    const doc = partyEl.ownerDocument;
    const lbl = doc.createElement('span');
    lbl.className = 'ww-party-label';
    lbl.textContent = '在场';
    partyEl.appendChild(lbl);
    for (const name of presentKeys.slice(0, 5)) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `ww-party-chip${activeName === name ? ' is-active' : ''}`;
      btn.setAttribute('data-action', 'jump-char');
      btn.setAttribute('data-char', name);
      btn.setAttribute('title', `查看 ${name} 档案`);
      btn.textContent = name;
      partyEl.appendChild(btn);
    }
    if (presentKeys.length > 5) {
      const more = doc.createElement('span');
      more.className = 'ww-party-more';
      more.textContent = `+${presentKeys.length - 5}`;
      partyEl.appendChild(more);
    }
    partyEl.hidden = false;
    return;
  }

  if (cached.partyActive !== activeName) {
    cached.partyActive = activeName;
    for (const chip of partyEl.querySelectorAll('.ww-party-chip')) {
      chip.classList.toggle('is-active', Boolean(activeName && chip.getAttribute('data-char') === activeName));
    }
  }
}
