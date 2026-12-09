/**
 * @file release-packager.mjs
 * @description 从 `tavern_sync` 打包产物提取全量 24 条官方 `TavernRegex`、构建编码世界书包（默认 `wuwa-b64-xor-v1`，可选 `--wb-v2` 启用 `wuwa-gzip-xor-v2`）与总控 `release-manifest.json`
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

const CODEC_SCHEME_V1 = 'wuwa-b64-xor-v1';
const CODEC_SCHEME_V2 = 'wuwa-gzip-xor-v2';
const CODEC_XOR_KEY = 'WuWaSolaris3V2SyncKey2026';
const WB_META_ENTRY_NAME = '🔧[系统]世界书版本印章';

const sha256hex = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex');

const POS_TYPE_MAP = [
  'before_character_definition',
  'after_character_definition',
  'before_author_note',
  'after_author_note',
  'at_depth',
  'before_example_messages',
  'after_example_messages',
  'outlet',
];

const SELECTIVE_LOGIC_MAP = ['and_any', 'not_all', 'not_any', 'and_all'];
const ROLE_MAP = ['system', 'user', 'assistant'];

function extractCharaJsonFromPng(pngPath) {
  const buf = fs.readFileSync(pngPath);
  let off = 8;
  let ccv3Raw = null;
  let charaRaw = null;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'tEXt') {
      const data = buf.subarray(off + 8, off + 8 + len);
      const nul = data.indexOf(0);
      if (nul !== -1) {
        const kw = data.toString('latin1', 0, nul);
        if (kw === 'ccv3') {
          ccv3Raw = data.subarray(nul + 1).toString('latin1');
        } else if (kw === 'chara' && charaRaw === null) {
          charaRaw = data.subarray(nul + 1).toString('latin1');
        }
      }
    }
    off += 12 + len;
    if (type === 'IEND') break;
  }
  const targetB64 = ccv3Raw ?? charaRaw;
  if (targetB64) {
    const rawJson = Buffer.from(targetB64, 'base64').toString('utf8');
    const parsed = JSON.parse(rawJson);
    return parsed.data || parsed;
  }
  throw new Error(`未能从 ${pngPath} 提取 chara/ccv3 元数据`);
}

function mapCcv3EntryToTavernHelper(e, idx) {
  const ext = e.extensions || {};
  const strategyType = e.constant ? 'constant' : ext.vectorized ? 'vectorized' : 'selective';
  const secLogic = SELECTIVE_LOGIC_MAP[ext.selectiveLogic ?? 0] || 'and_any';
  const posType = POS_TYPE_MAP[ext.position ?? 0] || 'before_character_definition';
  const role = ROLE_MAP[ext.role ?? 0] || 'system';
  const delayUntil =
    typeof ext.delay_until_recursion === 'number'
      ? ext.delay_until_recursion
      : ext.delay_until_recursion
        ? 1
        : null;

  const out = {
    uid: typeof e.id === 'number' ? e.id : idx,
    name: String(e.comment || e.name || ''),
    enabled: Boolean(e.enabled),
    strategy: {
      type: strategyType,
      keys: Array.isArray(e.keys) ? e.keys : [],
      keys_secondary: {
        logic: secLogic,
        keys: Array.isArray(e.secondary_keys) ? e.secondary_keys : [],
      },
      scan_depth: typeof ext.scan_depth === 'number' ? ext.scan_depth : 'same_as_global',
    },
    position: {
      type: posType,
      role,
      depth: typeof ext.depth === 'number' ? ext.depth : 4,
      order: typeof e.insertion_order === 'number' ? e.insertion_order : 100,
    },
    content: String(e.content || ''),
    probability: typeof ext.probability === 'number' ? ext.probability : 100,
    recursion: {
      prevent_incoming: Boolean(ext.exclude_recursion),
      prevent_outgoing: Boolean(ext.prevent_recursion),
      delay_until: delayUntil,
    },
    effect: {
      sticky: ext.sticky ?? null,
      cooldown: ext.cooldown ?? null,
      delay: ext.delay ?? null,
    },
  };

  if (out.name === WB_META_ENTRY_NAME) {
    try {
      const meta = JSON.parse(out.content);
      out.extra = { wuwa_wb_meta: meta };
    } catch {
      // ignore
    }
  }

  return out;
}

function mapCcv3RegexToTavernRegex(r) {
  const placement = Array.isArray(r.placement) ? r.placement : [2];
  return {
    id: String(r.id || ''),
    script_name: String(r.scriptName || ''),
    enabled: !Boolean(r.disabled),
    find_regex: String(r.findRegex || ''),
    replace_string: String(r.replaceString || ''),
    trim_strings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
    source: {
      user_input: placement.includes(1),
      ai_output: placement.includes(2),
      slash_command: placement.includes(3),
      world_info: placement.includes(5),
    },
    destination: {
      display: Boolean(r.markdownOnly),
      prompt: Boolean(r.promptOnly),
    },
    run_on_edit: Boolean(r.runOnEdit),
    min_depth: r.minDepth ?? null,
    max_depth: r.maxDepth ?? null,
    preserveUserToggle: true,
  };
}

function encodeWorldbookXorBase64(jsonString) {
  const plainBuf = Buffer.from(jsonString, 'utf8');
  const keyBuf = Buffer.from(CODEC_XOR_KEY, 'utf8');
  const cipherBuf = Buffer.allocUnsafe(plainBuf.length);
  for (let i = 0; i < plainBuf.length; i++) {
    cipherBuf[i] = plainBuf[i] ^ keyBuf[i % keyBuf.length];
  }
  return cipherBuf.toString('base64');
}

function encodeWorldbookGzipXorV2(jsonString) {
  const plainBuf = Buffer.from(jsonString, 'utf8');
  const gzipBuf = zlib.gzipSync(plainBuf, { level: 9 });
  const keyBuf = Buffer.from(CODEC_XOR_KEY, 'utf8');
  for (let i = 0; i < gzipBuf.length; i++) {
    gzipBuf[i] ^= keyBuf[i % keyBuf.length];
  }
  return gzipBuf;
}

function mapCcv3ScriptToManagedItem(node) {
  if (!node || typeof node !== 'object' || node.type !== 'script') return null;
  const id = String(node.id || '').trim();
  const name = String(node.name || '').trim();
  if (!id || !name) return null;
  const rawButtons = Array.isArray(node.button?.buttons)
    ? node.button.buttons
        .filter((b) => b && typeof b === 'object')
        .map((b) => ({ name: String(b.name || ''), visible: Boolean(b.visible) }))
    : [];
  return {
    type: 'script',
    id,
    name,
    enabled: node.enabled !== false,
    content: String(node.content || '').replace(/\r\n/g, '\n'),
    info: String(node.info ?? ''),
    button: {
      enabled: node.button?.enabled !== false,
      buttons: rawButtons,
    },
    data: node.data && typeof node.data === 'object' && !Array.isArray(node.data) ? node.data : {},
    export_with: {
      data: node.export_with?.data !== false,
      button: node.export_with?.button !== false,
    },
    preserveUserToggle: true,
  };
}

function collectCcv3Scripts(rawNodes, out = []) {
  if (!Array.isArray(rawNodes)) return out;
  for (const node of rawNodes) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'folder' && Array.isArray(node.scripts)) {
      collectCcv3Scripts(node.scripts, out);
    } else if (node.type === 'script') {
      const mapped = mapCcv3ScriptToManagedItem(node);
      if (mapped) out.push(mapped);
    }
  }
  return out;
}

function loadRemovedScriptList(workspaceRoot, activeItems) {
  const removedConfigPath = path.join(workspaceRoot, 'src_v2', 'tools', 'removed-scripts.json');
  if (!fs.existsSync(removedConfigPath)) return [];

  const parsed = JSON.parse(fs.readFileSync(removedConfigPath, 'utf8'));
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.removed) ? parsed.removed : [];

  const activeIds = new Set(activeItems.map((x) => x.id).filter(Boolean));
  const activeNames = new Set(activeItems.map((x) => x.name).filter(Boolean));
  const seen = new Set();
  const result = [];

  for (const entry of rawList) {
    const id = typeof entry === 'string' ? entry.trim() : String(entry?.id || '').trim();
    const name = typeof entry === 'string' ? '' : String(entry?.name || '').trim();
    const runtimeKey = typeof entry === 'string' ? '' : String(entry?.runtimeKey || '').trim();
    if (!id && !name) continue;
    if ((id && activeIds.has(id)) || (name && activeNames.has(name))) continue;
    const dedupKey = `${id}::${name}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const item = { id, name };
    if (runtimeKey) item.runtimeKey = runtimeKey;
    result.push(item);
  }

  return result;
}

function loadRemovedRegexList(workspaceRoot, activeItems) {
  const removedConfigPath = path.join(workspaceRoot, 'src_v2', 'tools', 'removed-regexes.json');
  if (!fs.existsSync(removedConfigPath)) return [];

  const parsed = JSON.parse(fs.readFileSync(removedConfigPath, 'utf8'));
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.removed) ? parsed.removed : [];

  const activeIds = new Set(activeItems.map((x) => x.id).filter(Boolean));
  const activeNames = new Set(activeItems.map((x) => x.script_name).filter(Boolean));
  const seen = new Set();
  const result = [];

  for (const entry of rawList) {
    const id = typeof entry === 'string' ? entry.trim() : String(entry?.id || '').trim();
    const scriptName = typeof entry === 'string' ? '' : String(entry?.script_name || entry?.scriptName || '').trim();
    if (!id && !scriptName) continue;
    // 防呆：当前仍在使用的官方正则绝不放进废弃名单
    if ((id && activeIds.has(id)) || (scriptName && activeNames.has(scriptName))) continue;
    const dedupKey = `${id}::${scriptName}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    result.push({ id, script_name: scriptName });
  }

  return result;
}

/**
 * 执行 `tavern_sync bundle` 并导出全量正则清单、世界书编码包与 `release-manifest.json`
 */
export function buildFullReleaseBundle({
  workspaceRoot,
  r2ChannelDir,
  cardSyncDir,
  channelPrefix = 'v2-beta',
  wbV2 = process.argv.includes('--wb-v2'),
}) {
  const syncScript = path.join(workspaceRoot, 'tavern_sync', 'tavern_sync.mjs');
  const bundleRes = spawnSync(process.execPath, [syncScript, 'bundle', 'WuWa_MVU'], {
    cwd: workspaceRoot,
    encoding: 'utf8',
  });
  if (bundleRes.status !== 0) {
    throw new Error(`tavern_sync bundle 失败:\n${bundleRes.stdout}\n${bundleRes.stderr}`);
  }

  const cardPngPath = path.join(cardSyncDir, 'WuWa Solaris-3 MVU Edition.png');
  const cardData = extractCharaJsonFromPng(cardPngPath);
  const nowIso = new Date().toISOString();

  // 1. 全量官方正则清单（包含 4 个 V2 编译正则 + 20 个卡片内联/小型正则 = 全部受管官方正则）
  const rawRegexes = cardData.extensions?.regex_scripts || [];
  const regexItems = rawRegexes.map(mapCcv3RegexToTavernRegex).filter((x) => x.id && x.script_name);
  const removedRegexes = loadRemovedRegexList(workspaceRoot, regexItems);
  const regexManifest = {
    schema: 'wuwa-regex-sync/v2',
    channel: channelPrefix,
    updatedAt: nowIso,
    items: regexItems,
    removed: removedRegexes,
  };
  const regexDir = path.join(r2ChannelDir, 'regex');
  fs.mkdirSync(regexDir, { recursive: true });
  const regexManifestText = JSON.stringify(regexManifest, null, 2) + '\n';
  fs.writeFileSync(path.join(regexDir, 'regex-manifest.json'), regexManifestText, 'utf8');
  const regexManifestHash = sha256hex(Buffer.from(regexManifestText, 'utf8'));

  // 1.5 全量受管酒馆助手脚本树清单（支持云端新增、更新与按 removed-scripts.json 精准清理）
  const rawTh = cardData.extensions?.tavern_helper;
  const rawThScripts = Array.isArray(rawTh)
    ? (rawTh.find((entry) => Array.isArray(entry) && entry[0] === 'scripts')?.[1] || [])
    : (rawTh?.scripts || []);
  const scriptTreeItems = collectCcv3Scripts(rawThScripts);
  const removedScripts = loadRemovedScriptList(workspaceRoot, scriptTreeItems);
  const scriptTreesManifest = {
    schema: 'wuwa-script-trees-sync/v2',
    channel: channelPrefix,
    updatedAt: nowIso,
    items: scriptTreeItems,
    removed: removedScripts,
  };
  const scriptsDir = path.join(r2ChannelDir, 'scripts');
  fs.mkdirSync(scriptsDir, { recursive: true });
  const scriptTreesManifestText = JSON.stringify(scriptTreesManifest, null, 2) + '\n';
  fs.writeFileSync(path.join(scriptsDir, 'script-trees-manifest.json'), scriptTreesManifestText, 'utf8');
  const scriptTreesManifestHash = sha256hex(Buffer.from(scriptTreesManifestText, 'utf8'));

  // 2. 主世界书转换、版本印章提取与混淆编码
  const rawEntries = cardData.character_book?.entries || [];
  const wbEntries = rawEntries.map(mapCcv3EntryToTavernHelper);
  const stampEntry = wbEntries.find((e) => e.name === WB_META_ENTRY_NAME);
  let wbBuild = 2026120101;
  let wbVersionLabel = String(cardData.character_version || 'v1201').replace(/^丨+/, '');
  if (stampEntry) {
    try {
      const parsedStamp = JSON.parse(stampEntry.content);
      if (Number.isFinite(Number(parsedStamp.build))) wbBuild = Number(parsedStamp.build);
      if (parsedStamp.versionLabel) wbVersionLabel = String(parsedStamp.versionLabel).replace(/^丨+/, '');
    } catch {
      // ignore
    }
  }

  const wbJsonText = JSON.stringify(wbEntries);
  const wbPlainHash = sha256hex(Buffer.from(wbJsonText, 'utf8'));
  const wbCodecScheme = wbV2 ? CODEC_SCHEME_V2 : CODEC_SCHEME_V1;
  const wbEncodedText = wbV2 ? '' : encodeWorldbookXorBase64(wbJsonText);
  const wbPayloadBuf = wbV2 ? encodeWorldbookGzipXorV2(wbJsonText) : Buffer.from(wbEncodedText, 'utf8');
  const wbFileName = wbV2 ? `wuwa-worldbook.${wbBuild}.v2.bin` : `wuwa-worldbook.${wbBuild}.bin`;
  const wbDir = path.join(r2ChannelDir, 'worldbook');
  fs.mkdirSync(wbDir, { recursive: true });
  for (const old of fs.readdirSync(wbDir)) {
    if (old.startsWith('wuwa-worldbook.') && old !== wbFileName) {
      fs.unlinkSync(path.join(wbDir, old));
    }
  }
  fs.writeFileSync(path.join(wbDir, wbFileName), wbPayloadBuf);

  const changelogPath = path.join(workspaceRoot, 'changelog.md');
  const changelog = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, 'utf8').trim()
    : '';
  const changelogText = changelog ? changelog + '\n' : '';
  fs.writeFileSync(path.join(r2ChannelDir, 'changelog.md'), changelogText, 'utf8');

  const releaseManifest = {
    schema: 'wuwa-release-sync/v2',
    channel: channelPrefix,
    updatedAt: nowIso,
    changelog,
    regex: {
      count: regexItems.length,
      hash: regexManifestHash,
      url: `${channelPrefix}/regex/regex-manifest.json`,
    },
    scriptTrees: {
      count: scriptTreeItems.length,
      hash: scriptTreesManifestHash,
      url: `${channelPrefix}/scripts/script-trees-manifest.json`,
    },
    worldbook: {
      bookName: cardData.character_book?.name || 'WuWa World Info MVU',
      versionLabel: wbVersionLabel,
      build: wbBuild,
      entryCount: wbEntries.length,
      size: wbPayloadBuf.length,
      sha256: wbPlainHash,
      encoding: wbCodecScheme,
      file: wbFileName,
      url: `${channelPrefix}/worldbook/${wbFileName}`,
    },
  };

  fs.writeFileSync(path.join(r2ChannelDir, 'release-manifest.json'), JSON.stringify(releaseManifest, null, 2) + '\n', 'utf8');
  console.log(
    `📚 [release] 已打包全量清单: 正则 ${regexItems.length} 条 | 脚本 ${scriptTreeItems.length} 个 | 世界书 ${wbEntries.length} 条 (${wbVersionLabel}, build ${wbBuild}, ${wbCodecScheme}, ${(wbPayloadBuf.length / 1024).toFixed(1)} KB)`
  );

  return {
    cardPngPath,
    regexManifestText,
    scriptTreesManifestText,
    wbEncodedText,
    wbPayloadBuf,
    wbCodecScheme,
    wbFileName,
    changelogText,
    releaseManifest,
  };
}
