import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChangelogPopupContent,
  buildWorldbookSyncPopupContent,
} from '../packages/sync-hub/ui/popup-html.js';

test('sync-hub: 更新日志与世界书确认弹窗自带终端深色不透明卡片底色 (#16181d / #1e2026)', () => {
  const logPopup = buildChangelogPopupContent({
    title: '已自动更新',
    summaryText: '本次更新：终端',
    changelog: '## v2.2\n- **优化** `sync-hub` 配色',
    showMuteCheckbox: true,
  });
  assert.ok(logPopup.html.includes('background:#16181d'));
  assert.ok(logPopup.html.includes('background:#1e2026'));
  assert.ok(logPopup.html.includes('color:#e2e8f0'));

  const wbPopup = buildWorldbookSyncPopupContent({
    bookName: 'WuWa World Info MVU',
    localVersionLabel: 'v2.1',
    cloudVersionLabel: 'v2.2',
    entryCount: 150,
    changelog: '## v2.2\n- 世界书更新',
    updatedItems: ['正则'],
  });
  assert.ok(wbPopup.html.includes('background:#16181d'));
  assert.ok(wbPopup.html.includes('background:#1e2026'));
  assert.ok(wbPopup.html.includes('color:#facc15'));
});
