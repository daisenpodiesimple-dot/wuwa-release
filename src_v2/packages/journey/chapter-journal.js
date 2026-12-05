import { storyMemory } from './chapter.js';

const folder = 'wuwa_journey_v1';
const rollback = 'wuwa_journey_undo';
const clone = value => JSON.parse(JSON.stringify(value));

function point(state, row) {
  const plot = state.剧情 || {};
  return {
    id:row.id, context:storyMemory(state), progress:clone(plot.主线进度 || {}),
    end:plot.章节终止条件 || '', goal:plot.当前长期目标 || '', ps:!!state._storyState?.isPostScript,
  };
}

// Participate in the engine's single MVU write (including commands from the old console).
export function updateJournal({vars, original, command, request, floor}, rows, resolve, bookAt) {
  const before = resolve(original, rows), after = resolve(vars.stat_data, rows);
  if (!before || !after) throw Error('剧情目录已变化，请重新定位。');
  if (request.targetId && after.id !== request.targetId) throw Error('目标篇章已变化，请重新确认。');
  if (command.重置状态) {
    if (vars[rollback]) vars[folder] = vars[rollback];
    delete vars[rollback];
    return;
  }
  const journal = bookAt(floor);
  vars[rollback] = clone(journal);
  const leaving = point(original, before);
  journal.saved ??= {};
  journal.done ??= {};
  if (before.id !== after.id || leaving.ps !== !!vars.stat_data._storyState?.isPostScript) journal.saved[before.id] = leaving;
  if (after.side && !before.side) journal.main = leaving;
  const returning = before.side && !after.side && journal.main?.id === after.id;
  const scene = request.scene;
  const advancing = !!command.推进剧情 || request.skip;
  const memory = returning ? journal.main : !advancing && !scene ? journal.saved[after.id] : null;
  const plot = vars.stat_data.剧情;
  if (scene) {
    if (!after.scenes.includes(scene)) throw Error('该场景已变化。');
    const i = after.scenes.indexOf(scene);
    Object.assign(plot.主线进度, {当前事件:scene, 当前节点:scene, 下一节点:after.scenes[i+1] || '无', 已完成节点:'无', 已完成事件:'无'});
    plot.当前长期目标 = after.title;
  } else if (memory && memory.ps === !!vars.stat_data._storyState?.isPostScript && (returning || before.id !== after.id)) {
    plot.主线进度 = clone(memory.progress);
    plot.当前长期目标 = memory.goal;
    plot.章节终止条件 = memory.end;
    vars.stat_data._trans_prompt = '【返回剧情断点】回到「'+after.title+'」，承接此前的事件「'+(memory.progress.当前事件 || '未记录')+'」和节点「'+(memory.progress.当前节点 || '未记录')+'」。';
  }
  if (advancing) journal.done[before.id] = true;
  journal.tracked = after.id;
  if (!after.side) journal.main = null;
  vars[folder] = journal;
}
