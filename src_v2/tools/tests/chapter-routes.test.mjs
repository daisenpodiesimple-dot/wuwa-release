import test from 'node:test';
import assert from 'node:assert/strict';
import {routeStep} from '../../packages/journey/route-step.js';
import {chapterRevision, chatStamp} from '../../shared/contracts/chapter-command.js';
import {optionalAnchors} from '../../shared/contracts/branch-routes.js';

const storyMap = [
  {version:'2.0', parts:['主线上','主线中','主线下','珂莱塔伴星-雨夜 (上)','珂莱塔伴星-雨夜 (下)']},
  {version:'2.1', parts:['叶落无声','老人鱼海']},
  {version:'2.2', parts:['圣者']},
];
function next(v,p,ps=false,bookmark) {
  return routeStep({storyMap, majorVerIdx:v, partIdx:p, isPostScript:ps},bookmark,{},optionalAnchors);
}
test('主线连续推进，版本末呈现后日谈，并跳过整版可选任务',()=>{
  assert.equal(next(0,0).partIdx,1);
  assert.equal(next(0,2).isPostScript,true);
  const after=next(0,2,true);
  assert.deepEqual([after.majorVerIdx,after.partIdx,after.isPostScript],[2,0,false]);
  assert.equal(next(2,0,true).hitFinalEnd,true);
});
test('伴星逐篇推进，最后一篇返回保存的主线现场',()=>{
  assert.equal(next(0,3).partIdx,4);
  const bookmark={id:'2.0/2',ps:false,progress:{当前节点:'钟楼'}};
  const back=next(0,4,false,bookmark);
  assert.deepEqual([back.majorVerIdx,back.partIdx,back.returned.progress.当前节点],[0,1,'钟楼']);
});
test('旧存档的纪闻返回对应主线锚点，也可恢复后日谈书签',()=>{
  assert.equal(next(1,0).partIdx,2);
  assert.equal(next(1,0).majorVerIdx,0);
  assert.equal(next(1,0,false,{id:'2.0/3',ps:true}).isPostScript,true);
});
test('未知分支没有书签时不擅自改变进度',()=>{
  const s=routeStep({storyMap:[{version:'9.1',parts:['新角色伴星-旧梦']}],majorVerIdx:0,partIdx:0,isPostScript:false},null,{},{});
  assert(s.hitFinalEnd && s.missingAnchor);
});
test('同楼层切换回复或进度后，旧确认失效',()=>{
  const ctx={characterId:1,chatId:'A',chat:[{}, {swipe_id:0}]};
  const host={SillyTavern:{getContext:()=>ctx}};
  const first=chatStamp(host,1);ctx.chat[1].swipe_id=1;
  assert.notEqual(chatStamp(host,1),first);
  const sd={剧情:{主线进度:{当前节点:'旧'}},指令:{}};
  const rev=chapterRevision(sd);sd.剧情.主线进度.当前节点='新';
  assert.notEqual(chapterRevision(sd),rev);
});
