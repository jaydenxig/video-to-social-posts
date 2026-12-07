// 核心业务层（Web 服务 server.mjs 与 AI 命令行 cli.mjs 共享同一事实源）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  RATIO_META,
  STYLE_PRESETS,
  getPresetById,
  pickPresetRefFile,
  buildCoverPrompt,
  detectLocalBrowser,
} from './presets.mjs';
import {
  loadEnv,
  loadStoredKeys,
  saveStoredKeys,
  maskKey,
  callOpenAICompatibleLLM,
  generateCoverByProvider,
  transcribeViaCloudWhisper,
  resolveWhisperEndpoint,
} from './providers.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CFG_PATH = path.join(REPO_ROOT, 'config.default.json');
const LOCAL_CFG_PATH = path.join(REPO_ROOT, 'config.local.json');
const PRESETS_DIR = path.join(REPO_ROOT, 'presets');
const RULES_DIR = path.join(REPO_ROOT, 'rules');
const SCRIPTS_DIR = path.join(REPO_ROOT, 'scripts');
const BIN_DIR = path.join(REPO_ROOT, 'bin');

export const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.webm'];
export const IMG_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
export const DOC_EXT = ['.md', '.txt', '.srt'];
export const ext = (f) => path.extname(String(f || '')).toLowerCase();
export const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

export function expandPath(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  if (s.startsWith('~/') || s === '~') return path.join(os.homedir(), s.slice(1));
  return path.isAbsolute(s) ? s : path.resolve(REPO_ROOT, s);
}

export function loadConfig() {
  const base = JSON.parse(fs.readFileSync(DEFAULT_CFG_PATH, 'utf8'));
  let local = {};
  if (exists(LOCAL_CFG_PATH)) {
    try { local = JSON.parse(fs.readFileSync(LOCAL_CFG_PATH, 'utf8')); } catch {}
  }
  return { ...base, ...local };
}

export function saveLocalConfig(patch) {
  let local = {};
  if (exists(LOCAL_CFG_PATH)) {
    try { local = JSON.parse(fs.readFileSync(LOCAL_CFG_PATH, 'utf8')); } catch {}
  }
  const merged = { ...local, ...patch };
  fs.writeFileSync(LOCAL_CFG_PATH, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  return loadConfig();
}

export function getPaths(cfg = loadConfig()) {
  const ws = expandPath(cfg.workspaceDir || './workspace');
  const lib = path.join(ws, '作品库');
  const inbox = path.join(ws, '0_待发布');
  const portraits = path.join(ws, '0_常驻头像库');
  const customRefs = path.join(ws, '0_自定义参考封面');
  for (const d of [ws, lib, inbox, portraits, customRefs]) fs.mkdirSync(d, { recursive: true });
  return {
    ws,
    lib,
    inbox,
    portraits,
    customRefs,
    downloads: cfg.exportToDownloads ? expandPath(cfg.downloadsDir || '~/Downloads') : '',
    extraArchive: cfg.extraArchiveDir ? expandPath(cfg.extraArchiveDir) : '',
  };
}

// Mac 上双击启动时 PATH 里常常没有 Homebrew 目录，这里补上；Windows 的分隔符是分号，不动它
const childEnv = (extra = {}) => (process.platform === 'win32'
  ? { ...process.env, ...extra }
  : { ...process.env, PATH: ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH || ''].join(path.delimiter), ...extra });

// ffmpeg / ffprobe 是抽帧、读时长、裁封面都要用的硬依赖。只缓存「找到了」，
// 这样用户中途装好 ffmpeg 不用重启发布台。
const toolFound = new Set();
export function hasTool(cmd) {
  if (toolFound.has(cmd)) return true;
  const r = spawnSync(cmd, ['-version'], { env: childEnv(), stdio: 'ignore', timeout: 10000 });
  if (r.status === 0) toolFound.add(cmd);
  return toolFound.has(cmd);
}
export function ffmpegMissingMessage() {
  const how = process.platform === 'win32'
    ? '在「命令提示符」里运行：winget install Gyan.FFmpeg，装完关掉发布台窗口重新双击 start.bat'
    : process.platform === 'darwin'
      ? '在「终端」里运行：brew install ffmpeg（提示找不到 brew 的话，先到 https://brew.sh 装 Homebrew），装完再试一次即可'
      : '用系统的包管理器安装，例如：sudo apt install ffmpeg';
  return `没找到 ffmpeg（抽帧、读视频时长、裁封面都要用它）。安装方法：${how}`;
}

export function runCmd(cmd, args, opts = {}) {
  if ((cmd === 'ffmpeg' || cmd === 'ffprobe') && !hasTool(cmd)) return Promise.reject(new Error(ffmpegMissingMessage()));
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts, env: childEnv(opts.env || {}) });
    let out = '', err = '';
    p.stdout?.on('data', (d) => (out += d));
    p.stderr?.on('data', (d) => (err += d));
    p.on('error', (e) => resolve({ code: -1, out, err: String(e) }));
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const sanitize = (s) => String(s || '').replace(/[\/\\:*?"<>|\n\r\t]/g, '').replace(/\s+/g, '').slice(0, 28);
export const cleanTag = (t) => String(t || '').replace(/[#＃\s]/g, '');

// ---------- 规则与账号设定读写 ----------
export const loadPlatforms = () => JSON.parse(fs.readFileSync(path.join(RULES_DIR, 'platforms.json'), 'utf8'));
export function loadAccount() {
  const localAcc = path.join(getPaths().ws, '账号设定.md');
  if (exists(localAcc)) return fs.readFileSync(localAcc, 'utf8').trim();
  return fs.readFileSync(path.join(RULES_DIR, 'account.md'), 'utf8').trim();
}
export function saveAccount(text) {
  const localAcc = path.join(getPaths().ws, '账号设定.md');
  fs.writeFileSync(localAcc, String(text || '').trim() + '\n', 'utf8');
}
export const loadCoverCopyRules = () => {
  try { return fs.readFileSync(path.join(RULES_DIR, 'cover-copy-rules.md'), 'utf8').trim(); } catch { return ''; }
};

export function listSavedPortraits() {
  const { portraits } = getPaths();
  try {
    return fs.readdirSync(portraits).filter((f) => IMG_EXT.includes(ext(f)) && !f.startsWith('.')).sort();
  } catch { return []; }
}

export function listCustomRefs() {
  const { customRefs } = getPaths();
  try {
    return fs.readdirSync(customRefs).filter((f) => IMG_EXT.includes(ext(f)) && !f.startsWith('.')).sort();
  } catch { return []; }
}

// 不靠 ffprobe 直接读图片宽高（PNG / JPEG / WebP），用来判断样板是竖版还是横版
export function imageDimsSync(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 1024 * 1024));
    fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch {}
  return { w: 0, h: 0 };
}

export function customRefInfo() {
  const { customRefs } = getPaths();
  return listCustomRefs().map((file) => {
    const { w, h } = imageDimsSync(path.join(customRefs, file));
    return { file, w, h, horiz: w && h ? w > h : /横|16|4比3|wide/i.test(file) };
  });
}

export function saveCustomRef(rawName, buf) {
  const name = path.basename(String(rawName || '样板.jpg'));
  const e = ext(name);
  if (!IMG_EXT.includes(e)) throw new Error('样板请上传 jpg / png / webp 图片');
  const { customRefs } = getPaths();
  fs.mkdirSync(customRefs, { recursive: true });
  const file = `${sanitize(path.basename(name, e)) || '样板'}_${Date.now().toString().slice(-5)}${e}`;
  fs.writeFileSync(path.join(customRefs, file), buf);
  return file;
}

export function deleteCustomRef(file) {
  const name = path.basename(String(file || ''));
  if (!listCustomRefs().includes(name)) throw new Error('没找到这张样板');
  fs.rmSync(path.join(getPaths().customRefs, name), { force: true });
}

export const CUSTOM_REFS_MISSING = '选了「★ 我的样板」，但还没上传样板图：在作品页「二、封面风格」里选中它，再把你自己的封面拖进去上传（命令行 / AI Agent 可以直接把图片放进 workspace/0_自定义参考封面）';

// ---------- 代表作（写文案时参考的高点击标题）：网页里一行一条，存成 workspace/代表作.json ----------
const seedFile = () => path.join(getPaths().ws, '代表作.json');
const seedCell = (v) => String(v ?? '').replace(/[|｜\r\n]+/g, ' ').trim();
export function loadSeedText() {
  const f = seedFile();
  if (!exists(f)) return { text: '', error: '' };
  try {
    const arr = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!Array.isArray(arr)) throw new Error('最外层不是 [ ] 列表');
    const text = arr.filter((x) => x && x.title).map((x) => {
      const parts = [seedCell(x.title), seedCell(x.cover), seedCell(x.note)];
      while (parts.length > 1 && !parts.at(-1)) parts.pop();
      return parts.join(' ｜ ');
    }).join('\n');
    return { text, error: '' };
  } catch (e) {
    return { text: '', error: `workspace/代表作.json 格式有误（${e.message}），这里先不显示。在这里重新填写并保存会覆盖它` };
  }
}
export function saveSeedText(text) {
  const f = seedFile();
  let old = [];
  try { old = JSON.parse(fs.readFileSync(f, 'utf8')); if (!Array.isArray(old)) old = []; } catch {}
  // 标题没变的条目保留文件里原有的日期、分类、话题等字段
  const byTitle = new Map(old.filter((x) => x && x.title).map((x) => [seedCell(x.title), x]));
  const arr = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const parts = l.split(/\s*[|｜]\s*/);
    const title = parts[0];
    const prev = byTitle.get(title) || {};
    return { ...prev, title, cover: parts.length > 1 ? parts[1] : (prev.cover || ''), note: parts.length > 2 ? parts.slice(2).join(' ') : (prev.note || '') };
  }).filter((x) => x.title);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(arr, null, 2) + '\n', 'utf8');
  return arr.length;
}

// ---------- 作品文件夹管理 ----------
// 作品文件夹写完文案后会按作品名改名。改名记录存到 作品库/.改名记录.json，
// 这样命令行 / AI Agent 下一条命令拿旧的 epId 也能找到这一期（以前只记在内存里，换个进程就丢了）
const aliases = new Map();
const aliasFile = () => path.join(getPaths().lib, '.改名记录.json');
let diskAliasCache = { mtime: -1, map: {} };
function diskAliases() {
  try {
    const st = fs.statSync(aliasFile());
    if (st.mtimeMs !== diskAliasCache.mtime) {
      diskAliasCache = { mtime: st.mtimeMs, map: JSON.parse(fs.readFileSync(aliasFile(), 'utf8')) || {} };
    }
  } catch { diskAliasCache = { mtime: -1, map: {} }; }
  return diskAliasCache.map;
}
function rememberAlias(from, to) {
  aliases.set(from, to);
  aliases.delete(to);
  const map = { ...diskAliases() };
  map[from] = to;
  delete map[to]; // 改回旧名时去掉反向记录，避免绕圈
  for (const [k, v] of Object.entries(map)) if (v === from) map[k] = to; // 压平 A→B→C 为 A→C
  try {
    fs.writeFileSync(aliasFile(), JSON.stringify(map, null, 2), 'utf8');
    diskAliasCache = { mtime: fs.statSync(aliasFile()).mtimeMs, map };
  } catch {}
}
export function resolveId(id) {
  if (!id) return id;
  const { lib } = getPaths();
  let cur = id;
  for (let n = 0; n < 10; n++) {
    if (exists(path.join(lib, cur, '信息.json'))) return cur; // 真实存在的文件夹优先
    const next = aliases.get(cur) || diskAliases()[cur];
    if (!next || next === cur) break;
    cur = next;
  }
  return cur;
}
export function epDir(id) {
  const rid = resolveId(id);
  if (!rid || rid.includes('/') || rid.includes('..') || rid.startsWith('0_') || rid.startsWith('.')) {
    throw new Error(`无效的作品 ID：${id}`);
  }
  const d = path.join(getPaths().lib, rid);
  if (!exists(path.join(d, '信息.json'))) throw new Error(`找不到这一期：${rid}`);
  return d;
}
export const readInfo = (id) => JSON.parse(fs.readFileSync(path.join(epDir(id), '信息.json'), 'utf8'));
export function writeInfo(id, info) {
  const rid = resolveId(id);
  const d = path.join(getPaths().lib, rid);
  fs.writeFileSync(path.join(d, '信息.json'), JSON.stringify(info, null, 2), 'utf8');
  try { fs.writeFileSync(path.join(d, '发布.html'), renderStaticPublishPage(info), 'utf8'); } catch {}
}
export function listIds() {
  const { lib } = getPaths();
  try {
    return fs.readdirSync(lib)
      .filter((f) => !f.startsWith('0_') && !f.startsWith('.') && exists(path.join(lib, f, '信息.json')))
      .sort()
      .reverse();
  } catch { return []; }
}

export const folderName = (info) => `${info.date}_${info.ep ? `第${info.ep}期_` : ''}${info.name || '待起名'}`;
export const archiveSubName = (info) => `${info.ep ? `第${info.ep}期_` : `${info.date}_`}${info.name || '待起名'}`;

function uniqueFolder(name, selfId) {
  const { lib } = getPaths();
  let n = name, i = 2;
  while (exists(path.join(lib, n)) && n !== selfId) n = `${name}-${i++}`;
  return n;
}

export function renameEp(id0, info) {
  const id = resolveId(id0);
  const { lib, extraArchive } = getPaths();
  const prevInfo = (() => { try { return readInfo(id); } catch { return null; } })();
  const target = uniqueFolder(folderName(info), id);
  if (target !== id) {
    fs.renameSync(path.join(lib, id), path.join(lib, target));
    rememberAlias(id, target);
  }
  writeInfo(target, info);
  if (extraArchive && prevInfo) {
    try {
      const oldA = path.join(extraArchive, archiveSubName(prevInfo));
      const newA = path.join(extraArchive, archiveSubName(info));
      if (oldA !== newA && exists(oldA) && !exists(newA)) fs.renameSync(oldA, newA);
    } catch {}
  }
  return target;
}

// ---------- 期数推断 ----------
const CN = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnNum(s) {
  if (/^\d+$/.test(s)) return +s;
  const m = s.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) return (m[1] ? CN[m[1]] : 1) * 10 + (m[2] ? CN[m[2]] : 0);
  return s.length === 1 && s in CN ? CN[s] : null;
}
export function epFromText(t) {
  const m = String(t || '').match(/第([0-9一二三四五六七八九十两]+)期/);
  return m ? cnNum(m[1]) : null;
}
export function guessEp(filename) {
  const fromName = epFromText(filename);
  if (fromName) return fromName;
  const done = listIds().map((id) => { try { return readInfo(id).ep || 0; } catch { return 0; } });
  const maxDone = Math.max(0, ...done);
  return maxDone ? maxDone + 1 : 1;
}

// ---------- 跨平台人脸检测器（macOS 自动按需编译 Swift Vision，其他系统自动降级清晰帧抽样） ----------
let facesBinChecked = false;
let facesBinAvailable = false;
async function ensureFacesBinary() {
  if (facesBinChecked) return facesBinAvailable;
  facesBinChecked = true;
  if (process.platform !== 'darwin') return false;
  fs.mkdirSync(BIN_DIR, { recursive: true });
  const binPath = path.join(BIN_DIR, 'faces');
  const srcPath = path.join(SCRIPTS_DIR, 'faces.swift');
  if (exists(binPath)) {
    const t = await runCmd(binPath, []);
    if (t.code === 0) { facesBinAvailable = true; return true; }
  }
  if (!exists(srcPath)) return false;
  const c = await runCmd('swiftc', ['-O', srcPath, '-o', binPath]);
  facesBinAvailable = c.code === 0 && exists(binPath);
  return facesBinAvailable;
}

async function grabFrame(video, t, out, small = false) {
  const args = ['-loglevel', 'error', '-ss', Math.max(0, t).toFixed(2), '-i', video, '-frames:v', '1'];
  if (small) args.push('-vf', 'scale=540:-2', '-q:v', '3');
  else args.push('-q:v', '2');
  args.push('-y', out);
  await runCmd('ffmpeg', args);
}

async function pool(items, concurrency, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}

// 生成带醒目 #1 ~ #8 编号角标的九宫格选图板（彻底解决 AI 对话驱动时无法直观挑头像的问题）
export async function buildCandidateContactSheet(id) {
  const d = epDir(id);
  const info = readInfo(id);
  const fd = path.join(d, '候选截图');
  const sheetPath = path.join(fd, '候选一览.jpg');
  const frames = (info.frames || []).filter((f) => exists(path.join(fd, f)));
  if (!frames.length) return '';

  const browser = detectLocalBrowser();
  if (browser) {
    const cards = frames.map((f, idx) => {
      const p = path.join(fd, f);
      const url = process.platform === 'win32' ? `file:///${p.replace(/\\/g, '/')}` : `file://${p}`;
      const isChosen = info.chosen === f;
      return `<div class="cell ${isChosen ? 'on' : ''}">
        <div class="num">#${idx + 1}</div>
        <div class="pic" style="background-image:url('${url}')"></div>
        <div class="cap">${f.replace(/\.[^.]+$/, '')}</div>
      </div>`;
    }).join('');
    const cols = Math.min(4, Math.max(2, Math.ceil(frames.length / 2)));
    const rows = Math.ceil(frames.length / cols);
    const W = cols * 340 + 64, H = rows * 440 + 130;
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{width:${W}px;height:${H}px;background:#10131c;color:#f8fafc;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden}
      .wrap{padding:26px 32px;height:100%;display:flex;flex-direction:column;gap:18px}
      .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,.12);padding-bottom:12px}
      .hd h1{font-size:26px;font-weight:800}.hd span{font-size:16px;color:#94a3b8}
      .grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:18px;flex:1}
      .cell{position:relative;background:#1a1f2e;border:3px solid rgba(255,255,255,.14);border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
      .cell.on{border-color:#fde047;box-shadow:0 0 0 3px rgba(253,224,71,.35)}
      .num{position:absolute;top:10px;left:10px;background:#ffe600;color:#0b0d14;font-size:28px;font-weight:900;padding:4px 16px;border-radius:10px;box-shadow:0 6px 16px rgba(0,0,0,.6);z-index:2}
      .pic{flex:1;background:#090b10 center/contain no-repeat}
      .cap{padding:8px 12px;font-size:15px;font-weight:700;text-align:center;color:#cbd5e1;background:#131722}
    </style></head><body><div class="wrap">
      <div class="hd"><h1>候选出镜截图一览（回复编号 #1 ~ #${frames.length} 选择，或选「无需真人 / 常驻头像」）</h1><span>${info.ep ? `第 ${info.ep} 期` : info.date}</span></div>
      <div class="grid">${cards}</div>
    </div></body></html>`;
    const tmpHtml = path.join(os.tmpdir(), `vph_sheet_${Date.now()}.html`);
    const tmpPng = path.join(os.tmpdir(), `vph_sheet_${Date.now()}.png`);
    fs.writeFileSync(tmpHtml, html, 'utf8');
    try {
      const furl = process.platform === 'win32' ? `file:///${tmpHtml.replace(/\\/g, '/')}` : `file://${tmpHtml}`;
      await runCmd(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${W},${H}`, `--screenshot=${tmpPng}`, furl]);
      if (exists(tmpPng)) {
        await runCmd('ffmpeg', ['-loglevel', 'error', '-i', tmpPng, '-q:v', '3', '-y', sheetPath]);
      }
    } finally {
      fs.rmSync(tmpHtml, { force: true });
      fs.rmSync(tmpPng, { force: true });
    }
    if (exists(sheetPath)) return sheetPath;
  }

  // 无浏览器兜底：纯 ffmpeg tile 网格拼图
  const listArgs = [];
  frames.slice(0, 8).forEach((f) => listArgs.push('-i', path.join(fd, f)));
  const n = Math.min(8, frames.length);
  const scalePart = Array.from({ length: n }, (_, i) => `[${i}:v]scale=320:420:force_original_aspect_ratio=decrease,pad=340:440:(ow-iw)/2:(oh-ih)/2:color=#151924[v${i}]`).join(';');
  const inputs = Array.from({ length: n }, (_, i) => `[v${i}]`).join('');
  await runCmd('ffmpeg', ['-loglevel', 'error', ...listArgs, '-filter_complex', `${scalePart};${inputs}xstack=inputs=${n}:layout=0_0|w0_0|w0+w1_0|w0+w1+w2_0|0_h0|w0_h0|w0+w1_h0|w0+w1+w2_h0[out]`, '-map', '[out]', '-frames:v', '1', '-q:v', '3', '-y', sheetPath]);
  return exists(sheetPath) ? sheetPath : '';
}

export async function extractFrames(id0) {
  const id = resolveId(id0);
  const d = epDir(id);
  const info = readInfo(id);
  const video = path.join(d, info.video);
  const fd = path.join(d, '候选截图');
  const tmp = path.join(fd, '.tmp');
  fs.mkdirSync(tmp, { recursive: true });
  for (const f of fs.readdirSync(fd)) {
    if (IMG_EXT.includes(ext(f)) && !f.startsWith('自选')) fs.rmSync(path.join(fd, f), { force: true });
  }

  const N = 64, KEEP = 8, D = info.duration || 60;
  const times = Array.from({ length: N }, (_, i) => D * (0.02 + 0.96 * (i + 0.5) / N));
  const small = times.map((_, i) => path.join(tmp, `${i}.jpg`));
  await pool(times, 4, (t, i) => grabFrame(video, t, small[i], true));

  const hasVision = await ensureFacesBinary();
  const sc = new Map();
  if (hasVision) {
    const r = await runCmd(path.join(BIN_DIR, 'faces'), small.filter(exists));
    for (const line of r.out.split('\n')) {
      const [p, h, q] = line.split('\t');
      if (p) sc.set(p, { h: +h || 0, q: +q || 0 });
    }
  }

  const all = times.map((t, i) => ({
    t,
    ...(sc.get(small[i]) || { h: 0, q: 0 }),
    size: exists(small[i]) ? fs.statSync(small[i]).size : 0,
  }));
  const maxH = Math.max(0, ...all.map((x) => x.h));
  const big = all.filter((x) => x.h >= Math.max(0.09, maxH * 0.58)).sort((a, b) => b.q - a.q);
  const good = big.filter((x) => x.q >= (big[0]?.q || 0) * 0.78);
  const gap = Math.max(1.8, D / 55);
  const picks = [];
  for (const x of good.length >= 4 ? good : big) {
    if (picks.length < KEEP && picks.every((p) => Math.abs(p.t - x.t) >= gap)) picks.push(x);
  }

  let note = '';
  if (!picks.length) {
    note = hasVision
      ? '视频中未检测到明显正脸（若为纯录屏/动画，可直接切换为「无需真人出镜」或「使用常驻头像库」）。'
      : '当前环境使用清晰度均匀抽帧（也可在播放器拖到任意时刻自截，或直接选「无需真人出镜」）。';
    const buckets = Math.min(KEEP, 8);
    const per = Math.floor(N / buckets);
    for (let b = 0; b < buckets; b++) {
      const seg = all.slice(b * per, (b + 1) * per).sort((a, c) => c.size - a.size)[0];
      if (seg?.size) picks.push(seg);
    }
  }
  picks.sort((a, b) => a.t - b.t);
  const names = picks.map((x, i) => `${String(i + 1).padStart(2, '0')}_${mmss(x.t).replace(':', '分')}秒.jpg`);
  await pool(picks, 4, (x, i) => grabFrame(video, x.t, path.join(fd, names[i]), false));
  fs.rmSync(tmp, { recursive: true, force: true });

  const i2 = readInfo(id);
  i2.frames = [
    ...names.filter((n) => exists(path.join(fd, n))),
    ...(i2.frames || []).filter((f) => f.startsWith('自选') && exists(path.join(fd, f))),
  ];
  i2.framesNote = note;
  if (i2.portraitMode === 'frame' && !i2.frames.includes(i2.chosen)) i2.chosen = '';
  writeInfo(id, i2);
  await buildCandidateContactSheet(id);
  return readInfo(id);
}

// ---------- 三级自适应转写（1.已有SRT/文稿直读 -> 2.本机 whisper-cli -> 3.云端 Whisper API） ----------
function parseSrt(txt) {
  const out = [];
  for (const b of String(txt || '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const m = b.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->/);
    if (!m) continue;
    const lines = b.split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    const text = lines.slice(ti + 1).join('').trim();
    if (text) out.push({ t: +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000, text });
  }
  return out;
}

// whisper 模型路径：.env / 环境变量 WHISPER_MODEL 优先，默认 ~/.whisper-models/ggml-large-v3-turbo.bin
export function whisperModelPath() {
  const fromEnv = loadEnv(REPO_ROOT).WHISPER_MODEL;
  return fromEnv ? expandPath(fromEnv) : path.join(os.homedir(), '.whisper-models', 'ggml-large-v3-turbo.bin');
}

// 抽出压缩音频给云端转写：优先 mp3，个别 ffmpeg 没编进 mp3 编码器时退回 m4a
async function extractCompressedAudio(videoPath) {
  const base = path.join(os.tmpdir(), `vph_audio_${Date.now()}`);
  for (const [suffix, codec] of [['.mp3', 'libmp3lame'], ['.m4a', 'aac']]) {
    const out = base + suffix;
    await runCmd('ffmpeg', ['-loglevel', 'error', '-i', videoPath, '-vn', '-ar', '16000', '-ac', '1', '-c:a', codec, '-b:a', '32k', '-y', out]);
    if (exists(out) && fs.statSync(out).size > 0) return out;
    fs.rmSync(out, { force: true });
  }
  throw new Error('从视频里提取音频失败，请确认已安装 ffmpeg 且视频有声音');
}

export async function transcribeEp(id0) {
  const id = resolveId(id0);
  const cfg = loadConfig();
  const keys = loadStoredKeys(REPO_ROOT, cfg);
  const d = epDir(id);
  const info = readInfo(id);

  // 1. 优先使用随附的 .srt 字幕
  let srtFile = (info.docs || []).find((f) => ext(f) === '.srt' && exists(path.join(d, f)));
  // 若没附带 .srt，但附带了纯文本稿子 .txt / .md，也可直接转成文字稿（免装 whisper！）
  if (!srtFile) {
    const txtDoc = (info.docs || []).find((f) => ['.txt', '.md'].includes(ext(f)) && exists(path.join(d, f)));
    if (txtDoc) {
      const raw = fs.readFileSync(path.join(d, txtDoc), 'utf8').trim();
      if (raw) {
        fs.writeFileSync(path.join(d, '文字稿.txt'), `[00:00] ${raw.replace(/\n+/g, '\n')}\n`, 'utf8');
        return;
      }
    }
  }

  // 2. 尝试本机内置 scripts/transcribe.sh (whisper-cli，仅 macOS / Linux)
  let localWhisperNote = '';
  if (!srtFile && process.platform !== 'win32') {
    const scriptPath = path.join(SCRIPTS_DIR, 'transcribe.sh');
    const checkWhisper = await runCmd('which', ['whisper-cli']);
    const modelPath = whisperModelPath();
    if (checkWhisper.code === 0 && exists(scriptPath) && !exists(modelPath)) {
      // 装了 whisper-cli 却没下模型是新用户最常见的卡点：有云端 Key 就静默走云端，没有就给出下载命令
      localWhisperNote = `已安装 whisper-cli，但没找到模型文件 ${modelPath}。下载命令见 README「本地免费转写」一节。`;
    } else if (checkWhisper.code === 0 && exists(scriptPath)) {
      const r = await runCmd('bash', [scriptPath, path.join(d, info.video), path.join(d, '字幕_逐词')], { cwd: d, env: { WHISPER_MODEL: modelPath } });
      const made = path.join(d, '字幕_逐词_w.srt');
      if (exists(made)) {
        fs.renameSync(made, path.join(d, '字幕_逐词.srt'));
        srtFile = '字幕_逐词.srt';
      } else if (!keys.whisperApiKey) {
        throw new Error('本机 whisper-cli 转写失败：' + (r.err || r.out).slice(-220));
      }
    }
  }

  // 3. 尝试云端 Whisper API 兜底（上传压缩音频：32kbps 单声道约 0.24MB/分钟，25MB 上限约够 100 分钟）
  if (!srtFile && keys.whisperApiKey) {
    const audioPath = await extractCompressedAudio(path.join(d, info.video));
    try {
      const mb = fs.statSync(audioPath).size / 1e6;
      if (mb > 24.5) {
        throw new Error(`音频压缩后仍有 ${mb.toFixed(1)}MB，超过云端转写 25MB 上限（约 100 分钟）。请随视频附带 .srt 字幕，或改用本机 whisper 转写`);
      }
      const srtText = await transcribeViaCloudWhisper({ cfg, keys, audioPath, repoRoot: REPO_ROOT });
      if (srtText) {
        fs.writeFileSync(path.join(d, '字幕_逐词.srt'), srtText, 'utf8');
        srtFile = '字幕_逐词.srt';
      }
    } finally {
      fs.rmSync(audioPath, { force: true });
    }
  }

  if (!srtFile) {
    throw new Error(localWhisperNote || (process.platform === 'win32'
      ? '未找到可用转写方式：Windows 上请随视频一起拖入 .srt/.txt 字幕稿，或在「API 与账号设置」第 3 步填入云端转写 Key'
      : '未找到可用转写方式：请随视频一起拖入 .srt/.txt 字幕稿，或安装 whisper-cpp 并下载模型（见 README「本地免费转写」），或在「API 与账号设置」第 3 步填入云端转写 Key'));
  }

  const items = parseSrt(fs.readFileSync(path.join(d, srtFile), 'utf8'));
  if (!items.length) throw new Error('字幕或音频中未识别到有效人声内容');
  const lines = [];
  let start = items[0].t, buf = '';
  for (const it of items) {
    if (buf && it.t - start >= 10) {
      lines.push(`[${mmss(start)}] ${buf}`);
      start = it.t;
      buf = '';
    }
    buf += it.text;
  }
  if (buf) lines.push(`[${mmss(start)}] ${buf}`);
  fs.writeFileSync(path.join(d, '文字稿.txt'), lines.join('\n') + '\n', 'utf8');
}

// ---------- 导入视频与预处理 ----------
function copyOrMove(src, dst, move = false) {
  if (move) {
    try { fs.renameSync(src, dst); return; } catch {}
    fs.copyFileSync(src, dst);
    fs.unlinkSync(src);
  } else {
    fs.copyFileSync(src, dst);
  }
}

export async function intakeVideoFile({ videoPath, docPaths = [], moveSource = false, epOverride = null, portraitMode = null, styleId = null, consistencyMode = null, selectedPlatforms = null }) {
  if (!exists(videoPath)) throw new Error(`找不到视频文件：${videoPath}`);
  const cfg = loadConfig();
  const { lib } = getPaths(cfg);
  const origName = path.basename(videoPath);
  const ep = epOverride ?? guessEp(origName);
  const pMode = portraitMode || cfg.defaultPortraitMode || 'frame';
  const savedList = listSavedPortraits();
  const chosenInit = pMode === 'saved' ? (cfg.defaultSavedPortrait && savedList.includes(cfg.defaultSavedPortrait) ? cfg.defaultSavedPortrait : (savedList[0] || '')) : '';

  const info = {
    date: today(),
    ep,
    name: '',
    status: 'working',
    stage: '收到视频，准备读取规格与转写',
    error: '',
    original: origName,
    video: `成片${ext(origName) || '.mp4'}`,
    docs: [],
    frames: [],
    portraitMode: pMode,           // 'frame' | 'saved' | 'none'
    chosen: chosenInit,            // frame 文件名 或 saved 头像文件名
    styleId: styleId || cfg.defaultStyleId || 'burst_dark',
    consistencyMode: consistencyMode || cfg.defaultConsistency || 'consistent', // 'consistent' | 'varied'
    selectedPlatforms: Array.isArray(selectedPlatforms) && selectedPlatforms.length ? selectedPlatforms : (cfg.defaultPlatforms || ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili', 'youtube']),
    cover: { line1: '', line2: '', sub: '', badge: '', stickers: [], bottomTag: '', props: '' },
    chapters: [],
    platforms: {},
    covers: {},
    links: {},
    created: new Date().toISOString(),
  };

  const id = uniqueFolder(folderName(info));
  const d = path.join(lib, id);
  fs.mkdirSync(d, { recursive: true });
  copyOrMove(videoPath, path.join(d, info.video), moveSource);
  for (const dp of docPaths) {
    if (!dp || !exists(dp)) continue;
    const bn = path.basename(dp);
    copyOrMove(dp, path.join(d, bn), moveSource);
    info.docs.push(bn);
  }
  writeInfo(id, info);
  await preprocessEp(id);
  return resolveId(id);
}

export async function preprocessEp(id0) {
  const id = resolveId(id0);
  const setStage = (s) => { const i = readInfo(id); i.status = 'working'; i.stage = s; i.error = ''; writeInfo(id, i); };
  try {
    const d = epDir(id);
    let info = readInfo(id);
    if (!info.duration) {
      setStage('正在读取视频时长与分辨率');
      const r = await runCmd('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'format=duration:stream=width,height', '-of', 'json', path.join(d, info.video)]);
      const j = JSON.parse(r.out || '{}');
      info = readInfo(id);
      info.duration = +j.format?.duration || 0;
      info.width = j.streams?.[0]?.width;
      info.height = j.streams?.[0]?.height;
      if (!info.duration) throw new Error('无法读取该视频文件，可能未拷贝完或格式已损坏');
      writeInfo(id, info);
    }
    if (!exists(path.join(d, '文字稿.txt'))) {
      setStage('正在把视频语音转为带时间戳的文字稿');
      await transcribeEp(id);
    }
    if (!readInfo(id).frames?.length) {
      setStage('正在抽取候选人像帧并合成编号选图板');
      await extractFrames(id);
    }
    info = readInfo(id);
    info.status = 'ready';
    info.stage = '';
    writeInfo(id, info);
    buildMaterials(id);
  } catch (e) {
    const i = readInfo(id);
    i.status = 'error';
    i.error = String(e.message || e);
    writeInfo(id, i);
    throw e;
  }
}

export async function captureCustomFrame(id0, tSec) {
  const id = resolveId(id0);
  const d = epDir(id);
  const info = readInfo(id);
  const t = Math.max(0, Math.min(+tSec || 0, (info.duration || 1) - 0.1));
  const name = `自选_${mmss(t).replace(':', '分')}秒_${Math.round((t % 1) * 100)}.jpg`;
  fs.mkdirSync(path.join(d, '候选截图'), { recursive: true });
  await grabFrame(path.join(d, info.video), t, path.join(d, '候选截图', name), false);
  if (!exists(path.join(d, '候选截图', name))) throw new Error('截取指定时间帧失败');
  if (!info.frames.includes(name)) info.frames.push(name);
  info.portraitMode = 'frame';
  info.chosen = name;
  writeInfo(id, info);
  await buildCandidateContactSheet(id);
  buildMaterials(id);
  return readInfo(id);
}

export function saveFrameToPortraitLibrary(id0, frameName, customLabel = '') {
  const id = resolveId(id0);
  const d = epDir(id);
  const src = path.join(d, '候选截图', frameName);
  if (!exists(src)) throw new Error('找不到该候选截图');
  const { portraits } = getPaths();
  const base = sanitize(customLabel) || `常驻头像_${today()}_${frameName.replace(/\.[^.]+$/, '')}`;
  const fileName = `${base}${ext(frameName) || '.jpg'}`;
  fs.copyFileSync(src, path.join(portraits, fileName));
  return fileName;
}

// ---------- 获取当前生效的人像路径与多图参考列表 ----------
export function resolveActivePortraitPath(id0) {
  const id = resolveId(id0);
  const d = epDir(id);
  const info = readInfo(id);
  if (info.portraitMode === 'none') return '';
  if (info.portraitMode === 'saved') {
    const { portraits } = getPaths();
    if (info.chosen && exists(path.join(portraits, info.chosen))) return path.join(portraits, info.chosen);
    const first = listSavedPortraits()[0];
    return first ? path.join(portraits, first) : '';
  }
  // 'frame'
  if (info.chosen && exists(path.join(d, '候选截图', info.chosen))) return path.join(d, '候选截图', info.chosen);
  return '';
}

function findPreviousEpisodeCoverPath(excludeId, ratioKey) {
  const C = loadPlatforms().covers;
  const spec = C[ratioKey];
  if (!spec) return '';
  for (const eid of listIds()) {
    if (eid === excludeId) continue;
    try {
      const p = path.join(epDir(eid), '封面', spec.file);
      if (exists(p)) return p;
    } catch {}
  }
  return '';
}

// baseRef：本期已经先画好的基准封面原图（多尺寸一起出时用），有它就不再附上一期封面
export function buildRefImageListForRatio(id0, ratioKey, { baseRef = '' } = {}) {
  const id = resolveId(id0);
  const info = readInfo(id);
  const preset = getPresetById(info.styleId);
  const portraitPath = resolveActivePortraitPath(id);
  const refs = [];
  if (portraitPath) refs.push(portraitPath);

  // 选了「我的样板」才用用户上传的样板；竖版封面优先配竖版样板，横版配横版。
  // 「相似有变化」档位下，同方向有多张样板时按期轮换
  let customMissing = false;
  if (preset.isCustom) {
    const custom = customRefInfo();
    const { customRefs } = getPaths();
    if (custom.length) {
      const isH = Boolean(RATIO_META[ratioKey]?.isHoriz);
      const same = custom.filter((c) => c.horiz === isH);
      const pool = same.length ? same : custom;
      let idx = 0;
      if ((info.consistencyMode || 'consistent') === 'varied') {
        for (const ch of `${info.date}_${info.ep ?? ''}`) idx = (idx * 31 + ch.charCodeAt(0)) % 100003;
        idx %= pool.length;
      }
      refs.push(path.join(customRefs, pool[idx].file));
    } else {
      customMissing = true;
    }
  } else {
    const presetFile = pickPresetRefFile(preset, ratioKey, portraitPath ? info.portraitMode : 'none');
    if (presetFile && exists(path.join(PRESETS_DIR, presetFile))) {
      refs.push(path.join(PRESETS_DIR, presetFile));
    }
  }

  if (baseRef && exists(baseRef)) {
    refs.push(baseRef);
    return { refs, hasPortraitImage: Boolean(portraitPath), hasPrevEpisodeRef: false, hasBaseRef: true, customMissing };
  }

  // 若开启「保持高度一致」，自动附加作品库最近一期的同尺寸定稿封面作为系列锚点
  let hasPrevEpisodeRef = false;
  if ((info.consistencyMode || 'consistent') === 'consistent') {
    const prevCover = findPreviousEpisodeCoverPath(id, ratioKey);
    if (prevCover && !refs.includes(prevCover) && refs.length < 3) {
      refs.push(prevCover);
      hasPrevEpisodeRef = true;
    }
  }
  return { refs, hasPortraitImage: Boolean(portraitPath), hasPrevEpisodeRef, hasBaseRef: false, customMissing };
}

export function requiredCoverRatiosForPlatforms(selectedIds) {
  const P = loadPlatforms();
  const set = new Set();
  const active = Array.isArray(selectedIds) && selectedIds.length ? selectedIds : P.platforms.map((p) => p.id);
  for (const p of P.platforms) {
    if (active.includes(p.id)) (p.covers || []).forEach((k) => set.add(k));
  }
  return [...set];
}

// ---------- 文案与封面方案生成 ----------
function loadHistoryContext(excludeId) {
  const lines = [];
  const recent = [];
  for (const eid of listIds()) {
    if (eid === excludeId) continue;
    try {
      const i = readInfo(eid);
      if (!i.platforms || !Object.keys(i.platforms).length) continue;
      const c = i.cover || {};
      const dy = i.platforms.douyin || {};
      const allTags = [...new Set(Object.values(i.platforms).flatMap((p) => p.tags || []))].slice(0, 10);
      recent.push(
        `- [${i.date}${i.ep ? ` 第${i.ep}期` : ''}] ${i.name || ''}｜封面：${[c.line1, c.line2, c.sub].filter(Boolean).join(' / ')}` +
        (dy.title ? `｜标题示例：${dy.title}` : '') +
        (allTags.length ? `｜话题：${allTags.join('、')}` : '')
      );
      if (recent.length >= 6) break;
    } catch {}
  }
  if (recent.length) lines.push('【作品库近期已发布作品（延续一致口吻与话题习惯，不要重复旧标题）】\n' + recent.join('\n'));

  // 优先用 workspace/代表作.json（每个人自己的高点击作品，不进仓库），没有才用仓库里的默认（空）
  const localSeed = path.join(getPaths().ws, '代表作.json');
  const seedPath = exists(localSeed) ? localSeed : path.join(RULES_DIR, 'seed-examples.json');
  if (exists(seedPath)) {
    try {
      const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
      const sl = seed.slice(0, 8).map((s) => `- ${s.title}｜封面：${s.cover}｜要点：${s.note || ''}`);
      if (sl.length) lines.push('【高点击代表作标题与封面结构参考】\n' + sl.join('\n'));
    } catch {}
  }
  return lines.join('\n\n');
}

function buildCopySystemPrompt({ only, selectedPlatforms, styleId, portraitMode }) {
  const P = loadPlatforms();
  const activeIds = Array.isArray(selectedPlatforms) && selectedPlatforms.length ? selectedPlatforms : P.platforms.map((p) => p.id);
  const plats = P.platforms.filter((p) => only ? only === p.id : activeIds.includes(p.id));
  const preset = getPresetById(styleId);
  const rules = plats.map((p) => `【${p.name}】(id: ${p.id}) ${p.titleLabel}${p.titleMin ? `${p.titleMin} 到 ` : '最多 '}${p.titleMax} 个字；${p.descLabel}最多 ${p.descMax} 个字；话题最多 ${p.tagsMax} 个。${p['写法']}`).join('\n');

  const shape = {
    name: '这一期的简短作品名，6 到 14 个字，用于文件夹命名，不带标点与空格',
    cover: {
      line1: '封面大字第一行，2 到 6 个字，直白点明核心主体',
      line2: '封面大字第二行，2 到 6 个字，最强视觉焦点（动作、反差或结果）',
      sub: '副标题条，8 到 16 个字，写具体结果或范围，优先用视频真实数字',
      badge: '右上角印章短词，2 到 4 个字，如「实测」「全流程」「横评」，可留空字符串',
      stickers: ['要点列表，2 到 4 条，每条 3 到 7 个字'],
      bottomTag: '底角重点短签，2 到 5 个字，如「亲测有效」「完整步骤」（仅当视频原话明确免费送资料时才可写「附XX」），可留空',
      props: `给生图模型的 1 到 2 句核心视觉道具描述（当前选用风格：${preset.name}，${portraitMode === 'none' ? '无需真人出镜纯视觉构图' : '配合真人出镜'}）：具体说明画什么源自本期视频真实内容的 3D 设备屏幕/终端界面/图表/品牌卡片，禁止要求细小英文乱码`,
    },
    chapters: [{ t: '00:00', title: '段落小标题，不超过 16 个字' }],
    platforms: Object.fromEntries(plats.map((p) => [p.id, { title: '', desc: '', tags: ['不带 # 号'] }])),
  };
  if (only) { delete shape.name; delete shape.chapters; if (only !== 'cover') delete shape.cover; }
  if (only === 'cover') delete shape.platforms;

  return `你在帮视频创作者撰写多平台发布文案与高点击封面方案。请严格贴合创作者本人的账号设定与口吻：
${loadAccount()}

硬规矩：
- 只写本期视频真正讲过的内容，严禁编造视频里没有的数字、功能或结论。
- 严禁编造评论区互动领资料：只有当视频文字稿里明确说了「免费送某份资料 + 怎么领」时，才写领取方式或「附XX资料」；若视频没提怎么送给观众，绝不编造「评论区扣XX领资料」「私信领取」「附工具清单」等话术！
- 严格遵守各平台字数和话题数上限，话题不带 # 号，账号设定里的必带话题必须出现。
- 描述正文不写时间点（需要章节的平台由程序自动拼接 chapters）。
${only ? '' : '- chapters 按内容自然分 3 到 7 段，第一段必须是 00:00，时间取自文字稿真实 [分:秒]，相邻至少间隔 10 秒。\n'}
${only && only !== 'cover' ? '' : `封面文字规范：\n${loadCoverCopyRules()}\n\n`}各平台具体要求：
${rules}

只输出一个合法 JSON 对象，结构如下：
${JSON.stringify(shape, null, 2)}`;
}

function validChapters(list, duration) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const m = String(c.t || '').match(/^(\d+):(\d{1,2})$/);
    if (!m || !c.title) continue;
    const s = +m[1] * 60 + +m[2];
    if (out.length === 0 && s !== 0) return [];
    if (out.length && s - out[out.length - 1].s < 10) continue;
    if (duration && s >= duration - 4) continue;
    out.push({ s, t: mmss(s), title: String(c.title).trim() });
  }
  return out.length >= 3 ? out.map(({ t, title }) => ({ t, title })) : [];
}

export async function generateCopyForEp(id0, { only = '', hint = '' } = {}) {
  const id = resolveId(id0);
  const cfg = loadConfig();
  const keys = loadStoredKeys(REPO_ROOT, cfg);
  const d = epDir(id);
  const info0 = readInfo(id);
  if (info0.portraitMode === 'frame' && !info0.chosen && !only) {
    throw new Error('当前为「本期视频截人像」模式，请先选定一张人像截图（或切换为「无需真人出镜」/「常驻头像库」）');
  }
  const transcriptPath = path.join(d, '文字稿.txt');
  if (!exists(transcriptPath)) throw new Error('尚未生成文字稿，请先等待视频转写完成');
  const transcript = fs.readFileSync(transcriptPath, 'utf8').slice(0, 30000);
  const history = loadHistoryContext(id);

  let userMsg = '';
  if (history) userMsg += `${history}\n\n`;
  userMsg += `【本期成片文字稿】\n${transcript}`;
  if (only) {
    userMsg += `\n\n本次仅重写${only === 'cover' ? '封面方案' : `${only} 平台文案`}，换一个更抓人的切入角度，不要与当前版本雷同：${JSON.stringify(only === 'cover' ? info0.cover : info0.platforms?.[only])}`;
  }
  if (hint) userMsg += `\n\n创作者的额外要求：${hint}`;

  const sys = buildCopySystemPrompt({
    only,
    selectedPlatforms: info0.selectedPlatforms,
    styleId: info0.styleId,
    portraitMode: info0.portraitMode,
  });
  const { data, model } = await callOpenAICompatibleLLM({
    cfg,
    keys,
    messages: [{ role: 'system', content: sys }, { role: 'user', content: userMsg }],
  });

  if (only === 'cover' && !data.cover && data.line1) data.cover = data;
  if (only && only !== 'cover' && !data.platforms) data.platforms = { [only]: data[only] || data };

  const info = readInfo(id);
  const P = loadPlatforms();
  if (!only) {
    info.name = sanitize(data.name) || info.name || '待起名';
    info.chapters = validChapters(data.chapters, info.duration);
  }
  if (data.cover && (!only || only === 'cover')) {
    info.cover = {
      ...(info.cover || {}),
      line1: String(data.cover.line1 || ''),
      line2: String(data.cover.line2 || ''),
      sub: String(data.cover.sub || ''),
      badge: String(data.cover.badge || ''),
      stickers: (data.cover.stickers || []).map(String).filter(Boolean).slice(0, 4),
      bottomTag: String(data.cover.bottomTag || ''),
      props: String(data.cover.props || ''),
    };
  }
  for (const p of P.platforms) {
    const got = data.platforms?.[p.id];
    if (!got) continue;
    let desc = String(got.desc || '').trim();
    if (p.chapters && info.chapters?.length) {
      desc += `\n\n${info.chapters.map((c) => `${c.t} ${c.title}`).join('\n')}`;
    }
    info.platforms[p.id] = {
      title: String(got.title || '').trim(),
      desc,
      tags: [...new Set((got.tags || []).map(cleanTag).filter(Boolean))].slice(0, p.tagsMax),
    };
  }
  info.writtenBy = model;
  writeInfo(id, info);
  const newId = only ? id : renameEp(id, info);
  buildMaterials(newId);
  return newId;
}

// ---------- 封面材料打包、裁切适配与双目录同步 ----------
const AGENT_TASK_REL = path.join('封面材料', '待画任务.json');
export const LATEST_AGENT_TASK_PATH = path.join(REPO_ROOT, 'latest-agent-task.json');

export function promptForEpRatio(id0, ratioKey, extraHint = '') {
  const id = resolveId(id0);
  const info = readInfo(id);
  const { hasPortraitImage, hasPrevEpisodeRef } = buildRefImageListForRatio(id, ratioKey);
  return buildCoverPrompt({
    info,
    ratioKey,
    styleId: info.styleId,
    portraitMode: info.portraitMode,
    consistencyMode: info.consistencyMode,
    extraHint,
    hasPortraitImage,
    hasPrevEpisodeRef,
  });
}

export function buildMaterials(id0) {
  const id = resolveId(id0);
  const d = epDir(id);
  const info = readInfo(id);
  const md = path.join(d, '封面材料');
  const taskFile = path.join(d, AGENT_TASK_REL);
  const savedTask = exists(taskFile) ? fs.readFileSync(taskFile, 'utf8') : null;

  fs.rmSync(md, { recursive: true, force: true });
  fs.mkdirSync(md, { recursive: true });

  const portraitPath = resolveActivePortraitPath(id);
  if (portraitPath && exists(portraitPath)) {
    fs.copyFileSync(portraitPath, path.join(md, `出镜人像${ext(portraitPath) || '.jpg'}`));
  }
  const { refs } = buildRefImageListForRatio(id, 'v34');
  refs.forEach((rp, idx) => {
    if (rp !== portraitPath && exists(rp)) {
      fs.copyFileSync(rp, path.join(md, `风格参考_${idx + 1}_${path.basename(rp)}`));
    }
  });

  fs.writeFileSync(path.join(md, '提示词_竖版3比4.txt'), promptForEpRatio(id, 'v34'), 'utf8');
  fs.writeFileSync(path.join(md, '提示词_竖版9比16.txt'), promptForEpRatio(id, 'v916'), 'utf8');
  fs.writeFileSync(path.join(md, '提示词_横版16比9.txt'), promptForEpRatio(id, 'h169'), 'utf8');
  fs.writeFileSync(path.join(md, '提示词_横版4比3.txt'), promptForEpRatio(id, 'h43'), 'utf8');
  if (savedTask) fs.writeFileSync(taskFile, savedTask, 'utf8');
}

async function fitCrop(src, out, W, H) {
  await runCmd('ffmpeg', ['-loglevel', 'error', '-i', src, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`, '-frames:v', '1', '-q:v', '2', '-y', out]);
}
async function fitPad(src, out, W, H) {
  const fc = `[0:v]split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=40:8[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  await runCmd('ffmpeg', ['-loglevel', 'error', '-i', src, '-filter_complex', fc, '-frames:v', '1', '-q:v', '2', '-y', out]);
}
async function imgSize(p) {
  const r = await runCmd('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', p]);
  const [w, h] = r.out.trim().split(',').map(Number);
  return { w, h };
}

export function syncCoversToOutputs(id0, onlyKeys = null) {
  const id = resolveId(id0);
  const cfg = loadConfig();
  const { downloads, extraArchive } = getPaths(cfg);
  const C = loadPlatforms().covers;
  const d = epDir(id);
  const info = readInfo(id);
  const keys = (Array.isArray(onlyKeys) && onlyKeys.length ? onlyKeys : Object.keys(C)).filter((k) => C[k] && info.covers?.[k]);
  const archiveDir = extraArchive ? path.join(extraArchive, archiveSubName(info)) : '';
  const syncedFiles = [];
  if (!keys.length) return { archiveDir, downloadsDir: downloads, syncedFiles };

  const now = new Date();
  if (archiveDir) fs.mkdirSync(archiveDir, { recursive: true });
  if (downloads) fs.mkdirSync(downloads, { recursive: true });
  // 下载目录是平铺的，文件名前加期数（没有期数就加日期），避免新一期把上一期同名封面直接覆盖
  const dlPrefix = info.ep ? `第${info.ep}期` : info.date;

  for (const k of keys) {
    const file = C[k].file;
    const src = path.join(d, '封面', file);
    if (!exists(src)) continue;
    if (archiveDir) {
      try { const dst = path.join(archiveDir, file); fs.copyFileSync(src, dst); fs.utimesSync(dst, now, now); } catch {}
    }
    const dlName = `${dlPrefix}_${file}`;
    if (downloads) {
      try { const dst = path.join(downloads, dlName); fs.copyFileSync(src, dst); fs.utimesSync(dst, now, now); } catch {}
    }
    syncedFiles.push(downloads ? dlName : file);
  }
  return { archiveDir, downloadsDir: downloads, syncedFiles };
}

export async function generateCoversForEp(id0, { keys = [], extraHint = '', provider = '' } = {}) {
  const id = resolveId(id0);
  const cfg = loadConfig();
  const storedKeys = loadStoredKeys(REPO_ROOT, cfg);
  const C = loadPlatforms().covers;
  const info0 = readInfo(id);
  const defaultRatios = requiredCoverRatiosForPlatforms(info0.selectedPlatforms);
  const targets = (Array.isArray(keys) && keys.length ? keys : defaultRatios).filter((k) => C[k]);
  if (!targets.length) throw new Error('请至少勾选一个要生成的封面尺寸');

  const activeEngine = provider || cfg.imageProvider || 'seedream';
  const preset0 = getPresetById(info0.styleId);
  if (preset0.isCustom && activeEngine !== 'local_html' && !listCustomRefs().length) throw new Error(CUSTOM_REFS_MISSING);
  if (info0.portraitMode !== 'none' && activeEngine !== 'local_html' && !resolveActivePortraitPath(id)) {
    throw new Error('当前选择了真人出镜模式，但尚未选定人像（请先选一张候选截图，或切换为「无需真人出镜」）');
  }

  const d = epDir(id);
  const cd = path.join(d, '封面'), origDir = path.join(cd, '原图');
  fs.mkdirSync(origDir, { recursive: true });

  const results = [], errors = [], warnings = [];
  if (activeEngine === 'local_html' && !preset0.supportsLocalHtml) {
    warnings.push(`本地极简引擎只能画 05~08 这几套固定模板，「${preset0.name}」已改用 05 极客终端模板出图；想按这套风格画，请用生图 API 或交给 AI Agent 代画`);
  }
  const genOne = async (ratioKey, baseRef = '', baseKey = '') => {
    try {
      const { refs, hasPortraitImage, hasPrevEpisodeRef, hasBaseRef } = buildRefImageListForRatio(id, ratioKey, { baseRef });
      const prompt = buildCoverPrompt({
        info: info0,
        ratioKey,
        styleId: info0.styleId,
        portraitMode: info0.portraitMode,
        consistencyMode: info0.consistencyMode,
        extraHint,
        hasPortraitImage,
        hasPrevEpisodeRef,
        hasBaseRef,
        baseLabel: baseKey ? C[baseKey].label : '',
      });
      const rawName = `${Date.now()}_${activeEngine}_${ratioKey}.png`;
      const rawPath = path.join(origDir, rawName);
      const genMeta = await generateCoverByProvider({
        runCmd,
        provider: activeEngine,
        cfg,
        keys: storedKeys,
        prompt,
        refImagePaths: refs,
        ratioKey,
        info: info0,
        styleId: info0.styleId,
        consistencyMode: info0.consistencyMode,
        outRawPath: rawPath,
      });

      const spec = C[ratioKey];
      const outPath = path.join(cd, spec.file);
      // 模型返回的比例和目标差太多时，裁切会切掉边上的字，提醒用户看一眼
      const { w: gw, h: gh } = await imgSize(rawPath);
      if (gw && gh) {
        const target = spec.w / spec.h, gen = gw / gh;
        const keep = target < gen ? target / gen : gen / target;
        if (keep < 0.88) warnings.push(`${spec.label}：模型返回的是 ${gw}x${gh}，和目标比例差得较多，裁切后边缘约 ${Math.round((1 - keep) * 50)}% 被切掉，请检查字有没有被切`);
      }
      await fitCrop(rawPath, outPath, spec.w, spec.h);
      if (spec.maxBytes && exists(outPath) && fs.statSync(outPath).size > spec.maxBytes) {
        const tmpJpg = `${outPath}.tmp.jpg`;
        await runCmd('ffmpeg', ['-loglevel', 'error', '-i', outPath, '-q:v', '6', '-y', tmpJpg]);
        if (exists(tmpJpg)) fs.renameSync(tmpJpg, outPath);
      }
      const res = { key: ratioKey, file: spec.file, from: rawName, engine: genMeta.engine, model: genMeta.model, basedOn: hasBaseRef ? baseKey : '' };
      results.push(res);
      return res;
    } catch (e) {
      errors.push(`${C[ratioKey].label}：${e.message || e}`);
      return null;
    }
  };

  // 多个尺寸一起出时：先画一张基准图（优先 3:4），其余尺寸都拿它当参考重新排版，
  // 这样同一期四张封面里人物的脸、衣服、光线和配色是一致的。基准图失败就退回各画各的。
  if (activeEngine !== 'local_html' && targets.length > 1) {
    const baseKey = targets.includes('v34') ? 'v34' : targets[0];
    const base = await genOne(baseKey);
    const baseRaw = base ? path.join(origDir, base.from) : '';
    await pool(targets.filter((k) => k !== baseKey), 2, (k) => genOne(k, baseRaw, base ? baseKey : ''));
  } else {
    await pool(targets, 2, (k) => genOne(k));
  }

  if (results.length) {
    const info = readInfo(id);
    const now = Date.now();
    for (const r of results) {
      info.covers[r.key] = { file: r.file, from: r.from, engine: r.engine, derived: false, note: r.basedOn ? `以${C[r.basedOn].label}为基准延展` : '', at: now };
    }
    writeInfo(id, info);
    syncCoversToOutputs(id, results.map((r) => r.key));
    markAgentTaskProgress(id, results.map((r) => r.key));
  }
  if (errors.length && !results.length) throw new Error(errors.join('；'));
  return { ok: results.map((r) => r.key), errors, warnings };
}

export async function importExternalCoverImage(id0, imageBufferOrPath, origFilename = 'cover.png', explicitKey = '') {
  const id = resolveId(id0);
  const d = epDir(id);
  const cd = path.join(d, '封面'), origDir = path.join(cd, '原图');
  fs.mkdirSync(origDir, { recursive: true });
  const extName = ext(origFilename) || '.png';
  const rawName = `${Date.now()}_${sanitize(path.basename(origFilename, extName)) || 'cover'}${extName}`;
  const rawPath = path.join(origDir, rawName);
  if (Buffer.isBuffer(imageBufferOrPath)) fs.writeFileSync(rawPath, imageBufferOrPath);
  else fs.copyFileSync(imageBufferOrPath, rawPath);

  const { w, h } = await imgSize(rawPath);
  if (!w || !h) { fs.rmSync(rawPath, { force: true }); throw new Error('无法识别该图片的尺寸'); }
  const r = w / h, C = loadPlatforms().covers;
  let plan;
  if (explicitKey && C[explicitKey]) {
    plan = [[explicitKey, 'crop', false, '']];
  } else if (r < 0.65) {
    plan = [['v916', 'crop', false, ''], ['v34', 'crop', true, '从 9:16 居中裁出']];
  } else if (r < 0.9) {
    plan = [['v34', 'crop', false, ''], ['v916', 'pad', true, '3:4 居中虚化延展为 9:16']];
  } else if (r <= 1.1) {
    fs.rmSync(rawPath, { force: true });
    throw new Error('图片接近正方形，请提供 3:4 / 9:16 竖图或 16:9 / 4:3 横图');
  } else if (r <= 1.55) {
    plan = [['h43', 'crop', false, ''], ['h169', 'pad', true, '4:3 居中虚化延展为 16:9']];
  } else {
    plan = [['h169', 'crop', false, ''], ['h43', 'crop', true, '从 16:9 居中裁出']];
  }

  const info = readInfo(id);
  const made = [];
  for (const [key, how, derived, note] of plan) {
    if (derived && info.covers?.[key] && !info.covers[key].derived) continue;
    const spec = C[key], out = path.join(cd, spec.file);
    await (how === 'pad' ? fitPad : fitCrop)(rawPath, out, spec.w, spec.h);
    if (spec.maxBytes && exists(out) && fs.statSync(out).size > spec.maxBytes) {
      await runCmd('ffmpeg', ['-loglevel', 'error', '-i', out, '-q:v', '6', '-y', `${out}.tmp.jpg`]);
      if (exists(`${out}.tmp.jpg`)) fs.renameSync(`${out}.tmp.jpg`, out);
    }
    info.covers[key] = { file: spec.file, from: rawName, derived, note, at: Date.now() };
    made.push(key);
  }
  writeInfo(id, info);
  syncCoversToOutputs(id, made);
  markAgentTaskProgress(id, made);
  return made;
}

// ---------- AI Agent 协同任务队列 ----------
export function readAgentTask(id0) {
  try {
    const p = path.join(epDir(id0), AGENT_TASK_REL);
    return exists(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  } catch { return null; }
}

export function queueAgentCoverTask(id0, { keys = [], extraHint = '' } = {}) {
  const id = resolveId(id0);
  const cfg = loadConfig();
  const C = loadPlatforms().covers;
  const info = readInfo(id);
  const defaultRatios = requiredCoverRatiosForPlatforms(info.selectedPlatforms);
  const targets = (Array.isArray(keys) && keys.length ? keys : defaultRatios).filter((k) => C[k]);
  if (!targets.length) throw new Error('至少勾选一个要生成的封面尺寸');

  const portraitPath = resolveActivePortraitPath(id);
  if (info.portraitMode !== 'none' && !portraitPath) {
    throw new Error('当前为真人出镜模式，请先选定一张人像截图（或切换为「无需真人出镜」）');
  }
  if (getPresetById(info.styleId).isCustom && !listCustomRefs().length) throw new Error(CUSTOM_REFS_MISSING);

  buildMaterials(id);
  const d = epDir(id);
  const tasks = targets.map((ratioKey) => {
    const { refs, hasPortraitImage, hasPrevEpisodeRef } = buildRefImageListForRatio(id, ratioKey);
    return {
      key: ratioKey,
      label: C[ratioKey].label,
      outputFile: C[ratioKey].file,
      outputSize: `${C[ratioKey].w}x${C[ratioKey].h}`,
      refPaths: refs,
      prompt: buildCoverPrompt({
        info,
        ratioKey,
        styleId: info.styleId,
        portraitMode: info.portraitMode,
        consistencyMode: info.consistencyMode,
        extraHint,
        hasPortraitImage,
        hasPrevEpisodeRef,
      }),
    };
  });

  const taskPath = path.join(d, AGENT_TASK_REL);
  const epTag = `${info.ep ? `第${info.ep}期·` : ''}${info.name || id}`;
  const modeTag = info.portraitMode === 'none' ? '无需真人' : `锁定人像:${path.basename(portraitPath)}`;
  const consTag = info.consistencyMode === 'varied' ? '风格相似有变化' : '保持高度一致';
  const commandText = `请读取发布台待画任务并生成封面（${epTag}｜${modeTag}｜${consTag}｜尺寸：${targets.map((k) => C[k].label).join('、')}）：${taskPath}`;

  const taskObj = {
    version: 2,
    status: 'pending',
    createdAt: new Date().toISOString(),
    epId: id,
    epDir: d,
    ep: info.ep,
    name: info.name,
    portraitMode: info.portraitMode,
    chosenPortraitPath: portraitPath,
    styleId: info.styleId,
    consistencyMode: info.consistencyMode,
    cover: info.cover || {},
    keys: targets,
    completedKeys: [],
    hint: String(extraHint || ''),
    tasks,
    importCliExample: `node "${path.join(REPO_ROOT, 'cli.mjs')}" import-cover --ep "${id}" --key <key> --file <生成的图片路径>`,
    callbackUploadUrlBase: `http://localhost:${cfg.port || 6125}/api/ep/${encodeURIComponent(id)}/cover`,
    taskPath,
    commandText,
  };

  fs.mkdirSync(path.dirname(taskPath), { recursive: true });
  fs.writeFileSync(taskPath, JSON.stringify(taskObj, null, 2), 'utf8');
  try { fs.writeFileSync(LATEST_AGENT_TASK_PATH, JSON.stringify(taskObj, null, 2), 'utf8'); } catch {}
  return taskObj;
}

export function markAgentTaskProgress(id0, updatedKeys = []) {
  const id = resolveId(id0);
  const t = readAgentTask(id);
  if (!t || t.status === 'done' || !updatedKeys.length) return;
  const doneSet = new Set([...(t.completedKeys || []), ...updatedKeys.filter((k) => t.keys?.includes(k))]);
  t.completedKeys = [...doneSet];
  t.updatedAt = new Date().toISOString();
  if ((t.keys || []).every((k) => doneSet.has(k))) t.status = 'done';
  const taskPath = path.join(epDir(id), AGENT_TASK_REL);
  try { fs.writeFileSync(taskPath, JSON.stringify(t, null, 2), 'utf8'); } catch {}
}

// ---------- 离线可独立双击打开的 发布.html ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tagText = (p, tags) => (p.tagStyle === 'comma' ? (tags || []).join(', ') : (tags || []).map((t) => '#' + t).join(' '));

export function renderStaticPublishPage(info) {
  const P = loadPlatforms();
  const active = new Set(info.selectedPlatforms || P.platforms.map((p) => p.id));
  const cards = P.platforms.filter((p) => active.has(p.id) && info.platforms?.[p.id]).map((p) => {
    const v = info.platforms[p.id];
    const imgs = (p.covers || []).filter((k) => info.covers?.[k]).map((k) => `<figure><img src="封面/${esc(P.covers[k].file)}"><figcaption>${esc(P.covers[k].label)}</figcaption></figure>`).join('');
    const block = (label, text) => `<div class="b"><div class="l">${esc(label)}<button onclick="cp(this)">复制</button></div><pre>${esc(text)}</pre></div>`;
    return `<section><h2>${esc(p.name)}</h2><div class="row"><div class="t">${block(p.titleLabel, v.title)}${block(p.descLabel, v.desc)}${block('话题', tagText(p, v.tags))}</div><div class="c">${imgs}</div></div></section>`;
  }).join('');
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(info.name || '发布包')}</title>
<style>body{font:15px/1.7 -apple-system,"PingFang SC",sans-serif;max-width:980px;margin:32px auto;padding:0 16px;color:#222;background:#faf9f7}h1{font-size:22px}h2{font-size:17px;margin:0 0 10px}section{background:#fff;border:1px solid #e6e2da;border-radius:12px;padding:18px;margin:16px 0}.row{display:flex;gap:18px;flex-wrap:wrap}.t{flex:1;min-width:300px}.c{display:flex;gap:10px;align-items:flex-start}.c img{height:200px;border-radius:8px;border:1px solid #ddd}figure{margin:0}figcaption{font-size:12px;color:#777;text-align:center}.l{font-size:13px;color:#777;display:flex;justify-content:space-between}pre{white-space:pre-wrap;word-break:break-word;font:inherit;margin:4px 0 12px;background:#f6f4ef;padding:10px;border-radius:8px}button{font:inherit;font-size:12px;border:1px solid #ccc;background:#fff;border-radius:6px;padding:1px 10px;cursor:pointer}p.m{color:#777;font-size:13px}</style>
<h1>${esc(info.ep ? `第 ${info.ep} 期 · ` : '')}${esc(info.name || '')}</h1><p class="m">${esc(info.date)} · 由 Video Publish Hub（开源作者：赢政用AI / Jayden）生成</p>${cards}
<script>function cp(b){navigator.clipboard.writeText(b.parentNode.nextElementSibling.textContent).then(()=>{b.textContent='已复制';setTimeout(()=>b.textContent='复制',1200)})}</script></html>`;
}

export function getSettingsPayload() {
  const cfg = loadConfig();
  const keys = loadStoredKeys(REPO_ROOT, cfg);
  return {
    port: cfg.port || 6125,
    workspaceDir: cfg.workspaceDir,
    exportToDownloads: Boolean(cfg.exportToDownloads),
    downloadsDir: cfg.downloadsDir || '~/Downloads',
    extraArchiveDir: cfg.extraArchiveDir || '',
    coverBrandText: cfg.coverBrandText || '',
    llmBaseUrl: cfg.llmBaseUrl,
    llmModel: cfg.llmModel,
    llmFallbackModel: cfg.llmFallbackModel || '',
    hasLlmKey: Boolean(keys.llmApiKey),
    llmKeyMask: maskKey(keys.llmApiKey),
    imageProvider: cfg.imageProvider || 'seedream',
    seedreamBaseUrl: cfg.seedreamBaseUrl,
    seedreamModel: cfg.seedreamModel,
    hasArkKey: Boolean(keys.arkApiKey),
    arkKeyMask: maskKey(keys.arkApiKey),
    geminiBaseUrl: cfg.geminiBaseUrl,
    geminiImageModel: cfg.geminiImageModel,
    hasGeminiKey: Boolean(keys.geminiApiKey),
    geminiKeyMask: maskKey(keys.geminiApiKey),
    openaiImageBaseUrl: cfg.openaiImageBaseUrl,
    openaiImageModel: cfg.openaiImageModel,
    hasOpenaiImageKey: Boolean(keys.openaiImageApiKey),
    openaiImageKeyMask: maskKey(keys.openaiImageApiKey),
    hasWhisperKey: Boolean(keys.whisperApiKey),
    whisperKeyMask: maskKey(keys.whisperApiKey),
    whisperBaseUrl: resolveWhisperEndpoint(cfg, REPO_ROOT).baseUrl,
    whisperModel: resolveWhisperEndpoint(cfg, REPO_ROOT).model,
    hasFfmpeg: hasTool('ffmpeg') && hasTool('ffprobe'),
    ffmpegHelp: ffmpegMissingMessage(),
    hasLocalBrowser: Boolean(detectLocalBrowser()),
    defaultPortraitMode: cfg.defaultPortraitMode || 'frame',
    defaultSavedPortrait: cfg.defaultSavedPortrait || '',
    defaultStyleId: cfg.defaultStyleId || 'burst_dark',
    defaultConsistency: cfg.defaultConsistency || 'consistent',
    defaultPlatforms: cfg.defaultPlatforms || ['douyin', 'shipinhao', 'xiaohongshu', 'bilibili', 'youtube'],
    accountText: loadAccount(),
    seedText: loadSeedText().text,
    seedError: loadSeedText().error,
  };
}

export { STYLE_PRESETS, RATIO_META, saveStoredKeys };
