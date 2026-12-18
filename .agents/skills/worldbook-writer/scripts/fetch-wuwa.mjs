#!/usr/bin/env node
/**
 * 鸣潮（Wuthering Waves）三大核准官方数据源自动采集脚本（零依赖，需 Node.js >= 18）
 * 核准数据源：
 *   1. ww.nanoka.cc         — 角色官方档案、异能力报告、故事、珍贵之物、全语音、立绘路径
 *   2. mc.yakitahome.com    — 全版本剧情台词检索、任务剧本全文、文献书信、飞讯聊天
 *   3. wiki.kurobbs.com     — 库街区官方 Wiki 图鉴词条补充
 *
 * 用法：
 *   node fetch-wuwa.mjs character "<角色名>" [--out <目录>] [--aliases "化名1,化名2"] [--no-kuro]
 *   node fetch-wuwa.mjs story "<任务名或关键词>" [--out <目录>] [--no-kuro]
 *   node fetch-wuwa.mjs search "<关键词>"
 */

import fs from 'node:fs';
import path from 'node:path';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const DEFAULT_NANOKA_VER = '4.0.0+2';

const ELEMENT_MAP = {
  1: '冷凝',
  2: '热熔',
  3: '导电',
  4: '气动',
  5: '衍射',
  6: '湮灭',
};

const WEAPON_MAP = {
  1: '长刃',
  2: '迅刀',
  3: '佩枪',
  4: '臂铠',
  5: '音感仪',
};

function parseArgs(argv) {
  const cmd = argv[0];
  const target = argv[1];
  const opts = { out: '', aliases: [], noKuro: false, maxStories: 15 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) {
      opts.out = argv[++i];
    } else if (a === '--aliases' && argv[i + 1]) {
      opts.aliases = argv[++i].split(/[,，]/).map(s => s.trim()).filter(Boolean);
    } else if (a === '--no-kuro') {
      opts.noKuro = true;
    } else if (a === '--max-stories' && argv[i + 1]) {
      opts.maxStories = Math.max(1, Number(argv[++i]) || 15);
    }
  }
  return { cmd, target, opts };
}

function cleanGameText(raw) {
  return String(raw ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<te\b[^>]*>([\s\S]*?)<\/te>/gi, '$1')
    .replace(/<color\b[^>]*>([\s\S]*?)<\/color>/gi, '$1')
    .replace(/<\/?(?:i|b|u|span|font|size|p|div)[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\{PlayerName\}/g, '漂泊者')
    .replace(/\u200B|\uFEFF/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function safeFileName(name) {
  return String(name || 'unnamed').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 60);
}

async function fetchText(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: { 'User-Agent': UA, ...(options.headers || {}) },
      signal: controller.signal,
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, options = {}, timeoutMs = 25000) {
  const r = await fetchText(url, options, timeoutMs);
  if (!r.ok) return { ok: false, status: r.status, data: null, raw: r.text };
  try {
    return { ok: true, status: r.status, data: JSON.parse(r.text), raw: r.text };
  } catch (e) {
    return { ok: false, status: r.status, data: null, raw: r.text, error: String(e) };
  }
}

// ============================================================
// 1. Nanoka (ww.nanoka.cc / static.nanoka.cc)
// ============================================================

async function detectNanokaVersion() {
  try {
    const home = await fetchText('https://ww.nanoka.cc/');
    if (home.ok) {
      const m = home.text.match(/https:\/\/static\.nanoka\.cc\/ww\/([^/"'\s]+)\/character\.json/);
      if (m && m[1]) return m[1];
      const m2 = home.text.match(/https:\/\/static\.nanoka\.cc\/ww\/([^/"'\s]+)\//);
      if (m2 && m2[1]) return m2[1];
    }
  } catch (e) {
    console.warn(`[nanoka] 自动探测版本号失败，回退默认 ${DEFAULT_NANOKA_VER}: ${e.message}`);
  }
  return DEFAULT_NANOKA_VER;
}

function getDisplayName(entry) {
  if (!entry) return '';
  if (typeof entry.name === 'string') return entry.name;
  if (entry.name && typeof entry.name === 'object') {
    return entry.name.zh || entry.name['zh-Hans'] || entry.name.cn || entry.name.en || '';
  }
  return entry.zh || entry.en || '';
}

async function fetchNanokaCharList(ver) {
  for (const ep of ['zh/character.json', 'character.json']) {
    const r = await fetchJson(`https://static.nanoka.cc/ww/${ver}/${ep}`);
    if (r.ok && r.data) return { ver, list: r.data, endpoint: ep };
  }
  return { ver, list: null, endpoint: null };
}

function findNanokaCharacter(list, query) {
  if (!list || typeof list !== 'object') return [];
  const q = query.trim().toLowerCase();
  const exact = [];
  const partial = [];
  for (const [id, info] of Object.entries(list)) {
    const names = [];
    if (typeof info.name === 'string') names.push(info.name);
    else if (info.name && typeof info.name === 'object') names.push(...Object.values(info.name).filter(v => typeof v === 'string'));
    for (const k of ['zh', 'en', 'jp', 'ko', 'nick_name']) {
      if (typeof info[k] === 'string') names.push(info[k]);
    }
    const lowerNames = names.map(n => n.toLowerCase());
    if (lowerNames.includes(q)) exact.push({ id, name: getDisplayName(info), info });
    else if (lowerNames.some(n => n.includes(q))) partial.push({ id, name: getDisplayName(info), info });
  }
  return exact.length ? exact : partial;
}

async function fetchNanokaCharDetail(ver, id) {
  const url = `https://static.nanoka.cc/ww/${ver}/zh/character/${id}.json`;
  const r = await fetchJson(url);
  if (r.ok && r.data) return { url, data: r.data, raw: r.raw };
  return { url, data: null, raw: r.raw, status: r.status };
}

// ============================================================
// 2. Yakita (mc.yakitahome.com)
// ============================================================

async function searchYakitaDialogues(params) {
  const r = await fetchJson('https://mc.yakitahome.com/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: '',
      speakerQuery: '',
      stateKeyQuery: '',
      searchLang: 'zh-Hans',
      displayLangs: ['zh-Hans'],
      page: 1,
      pageSize: 100,
      searchMode: 'contains',
      dedupe: false,
      ...params,
    }),
  });
  return r;
}

function extractYakitaText(item) {
  if (!item) return '';
  if (item.c && typeof item.c === 'object') return item.c['zh-Hans'] || item.c.zh || '';
  if (typeof item.text === 'string') return item.text;
  if (item.texts && typeof item.texts === 'object') return item.texts['zh-Hans'] || item.texts.zh || '';
  if (item.content && typeof item.content === 'string') return item.content;
  if (item.langs && typeof item.langs === 'object') return item.langs['zh-Hans'] || item.langs.zh || '';
  return '';
}

function extractYakitaSpeaker(item) {
  if (!item) return '';
  if (typeof item.speaker === 'string') return item.speaker;
  if (item.speaker && typeof item.speaker === 'object') return item.speaker['zh-Hans'] || item.speaker.zh || '';
  if (typeof item.speakerName === 'string') return item.speakerName;
  if (item.speakers && typeof item.speakers === 'object') return item.speakers['zh-Hans'] || '';
  return '';
}

function speakerMatches(actualSpeaker, targetNames) {
  const s = cleanGameText(actualSpeaker).trim();
  if (!s) return false;
  for (const t of targetNames) {
    if (s === t) return true;
    // 兼容常见括号状态后缀，如「心（回忆）」「琳奈（通讯）」
    if (s.startsWith(t + '（') || s.startsWith(t + '(')) return true;
  }
  return false;
}

async function fetchAllYakitaLinesForSpeakers(targetNames) {
  const collected = [];
  const rawRecords = [];
  const seenRecordKeys = new Set();

  for (const sp of targetNames) {
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= 60) {
      const r = await searchYakitaDialogues({ speakerQuery: sp, page, pageSize: 100 });
      if (!r.ok || !r.data) {
        console.warn(`[yakita] 搜索说话人「${sp}」第 ${page} 页失败 (status=${r.status})`);
        break;
      }
      const items = r.data.results || r.data.items || r.data.data || [];
      const total = Number(r.data.total ?? items.length);
      totalPages = Math.max(1, Math.ceil(total / 100));

      for (const it of items) {
        const spk = extractYakitaSpeaker(it);
        if (!speakerMatches(spk, targetNames)) continue;
        const txt = cleanGameText(extractYakitaText(it));
        if (!txt) continue;
        const key = `${it.id ?? it.key ?? ''}|${txt}`;
        if (seenRecordKeys.has(key)) continue;
        seenRecordKeys.add(key);
        const verStr = typeof it.versionTag === 'string'
          ? it.versionTag
          : (it.versionTag?.firstSeen || it.version || '');
        rawRecords.push({
          speaker: spk,
          version: verStr,
          path: it.stateKey || it.path || it.questName || '',
          text: txt,
        });
        collected.push(txt);
      }

      if (items.length < 100) break;
      page++;
    }
  }
  return { lines: collected, records: rawRecords };
}

async function fetchYakitaFeixun(keywords) {
  try {
    const r = await fetchJson('https://mc.yakitahome.com/api/feixun');
    if (!r.ok || !r.data) return [];
    const arr = Array.isArray(r.data)
      ? r.data
      : (r.data.conversations || r.data.items || Object.values(r.data).find(Array.isArray) || []);
    return arr.filter(it => {
      const s = JSON.stringify(it);
      return keywords.some(k => s.includes(k));
    });
  } catch {
    return [];
  }
}

async function fetchYakitaInfoDocs(keywords, limit = 15) {
  try {
    const r = await fetchJson('https://mc.yakitahome.com/api/info');
    if (!r.ok || !r.data) return [];
    const arr = Array.isArray(r.data)
      ? r.data
      : (r.data.items || r.data.books || r.data.entries || Object.values(r.data).find(Array.isArray) || []);
    const matched = arr.filter(it => {
      const s = JSON.stringify(it);
      return keywords.some(k => s.includes(k));
    }).slice(0, limit);

    const details = [];
    for (const it of matched) {
      const id = it.id || it.infoId || it.key;
      if (!id) continue;
      const det = await fetchJson(`https://mc.yakitahome.com/api/info/detail?id=${encodeURIComponent(id)}`);
      if (det.ok && det.data) {
        const title = cleanGameText(det.data.title?.['zh-Hans'] || det.data.title?.zh || det.data.title || it.title || id);
        const body = cleanGameText(det.data.text?.['zh-Hans'] || det.data.text?.zh || det.data.text || '');
        if (body) details.push({ id, title, body });
      }
    }
    return details;
  } catch {
    return [];
  }
}

// ============================================================
// 3. KuroBBS Wiki (api.kurobbs.com)
// ============================================================

const KURO_HEADERS = {
  'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
  wiki_type: '9',
  source: 'h5',
  Origin: 'https://wiki.kurobbs.com',
  Referer: 'https://wiki.kurobbs.com/',
};

function parseKuroJsonSafe(rawText) {
  // 防止 64 位雪花 entryId/id 在 JS Number 解析时丢精度
  const fixed = rawText.replace(/"(id|entryId)":(\d{15,})/g, '"$1":"$2"');
  return JSON.parse(fixed);
}

async function searchKuroWiki(keyword, limit = 10) {
  try {
    const r = await fetchText('https://api.kurobbs.com/wiki/core/catalogue/item/search', {
      method: 'POST',
      headers: KURO_HEADERS,
      body: `keyword=${encodeURIComponent(keyword)}&page=1&limit=${limit}`,
    });
    if (!r.ok) return [];
    const data = parseKuroJsonSafe(r.text);
    const records = data?.data?.results?.records || [];
    return records.map(rec => ({
      id: String(rec.id || ''),
      entryId: String(rec.entryId || rec.id || ''),
      name: rec.name || '',
      catalogueName: rec.catalogueName || '',
    }));
  } catch (e) {
    console.warn(`[kurobbs] 搜索「${keyword}」失败: ${e.message}`);
    return [];
  }
}

async function fetchKuroEntryDetail(entryId) {
  try {
    const r = await fetchText('https://api.kurobbs.com/wiki/core/catalogue/item/getEntryDetail', {
      method: 'POST',
      headers: KURO_HEADERS,
      body: `id=${encodeURIComponent(entryId)}`,
    });
    if (!r.ok) return null;
    const data = parseKuroJsonSafe(r.text);
    const content = data?.data?.content;
    if (!content) return null;

    const lines = [];
    const imgUrls = new Set();
    const storyMap = content.story || {};
    const collectImgs = (html) => {
      for (const m of String(html || '').matchAll(/https?:\/\/[^\s"'<>]+\.(?:png|jpg|jpeg|webp)/gi)) {
        imgUrls.add(m[0]);
      }
    };

    for (const mod of (content.modules || [])) {
      const mTitle = cleanGameText(mod.title || '');
      if (mTitle) lines.push(`### ${mTitle}`);
      for (const comp of (mod.components || [])) {
        if (comp.title) lines.push(`#### ${cleanGameText(comp.title)}`);
        if (comp.content) {
          collectImgs(comp.content);
          const txt = cleanGameText(comp.content);
          if (txt) lines.push(txt);
        }
        if (Array.isArray(comp.tabs)) {
          for (const tab of comp.tabs) {
            if (tab.title) lines.push(`##### ${cleanGameText(tab.title)}`);
            if (tab.content) {
              collectImgs(tab.content);
              const txt = cleanGameText(tab.content);
              if (txt) lines.push(txt);
            }
          }
        }
        if (comp.idx && storyMap[comp.idx]) {
          const rawNodes = storyMap[comp.idx]?.flow?.raw || [];
          for (const nd of rawNodes) {
            if (nd.title) lines.push(`> [选项] ${cleanGameText(nd.title)}`);
            const body = cleanGameText(nd.content || '');
            if (body) lines.push(body);
          }
        }
      }
    }
    return {
      entryId,
      title: data?.data?.name || content.title || '',
      text: lines.join('\n\n'),
      images: [...imgUrls],
      raw: r.text,
    };
  } catch (e) {
    console.warn(`[kurobbs] 拉取词条 ${entryId} 失败: ${e.message}`);
    return null;
  }
}

// ============================================================
// Command 1: character
// ============================================================

async function runCharacter(charName, opts) {
  const outDir = path.resolve(opts.out || path.join('参考资料', safeFileName(charName)));
  const rawDir = path.join(outDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  console.log(`[1/4] 正在从鸣潮数据库 (ww.nanoka.cc) 检索「${charName}」...`);
  const ver = await detectNanokaVersion();
  const { list } = await fetchNanokaCharList(ver);
  const matches = findNanokaCharacter(list, charName);

  let nanokaDetail = null;
  let canonicalName = charName;

  if (matches.length > 0) {
    const chosen = matches[0];
    if (matches.length > 1) {
      console.log(`  匹配到 ${matches.length} 个条目，默认选用 #1: [${chosen.id}] ${chosen.name}`);
    } else {
      console.log(`  命中角色: [${chosen.id}] ${chosen.name} (数据版本 ${ver})`);
    }
    const det = await fetchNanokaCharDetail(ver, chosen.id);
    if (det.data) {
      nanokaDetail = det.data;
      canonicalName = cleanGameText(det.data.name || chosen.name || charName);
      fs.writeFileSync(path.join(rawDir, `nanoka_${chosen.id}.json`), det.raw, 'utf8');
    } else {
      console.warn(`  [nanoka] 拉取详情失败: ${det.url} (status=${det.status})`);
    }
  } else {
    console.warn(`  [nanoka] 未在 ${ver} 角色列表中找到「${charName}」（可能是 NPC 或尚未入池），继续从瑝览类书与库街区抓取。`);
  }

  const speakerTargets = [...new Set([canonicalName, charName, ...opts.aliases].filter(Boolean))];

  console.log(`[2/4] 正在从瑝览类书 (mc.yakitahome.com) 拉取全部剧情台词（说话人: ${speakerTargets.join(' / ')}）...`);
  const yakitaRes = await fetchAllYakitaLinesForSpeakers(speakerTargets);
  fs.writeFileSync(path.join(rawDir, 'yakita_dialogues.json'), JSON.stringify(yakitaRes.records, null, 2), 'utf8');
  console.log(`  瑝览类书剧情台词: ${yakitaRes.lines.length} 条`);

  const feixunMatches = await fetchYakitaFeixun([canonicalName, charName]);
  if (feixunMatches.length) {
    fs.writeFileSync(path.join(rawDir, 'yakita_feixun.json'), JSON.stringify(feixunMatches, null, 2), 'utf8');
    console.log(`  瑝览类书飞讯命中: ${feixunMatches.length} 条`);
  }

  const infoDocs = await fetchYakitaInfoDocs([canonicalName, charName], 10);
  if (infoDocs.length) {
    fs.writeFileSync(path.join(rawDir, 'yakita_info.json'), JSON.stringify(infoDocs, null, 2), 'utf8');
    console.log(`  瑝览类书关联文献: ${infoDocs.length} 篇`);
  }

  let kuroDetail = null;
  if (!opts.noKuro) {
    console.log(`[3/4] 正在从库街区官方 Wiki (wiki.kurobbs.com) 检索补充资料...`);
    const kMatches = await searchKuroWiki(canonicalName, 8);
    const exactK = kMatches.find(m => m.name === canonicalName) || kMatches[0];
    if (exactK) {
      console.log(`  库街区命中: [${exactK.entryId}] ${exactK.name}`);
      kuroDetail = await fetchKuroEntryDetail(exactK.entryId);
      if (kuroDetail) {
        fs.writeFileSync(path.join(rawDir, `kuro_${exactK.entryId}.json`), kuroDetail.raw, 'utf8');
      }
    } else {
      console.log('  库街区未搜到对应词条，跳过。');
    }
  } else {
    console.log('[3/4] 已按参数跳过库街区采集。');
  }

  console.log('[4/4] 正在整理官方档案与完整干净语料库...');
  const archiveLines = [`# ${canonicalName} 官方资料汇总`, '', `> 自动采集自鸣潮核准数据源（nanoka ${ver} / 瑝览类书 / 库街区 Wiki），供整理世界书条目使用。`, ''];
  const voiceCorpusLines = [];

  if (nanokaDetail) {
    const ci = nanokaDetail.chara_info || {};
    const elem = ELEMENT_MAP[nanokaDetail.element] || nanokaDetail.element || '';
    const weap = WEAPON_MAP[nanokaDetail.weapon] || nanokaDetail.weapon || '';
    archiveLines.push('## 一、基础档案（nanoka.cc）', '');
    archiveLines.push(`- 姓名：${canonicalName}`);
    if (nanokaDetail.nick_name) archiveLines.push(`- 称号/别称：${cleanGameText(nanokaDetail.nick_name)}`);
    if (ci.sex) archiveLines.push(`- 性别：${cleanGameText(ci.sex)}`);
    if (ci.birth) archiveLines.push(`- 生日：${cleanGameText(ci.birth)}`);
    if (ci.country) archiveLines.push(`- 国家/地区：${cleanGameText(ci.country)}`);
    if (ci.influence) archiveLines.push(`- 势力/归属：${cleanGameText(ci.influence)}`);
    if (elem) archiveLines.push(`- 属性：${elem}`);
    if (weap) archiveLines.push(`- 武器类型：${weap}`);
    if (nanokaDetail.background_stand) archiveLines.push(`- 立绘资源路径：${nanokaDetail.background_stand}`);
    if (ci.info) archiveLines.push('', '### 角色简介', '', cleanGameText(ci.info));
    if (ci.talent_name || ci.talent_doc) {
      archiveLines.push('', `### 异能力报告（${cleanGameText(ci.talent_name || '')}）`, '', cleanGameText(ci.talent_doc || ''));
    }
    if (ci.talent_certification) {
      archiveLines.push('', '### 超频诊断报告', '', cleanGameText(ci.talent_certification));
    }

    if (Array.isArray(nanokaDetail.stories) && nanokaDetail.stories.length) {
      archiveLines.push('', '## 二、角色故事', '');
      for (const st of nanokaDetail.stories) {
        archiveLines.push(`### ${cleanGameText(st.title || '')}`, '', cleanGameText(st.content || ''), '');
      }
    }

    if (Array.isArray(nanokaDetail.goods) && nanokaDetail.goods.length) {
      archiveLines.push('## 三、珍贵之物', '');
      for (const g of nanokaDetail.goods) {
        archiveLines.push(`### ${cleanGameText(g.title || g.name || '')}`, '', cleanGameText(g.content || g.desc || ''), '');
      }
    }

    if (nanokaDetail.special_cook && nanokaDetail.special_cook.name) {
      archiveLines.push('## 四、特色料理', '');
      archiveLines.push(`- ${cleanGameText(nanokaDetail.special_cook.name)}：${cleanGameText(nanokaDetail.special_cook.desc || '')}`, '');
    }

    if (Array.isArray(nanokaDetail.voices) && nanokaDetail.voices.length) {
      archiveLines.push('## 五、官方语音台词（附分类标题）', '');
      for (const v of nanokaDetail.voices) {
        const title = cleanGameText(v.title || '');
        const content = cleanGameText(v.content || '');
        if (!content) continue;
        const typeLabel = v.type === 2 ? '战斗' : '日常/档案';
        archiveLines.push(`- [${typeLabel}｜${title}] ${content}`);
        voiceCorpusLines.push(content);
      }
      archiveLines.push('');
    }
  }

  if (infoDocs.length) {
    archiveLines.push('## 六、游戏内关联文献（瑝览类书）', '');
    for (const d of infoDocs) {
      archiveLines.push(`### ${d.title} (ID: ${d.id})`, '', d.body, '');
    }
  }

  if (kuroDetail && kuroDetail.text) {
    archiveLines.push('## 七、库街区官方 Wiki 补充', '');
    if (kuroDetail.images.length) {
      archiveLines.push('### 官方词条图片链接（用于看图核对外貌）', '');
      for (const img of kuroDetail.images.slice(0, 12)) archiveLines.push(`- ${img}`);
      archiveLines.push('');
    }
    archiveLines.push(kuroDetail.text.slice(0, 20000), '');
  }

  const archivePath = path.join(outDir, `${safeFileName(canonicalName)}_官方档案.md`);
  fs.writeFileSync(archivePath, archiveLines.join('\n'), 'utf8');

  // 合成完整干净语料库：全量保留不抽样，仅对完全相同句子做精准去重，零元数据、零说话人前缀
  const PLACEHOLDER_RE = /^[（(]?(?:语气词|笑声|叹气|喘息|无文本|无)[）)]?$/;
  const seen = new Set();
  const cleanCorpus = [];
  for (const line of [...voiceCorpusLines, ...yakitaRes.lines]) {
    const norm = line.replace(/\s+/g, ' ').trim();
    if (!norm || PLACEHOLDER_RE.test(norm) || seen.has(norm)) continue;
    seen.add(norm);
    cleanCorpus.push(line.trim());
  }

  const corpusPath = path.join(outDir, `${safeFileName(canonicalName)}_语料库.md`);
  fs.writeFileSync(corpusPath, cleanCorpus.join('\n\n') + '\n', 'utf8');

  const totalChars = cleanCorpus.join('').length;
  console.log('\n=== 采集完成 ===');
  console.log(`官方档案: ${archivePath}`);
  console.log(`干净语料: ${corpusPath}`);
  console.log(`语料统计: 官方语音 ${voiceCorpusLines.length} 条 + 剧情台词 ${yakitaRes.lines.length} 条 → 精准去重后 ${cleanCorpus.length} 条（约 ${totalChars} 字，全量未抽样）`);
}

// ============================================================
// Command 2: story
// ============================================================

async function runStory(keyword, opts) {
  const outDir = path.resolve(opts.out || path.join('参考资料', safeFileName(keyword)));
  const rawDir = path.join(outDir, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  console.log(`[1/3] 正在检索瑝览类书剧情清单：「${keyword}」...`);
  const mRes = await fetchJson('https://mc.yakitahome.com/api/story-archive/manifest');
  if (!mRes.ok || !mRes.data) {
    console.error(`[yakita] 无法获取 story-archive manifest (status=${mRes.status})`);
    process.exit(1);
  }
  const matched = [];
  const types = mRes.data.storyTypes || [];
  const collectItems = (st) => {
    const out = [];
    if (Array.isArray(st.groups)) {
      for (const g of st.groups) {
        for (const s of (g.stories || g.items || g.quests || [])) {
          out.push({ type: st.typeDescription || st.name || g.group || '', item: s });
        }
      }
    }
    for (const s of (st.stories || st.items || st.quests || [])) {
      out.push({ type: st.typeDescription || st.name || st.id || '', item: s });
    }
    return out;
  };
  for (const st of types) {
    for (const { type, item } of collectItems(st)) {
      const s = JSON.stringify(item);
      if (s.includes(keyword)) {
        matched.push({
          type,
          id: item.id,
          name: cleanGameText(item.name || item.title || item.names?.['zh-Hans'] || item.id),
          desc: cleanGameText(item.questDesc || item.desc || ''),
        });
      }
    }
  }
  console.log(`  命中任务 ${matched.length} 个（最多下载前 ${opts.maxStories} 个）`);
  const scriptOut = [];
  for (const m of matched.slice(0, opts.maxStories)) {
    const det = await fetchJson(`https://mc.yakitahome.com/api/story-archive/detail/${encodeURIComponent(m.id)}`);
    if (!det.ok || !det.data) continue;
    fs.writeFileSync(path.join(rawDir, `yakita_story_${m.id}.json`), det.raw, 'utf8');
    const d = det.data;
    scriptOut.push('====================================================================');
    scriptOut.push(`任务：${cleanGameText(d.name || m.name)} (id=${m.id}, version=${d.versionTag || ''})`);
    if (d.questDesc || d.description) scriptOut.push(`简介：${cleanGameText(d.questDesc || d.description)}`);
    scriptOut.push('====================================================================');

    const chs = d.displayChapters || d.chapters || [];
    chs.forEach((ch, idx) => {
      const title = cleanGameText(ch.title || ch.titles?.['zh-Hans'] || `段落 ${idx + 1}`);
      const dlgs = ch.dialogues || [];
      if (!dlgs.length && !title) return;
      scriptOut.push(`\n--- [${idx + 1}] ${title} ---`);
      for (const dlg of dlgs) {
        const spk = cleanGameText(dlg.speaker || dlg.speakerName || '');
        const txt = cleanGameText(dlg.text || dlg.content || dlg.texts?.['zh-Hans'] || '').replace(/\n+/g, ' / ');
        if (spk || txt) scriptOut.push(`${spk ? spk + '：' : ''}${txt}`);
        for (const opt of (dlg.options || [])) {
          const ot = cleanGameText(opt.text || opt.content || opt.texts?.['zh-Hans'] || '');
          if (ot) scriptOut.push(`  [选项] ${ot}`);
        }
      }
    });

    if (Array.isArray(d.orphanLandingSupplements) && d.orphanLandingSupplements.length) {
      scriptOut.push('\n--- [补充对话段落] ---');
      for (const o of d.orphanLandingSupplements) {
        for (const dlg of (o.dialogues || [])) {
          const spk = cleanGameText(dlg.speaker || dlg.speakerName || '');
          const txt = cleanGameText(dlg.text || dlg.content || '').replace(/\n+/g, ' / ');
          if (spk || txt) scriptOut.push(`${spk ? spk + '：' : ''}${txt}`);
        }
      }
    }
    scriptOut.push('');
  }

  console.log('[2/3] 正在检索关联文献与库街区 Wiki...');
  const infoDocs = await fetchYakitaInfoDocs([keyword], 10);
  if (infoDocs.length) {
    const infoPath = path.join(outDir, `${safeFileName(keyword)}_关联文献.md`);
    const infoTxt = infoDocs.map(d => `## ${d.title} (ID: ${d.id})\n\n${d.body}`).join('\n\n---\n\n');
    fs.writeFileSync(infoPath, infoTxt, 'utf8');
    console.log(`  关联文献 ${infoDocs.length} 篇 → ${infoPath}`);
  }

  if (!opts.noKuro) {
    const kMatches = await searchKuroWiki(keyword, 5);
    for (const km of kMatches.slice(0, 2)) {
      const kd = await fetchKuroEntryDetail(km.entryId);
      if (kd && kd.text) {
        const kp = path.join(outDir, `kuro_${safeFileName(km.name)}.md`);
        fs.writeFileSync(kp, `# ${km.name}\n\n${kd.text}`, 'utf8');
        console.log(`  库街区词条 → ${kp}`);
      }
    }
  }

  console.log('[3/3] 正在写入剧情剧本汇总...');
  const scriptPath = path.join(outDir, `${safeFileName(keyword)}_剧情剧本.txt`);
  fs.writeFileSync(scriptPath, scriptOut.join('\n'), 'utf8');
  console.log(`剧情剧本已写入: ${scriptPath}（${scriptOut.length} 行）`);
}

// ============================================================
// Command 3: search
// ============================================================

async function runSearch(keyword) {
  console.log(`=== 跨三站检索：「${keyword}」 ===\n`);

  const ver = await detectNanokaVersion();
  const { list } = await fetchNanokaCharList(ver);
  const nMatches = findNanokaCharacter(list, keyword);
  console.log(`[1] Nanoka 角色列表 (${ver}): 命中 ${nMatches.length} 个`);
  for (const m of nMatches.slice(0, 10)) console.log(`  - [${m.id}] ${m.name}`);

  const yRes = await searchYakitaDialogues({ query: keyword, pageSize: 10 });
  const yItems = yRes.data?.results || yRes.data?.items || yRes.data?.data || [];
  console.log(`\n[2] 瑝览类书台词正文检索: 总计 ${yRes.data?.total ?? yItems.length} 条`);
  for (const it of yItems.slice(0, 5)) {
    console.log(`  - ${extractYakitaSpeaker(it) || '旁白'}：${cleanGameText(extractYakitaText(it)).slice(0, 80)}`);
  }

  const kMatches = await searchKuroWiki(keyword, 8);
  console.log(`\n[3] 库街区官方 Wiki: 命中 ${kMatches.length} 条`);
  for (const km of kMatches) console.log(`  - [${km.entryId}] ${km.name} (${km.catalogueName})`);
}

// ============================================================
// Entry
// ============================================================

const { cmd, target, opts } = parseArgs(process.argv.slice(2));
if (!cmd || !target || !['character', 'story', 'search'].includes(cmd)) {
  console.log(`用法：
  node fetch-wuwa.mjs character "<角色名>" [--out <目录>] [--aliases "化名1,化名2"] [--no-kuro]
  node fetch-wuwa.mjs story "<任务名或关键词>" [--out <目录>] [--max-stories 15] [--no-kuro]
  node fetch-wuwa.mjs search "<关键词>"`);
  process.exit(1);
}

if (cmd === 'character') await runCharacter(target, opts);
else if (cmd === 'story') await runStory(target, opts);
else if (cmd === 'search') await runSearch(target);
