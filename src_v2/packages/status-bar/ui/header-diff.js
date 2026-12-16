/**
 * @file header-diff.js
 * @description 顶栏 DOM 细粒度 Diff 更新辅助（地点/战斗芯片、天气环境胶囊）
 */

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
