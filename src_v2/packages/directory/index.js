import {bindFloatingHud} from './floating-hud.js';
import {DisposableStore} from '../../shared/utils/dom.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';

// Older cards and external shortcuts can still open the address book directly.
const host = getHostWindow();
const disposables = new DisposableStore();
function openDirectory(event) {
  const route = new host.CustomEvent('wuwa:terminal', { cancelable: true, detail: {} });
  if (!host.dispatchEvent(route)) event.preventDefault();
}
function dispose() {
  disposables.dispose();
  host.removeEventListener('wuwa:directory', openDirectory);
  window.removeEventListener('pagehide', dispose);
}
async function mount() {
  await mountSingletonRuntime('directory', { teardown: dispose });
  bindFloatingHud(host,disposables);
  host.addEventListener('wuwa:directory', openDirectory);
  window.addEventListener('pagehide', dispose, { once: true });
}
void mount();
