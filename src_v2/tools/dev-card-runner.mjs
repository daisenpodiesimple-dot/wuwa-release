/**
 * src_v2/tools/dev-card-runner.mjs — 本地开发测试卡监听、端口守卫、推送与打包运行器
 */

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

function checkPortInUse(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (err) => resolve(err.code === 'EADDRINUSE'));
    srv.once('listening', () => srv.close(() => resolve(false)));
    srv.listen(port);
  });
}

async function assertTavernSyncReady(ctx, requirePortFree = true) {
  if (!fs.existsSync(ctx.devSyncScript)) {
    console.error('❌ 未找到 dev_card/sync/tavern_sync.mjs。请确认仓库文件完整，或改用 npm run v2:export-th。');
    process.exit(1);
  }
  if (requirePortFree && (await checkPortInUse(ctx.port))) {
    const readPid = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : '');
    const hints = [
      { label: '测试卡 watch (dev_card/sync/watch.pid)', pid: readPid(ctx.devWatchPid) },
      { label: '正式卡 watch (tavern_sync/watch.pid)', pid: readPid(ctx.prodWatchPid) },
    ].filter((item) => item.pid);
    console.error(`❌ 端口 ${ctx.port} 已被占用，同一时间只能运行一个 tavern_sync watch 进程。`);
    if (hints.length > 0) {
      for (const { label, pid } of hints) {
        console.error(`   检测到 ${label} PID=${pid}，可先停止：Stop-Process -Id ${pid}（macOS/Linux: kill ${pid}）`);
      }
    } else {
      console.error('   请先关闭已运行的 tavern_sync watch 终端窗口后重试。');
    }
    process.exit(1);
  }
}

function startWatchSession(ctx, extraCleanup = null) {
  const child = spawn(process.execPath, [ctx.devSyncScript, 'watch', ctx.devConfigKey, '-f'], {
    cwd: ctx.devSyncDir,
    stdio: 'inherit',
  });
  const pidStr = String(child.pid || '');
  if (pidStr) {
    try { fs.writeFileSync(ctx.devWatchPid, pidStr, 'ascii'); } catch { /* ignore */ }
  }
  let done = false;
  const shutdown = (code = 0) => {
    if (done) return;
    done = true;
    try { if (extraCleanup) extraCleanup(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    try {
      if (pidStr && fs.existsSync(ctx.devWatchPid) && fs.readFileSync(ctx.devWatchPid, 'utf8').trim() === pidStr) {
        fs.unlinkSync(ctx.devWatchPid);
      }
    } catch { /* ignore */ }
    process.exit(code);
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  child.once('error', (err) => {
    console.error(`❌ [dev:watch] 启动 tavern_sync 失败: ${err.message || err}`);
    shutdown(1);
  });
  child.once('exit', (code) => shutdown(code ?? 0));
  return child;
}

async function ensureCompiledOutputs(ctx, { tag, skipBuild = false, noMinify = false } = {}) {
  if (!skipBuild) {
    await ctx.runBuild({ noMinify });
    return;
  }
  const { missingScripts, missingRegexes } = ctx.getMissingCompiledOutputs();
  const totalMissing = missingScripts.length + missingRegexes.length;
  if (totalMissing > 0) {
    const parts = [];
    if (missingScripts.length > 0) parts.push(`${missingScripts.length} 个脚本`);
    if (missingRegexes.length > 0) parts.push(`${missingRegexes.length} 个模块化正则`);
    console.log(`📦 [${tag}] 检测到缺少已编译产物（${parts.join('、')}），先自动执行构建...`);
    await ctx.runBuild({ noMinify });
  }
}

export async function runBundle(ctx, { skipBuild = false, noMinify = false } = {}) {
  await ensureCompiledOutputs(ctx, { tag: 'dev:bundle', skipBuild, noMinify });
  fs.mkdirSync(ctx.devExportsDir, { recursive: true });
  await assertTavernSyncReady(ctx, false);
  const res = spawnSync(process.execPath, [ctx.devSyncScript, 'bundle', ctx.devConfigKey], {
    cwd: ctx.devSyncDir,
    stdio: 'inherit',
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
  if (fs.existsSync(ctx.devExportPng)) {
    const mb = (fs.statSync(ctx.devExportPng).size / 1024 / 1024).toFixed(2);
    console.log(`🎉 [dev:bundle] 已导出本地测试卡: ${ctx.devExportPng} (${mb} MB)`);
  }
}

export async function runWatch(ctx, { noMinify = false } = {}) {
  await assertTavernSyncReady(ctx, true);
  await ensureCompiledOutputs(ctx, { tag: 'dev:watch', skipBuild: true, noMinify });
  console.log(`👀 [dev:watch] 启动 tavern_sync watch ${ctx.devConfigKey} -f ...`);
  startWatchSession(ctx);
}

export async function runAuto(ctx, { noMinify = false } = {}) {
  await assertTavernSyncReady(ctx, true);
  await ctx.runBuild({ noMinify });
  console.log(`👀 [dev:auto] 已启动源码监听与 tavern_sync watch ${ctx.devConfigKey} -f ...`);

  let timer = null;
  let building = false;
  let pending = false;
  const triggerRebuild = (reason) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      if (building) { pending = true; return; }
      building = true;
      console.log(`\n🔄 [dev:auto] 检测到源码变更 (${reason})，开始重新构建...`);
      try { await ctx.runBuild({ noMinify }); }
      catch (err) { console.error(`❌ [dev:auto] 重新构建失败: ${err.message || err}`); }
      finally {
        building = false;
        if (pending) { pending = false; triggerRebuild('queued'); }
      }
    }, 400);
  };

  const shellFileName = path.basename(ctx.openingLocalShellPath).toLowerCase();
  const watchTargets = [
    { target: ctx.packagesDir, opts: { recursive: true }, label: 'src_v2/packages' },
    { target: ctx.sharedDir, opts: { recursive: true }, label: 'src_v2/shared' },
    { target: ctx.toolsDir, opts: {}, label: 'src_v2/tools', filter: (fn) => !fn || String(fn).toLowerCase() === shellFileName },
  ];
  const watchers = watchTargets
    .filter(({ target }) => fs.existsSync(target))
    .map(({ target, opts, label, filter }) => {
      const w = fs.watch(target, opts, (_ev, fn) => {
        if (filter && !filter(fn)) return;
        triggerRebuild(fn ? `${label}/${fn}` : label);
      });
      w.on('error', (err) => console.warn(`⚠️ [dev:auto] 文件监听异常 (${label}): ${err.message || err}`));
      return w;
    });

  startWatchSession(ctx, () => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) { try { w.close(); } catch { /* ignore */ } }
  });
}

export async function runPush(ctx, { skipBuild = false, noMinify = false, timeoutSec = 30 } = {}) {
  await ensureCompiledOutputs(ctx, { tag: 'dev:push', skipBuild, noMinify });
  await assertTavernSyncReady(ctx, true);
  console.log(`🚀 [dev:push] 正在推送 ${ctx.devConfigKey} 到本地酒馆...`);
  const child = spawn(process.execPath, [ctx.devSyncScript, 'push', ctx.devConfigKey, '-f'], {
    cwd: ctx.devSyncDir,
    stdio: 'inherit',
  });

  let timedOut = false;
  const guard = timeoutSec > 0 ? setTimeout(() => {
    timedOut = true;
    child.kill();
    console.error(`⏱️ [dev:push] 推送超时（${timeoutSec}s），请确认酒馆网页已打开且同步脚本已连接。`);
  }, timeoutSec * 1000) : null;

  child.once('error', (err) => {
    if (guard) clearTimeout(guard);
    console.error(`❌ [dev:push] 启动 tavern_sync 失败: ${err.message || err}`);
    process.exit(1);
  });
  child.on('exit', (code) => {
    if (guard) clearTimeout(guard);
    process.exit(timedOut ? 1 : (code ?? 0));
  });
}
