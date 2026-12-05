import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext, createContext, runInContext } from 'node:vm';
import { gzipSync, gunzipSync } from 'node:zlib';
import { patchLoomImages } from '../tools/loom-1.2.0/patch.mjs';

const runtime = readFileSync(new URL('../tools/loom-1.2.0/message-parts.js', import.meta.url), 'utf8');
const helpers = runInNewContext(runtime + '\n;({loomOutbound,loomMapText,loomTruncate})');
const image = { type: 'image_url', image_url: {url: 'data:image/png;base64,AAAA', detail: 'high'} };
const text = text => ({type: 'text', text});
const plain = value => JSON.parse(JSON.stringify(value));

test('保留图文顺序、图片参数、工具调用和纯文字，过滤织机的楼层标记', () => {
  const content = [text('甲'), image, text('乙')];
  assert.deepEqual(plain(helpers.loomOutbound({role:'user', content, _floorId:5})), {role:'user', content});
  assert.deepEqual(plain(helpers.loomMapText(content, s=>s+'!')), [text('甲!'), image, text('乙!')]);
  assert.deepEqual(plain(helpers.loomTruncate(content, 1)), [text('甲'), image, text('…')]);
  assert.deepEqual(plain(helpers.loomTruncate([image], 0)), [image]);
  const call = {role:'assistant',content:null,tool_calls:[{id:'one'}]};
  assert.deepEqual(plain(helpers.loomOutbound(call)), call);
  assert.equal(helpers.loomOutbound({role:'user',content:'文字'}).content, '文字');
});

test('遇到未识别的引擎时中止导出', () => {
  const encoded = gzipSync('unrecognized engine').toString('base64');
  assert.throws(() => patchLoomImages('var __GZIP_B64__ = "' + encoded + '"'), /无法识别/);
  assert.throws(() => patchLoomImages(''), /引导壳/);
});

// The upstream engine is supplied by the packager; the repository does not vendor it.
test('真实 1.2.0 引擎支持重复导出、正常回写与异常回退', {skip: !process.env.LOOM_120_JSON}, () => {
  const {content} = JSON.parse(readFileSync(process.env.LOOM_120_JSON, 'utf8').replace(/^\uFEFF/,''));
  const wrapper = patchLoomImages(content);
  assert.equal(patchLoomImages(wrapper), wrapper);
  const source = gunzipSync(Buffer.from(/var __GZIP_B64__ = "([^"]+)"/.exec(wrapper)[1], 'base64')).toString('utf8');
  const ctx = createContext({SAUSSURE_CONSTANTS:{MUTATION_MODES:{},ERROR_CODES:{}}});
  for (const [start, end] of [
    ['function loomIsTextPart', 'var IdbLruHelper='],
    ['function isPlainObject(', 'function getByPath('],
    ['function deepClone(', 'function safe'],
    ['var ContextMutatorInterface=', 'var LEVEL_NAMES='],
  ]) {
    const i=source.indexOf(start), j=source.indexOf(end,i);
    assert(i>=0 && j>i);
    runInContext(source.slice(i,j), ctx);
  }
  const commit = ctx.ContextMutatorInterface.commitPreSendPayload;
  const messages = [{role:'user',content:[text('第一张'), image, text('第二张'), image]}];
  const target = {chat:[]};
  assert.equal(commit({promptMessages:messages},target).committed, true);
  assert.deepEqual(plain(target.chat), messages);
  target.chat.length = 0;
  assert.equal(commit(false,target,{fallbackSnapshot:{promptMessages:messages}}).fallbackUsed, true);
  assert.deepEqual(plain(target.chat), messages);
});
