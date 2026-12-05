import { bindChatAppearance } from './chat-appearance.js';
import { directoryEntries } from './contact-list-ui.js';
import { detectUnauthOpeningState, openTerminalPanel, openTerminalToChat } from './shell-layout.js';

export function bindCardIntegrations(host, disposables) {
  bindChatAppearance(disposables);
  disposables.listen(host, 'wuwa:terminal', event => {
    event.preventDefault();
    openTerminalPanel();
  });
  disposables.listen(host, 'wuwa:directory-data', event => {
    if (!event.detail) return;
    event.preventDefault();
    event.detail.rows = detectUnauthOpeningState() ? [] : directoryEntries();
  });
  disposables.listen(host, 'wuwa:directory-chat', event => {
    const detail = event.detail;
    if (!detail) return;
    event.preventDefault();
    if (detectUnauthOpeningState() || !directoryEntries().some(row => row.key === detail.key)) return;
    detail.opened = true;
    void openTerminalToChat(detail.key);
  });
}
