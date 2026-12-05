import { getHostDoc, getHostWin } from '../core/host-env.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { compressLocalImageFile, saveMomentMediaBlob, loadMomentMediaUrl } from '../core/moments-media.js';
import scenery from '../data/chat-scenery.json';

const prefKey = 'wuwa.feixun.appearance.v1';
const uploadKey = 'wuwa.feixun.wallpaper.v1';

export function bindChatAppearance(disposables) {
  const doc = getHostDoc(), host = getHostWin(), panel = doc.querySelector('#fx-main-panel');
  const bg = panel.querySelector('#fx-wallpaper'), bubble = panel.querySelector('#fx-bubbles');
  const file = panel.querySelector('#fx-wallpaper-file'), output = panel.querySelector('#fx-appearance-note');
  const preview = panel.querySelector('#fx-skin-preview'), chat = panel.querySelector('#fx-chat-area');
  const prefs = readStorageJson(prefKey, {}) || {};
  bg.value = ['80820002','80820004','80820005','upload'].includes(prefs.background) ? prefs.background : 'default';
  bubble.value = ['80810001','80810002','80810003','80810004','80810005'].includes(prefs.bubble) ? prefs.bubble : '80810001';
  let revision = 0, active = true, uploading = false;
  const colors = ['#fff','#fff','#5e473d','#fff','#453026'];
  let appearance;
  function apply(target) {
    if (!appearance || !target?.style) return;
    for(const [key,value] of Object.entries(appearance)) target.style.setProperty(key,value);
    target.dataset.fxGameSkin='true';
  }
  disposables.listen(host,'wuwa:phone-appearance',e=>apply(e.detail?.target));
  async function paint() {
    const seq = ++revision, selected = bg.value;
    panel.dataset.bubbles = bubble.value;
    let url = scenery[selected];
    if (selected === 'upload') {
      try { url = await loadMomentMediaUrl(uploadKey); } catch { url = ''; }
      if (!active || seq !== revision) return;
      if (!url) output.textContent = '本机尚无自选背景，请选择图片。';
    }
    const cssUrl=value=>'url("'+value+'")';
    appearance={'--fx-game-scene':url?cssUrl(url):'none','--fx-game-bubble':cssUrl(scenery[bubble.value]),'--fx-game-plain':cssUrl(scenery['80810001']),'--fx-game-ink':colors[Number(bubble.value)-80810001]};
    apply(panel);
    host.dispatchEvent(new host.CustomEvent('wuwa:appearance-ready'));
    for (const el of [chat, preview]) {
      el.classList.toggle('fx-has-wallpaper', Boolean(url));
      if (url) el.style.setProperty('--fx-scene', 'url("' + url + '")');
      else el.style.removeProperty('--fx-scene');
    }
  }
  function save() {
    const ok = writeStorageJson(prefKey, {background:bg.value, bubble:bubble.value});
    output.textContent = ok ? '' : '当前浏览器未能保存外观设置。';
    void paint();
  }
  disposables.listen(bg, 'change', save);
  disposables.listen(bubble, 'change', save);
  disposables.listen(file, 'change', async () => {
    const img = file.files?.[0];
    file.value = '';
    if (!img || uploading) return;
    uploading = true;
    file.disabled = bg.disabled = true;
    try {
      const {blob, previewUrl} = await compressLocalImageFile(img, {maxSide:1280,quality:.82});
      host.URL.revokeObjectURL(previewUrl);
      if (!active) return;
      await saveMomentMediaBlob(uploadKey, blob);
      if (!active) return;
      bg.value = 'upload';
      save();
    } catch (error) { if(active) output.textContent = error.message || '图片保存失败。'; }
    finally { uploading = false; file.disabled = bg.disabled = false; }
  });
  disposables.add(() => { active = false; revision++; });
  void paint();
}
