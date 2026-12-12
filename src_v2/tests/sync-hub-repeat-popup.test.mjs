import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSameScriptCore,
  buildScriptTreeSnapshotSig,
} from '../packages/sync-hub/core/script-tree-sync.js';
import { computeChangelogSig } from '../packages/sync-hub/core/prefs-handoff.js';

test('sync-hub: isSameScriptCore 与 buildScriptTreeSnapshotSig 忽略脚本运行期按钮漂移', () => {
  const cloudMvu = {
    type: 'script',
    id: 'a4d3b11c-7661-4ee7-9d3b-f6de1d354148',
    name: 'MVU',
    content: '// mvu loader\nconsole.log(1);',
    info: 'MVU framework',
    button: {
      enabled: true,
      buttons: [
        { name: '重新处理变量', visible: false },
        { name: '清除旧楼层变量', visible: false },
      ],
    },
  };

  const localMvuWithExtraBtn = {
    ...cloudMvu,
    content: '// mvu loader\r\nconsole.log(1);',
    button: {
      enabled: true,
      buttons: [
        { name: '重新处理变量', visible: true },
        { name: '清除旧楼层变量', visible: false },
        { name: '增量校正额外模型解析', visible: false },
      ],
    },
  };

  assert.equal(isSameScriptCore(localMvuWithExtraBtn, cloudMvu), true);
  assert.equal(
    buildScriptTreeSnapshotSig([localMvuWithExtraBtn]),
    buildScriptTreeSnapshotSig([cloudMvu])
  );

  assert.equal(isSameScriptCore({ ...localMvuWithExtraBtn, content: '// updated' }, cloudMvu), false);
  assert.equal(isSameScriptCore({ ...localMvuWithExtraBtn, info: 'changed' }, cloudMvu), false);
  assert.notEqual(
    buildScriptTreeSnapshotSig([{ ...localMvuWithExtraBtn, content: '// updated' }]),
    buildScriptTreeSnapshotSig([cloudMvu])
  );
});

test('sync-hub: computeChangelogSig 优先取 changelogHash 并回退日志正文摘要', () => {
  assert.equal(computeChangelogSig({ changelogHash: 'abc123' }, '## v2.1'), 'abc123');
  const sig1 = computeChangelogSig({}, '## v2.1\n- 修复问题');
  const sig2 = computeChangelogSig({}, '  ## v2.1\n- 修复问题  ');
  const sig3 = computeChangelogSig({}, '## v2.2\n- 新功能');
  assert.ok(sig1.startsWith('txt:'));
  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sig3);
  assert.equal(computeChangelogSig({}, ''), '');
});
