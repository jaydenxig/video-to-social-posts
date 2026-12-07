// Video Publish Hub · 本地独立网页与 API 服务端（零第三方依赖）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  REPO_ROOT,
  STYLE_PRESETS,
  VIDEO_EXT,
  IMG_EXT,
  DOC_EXT,
  ext,
  exists,
  loadConfig,
  saveLocalConfig,
  getPaths,
  loadPlatforms,
  saveAccount,
  listIds,
  listSavedPortraits,
  listCustomRefs,
  resolveId,
  epDir,
  readInfo,
  writeInfo,
  renameEp,
  archiveSubName,
  cleanTag,
  sanitize,
  intakeVideoFile,
  preprocessEp,
  extractFrames,
  captureCustomFrame,
  saveFrameToPortraitLibrary,
  generateCopyForEp,
  generateCoversForEp,
  importExternalCoverImage,
  queueAgentCoverTask,
  readAgentTask,
  promptForEpRatio,
  buildMaterials,
  syncCoversToOutputs,
  getSettingsPayload,
  saveStoredKeys,
  hasTool,
  ffmpegMissingMessage,
  customRefInfo,
  saveCustomRef,
  deleteCustomRef,
  saveSeedText,
} from './lib/core.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function sendFile(req, res, file) {
  let st;
  try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end('Not Found'); }
  const head = { 'Content-Type': MIME[ext(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const m = (req.headers.range || '').match(/bytes=(\d*)-(\d*)/);
  if (m) {
    const s = m[1] ? +m[1] : 0, e = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${s}-${e}/${st.size}`, 'Content-Length': e - s + 1 });
    return fs.createReadStream(file, { start: s, end: e }).pipe(res);
  }
  res.writeHead(200, { ...head, 'Content-Length': st.size });
  fs.createReadStream(file).pipe(res);
}

function readBody(req, limit = 80e6) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) { reject(new Error('上传内容过大')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const json = (res, obj, code = 200) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

function openFolderOnOS(target) {
  fs.mkdirSync(target, { recursive: true });
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  spawn(opener, [target], { detached: true, stdio: 'ignore' }).unref();
}

// 防跨站请求：用户开着发布台时，浏览器里任何网页都能悄悄向 localhost 发 POST（不需要读返回值），
// 比如把文案接口地址改成别人的服务器，下次生成文案时 API Key 就被发过去了。
// 所以凡是带 Origin / Sec-Fetch-Site 头的请求，都必须来自发布台自己的页面；
// 命令行和 AI Agent（curl / node 脚本）不带这两个头，照常放行。
function isSameOriginRequest(req, host) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

const runningEps = new Set();

// 收件箱自动轮询（拖进 0_待发布 即自动预处理）
const seen = new Map();
const taking = new Set();
let intakeQueue = Promise.resolve();
function pollInbox() {
  const { inbox } = getPaths();
  let files;
  try { files = fs.readdirSync(inbox); } catch { return; }
  for (const f of files) {
    if (f.startsWith('.') || !VIDEO_EXT.includes(ext(f)) || taking.has(f)) continue;
    const p = path.join(inbox, f);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (seen.get(f) === st.size && Date.now() - st.mtimeMs > 2500 && st.size > 0) {
      taking.add(f);
      seen.delete(f);
      const docs = files.filter((x) => !x.startsWith('.') && DOC_EXT.includes(ext(x))).map((x) => path.join(inbox, x));
      intakeQueue = intakeQueue
        .then(() => intakeVideoFile({ videoPath: p, docPaths: docs, moveSource: true }))
        .catch((e) => console.error('收件箱处理出错', e))
        .finally(() => taking.delete(f));
    } else {
      seen.set(f, st.size);
    }
  }
}

function mergeCover(prev, incoming) {
  if (!incoming) return prev;
  return {
    ...(prev || {}),
    line1: String(incoming.line1 ?? prev?.line1 ?? ''),
    line2: String(incoming.line2 ?? prev?.line2 ?? ''),
    sub: String(incoming.sub ?? prev?.sub ?? ''),
    badge: String(incoming.badge ?? prev?.badge ?? ''),
    stickers: Array.isArray(incoming.stickers) ? incoming.stickers.map(String).filter(Boolean).slice(0, 4) : (prev?.stickers || []),
    bottomTag: String(incoming.bottomTag ?? prev?.bottomTag ?? ''),
    props: String(incoming.props ?? prev?.props ?? ''),
  };
}

function epSummary(id) {
  const i = readInfo(id);
  const firstCover = Object.values(i.covers || {})[0];
  const thumb = firstCover
    ? `封面/${firstCover.file}`
    : (i.portraitMode === 'frame' && i.chosen)
      ? `候选截图/${i.chosen}`
      : i.frames?.[0] ? `候选截图/${i.frames[0]}` : '';
  return {
    id,
    date: i.date,
    ep: i.ep,
    name: i.name,
    status: i.status,
    stage: i.stage,
    thumb,
    portraitMode: i.portraitMode || 'frame',
    styleId: i.styleId || 'burst_dark',
    consistencyMode: i.consistencyMode || 'consistent',
    hasCopy: Object.keys(i.platforms || {}).length > 0,
    links: i.links || {},
  };
}

function epPayload(id0) {
  const id = resolveId(id0);
  const info = readInfo(id);
  const P = loadPlatforms();
  return {
    id,
    info,
    platforms: P.platforms,
    coverSpecs: P.covers,
    presets: STYLE_PRESETS,
    savedPortraits: listSavedPortraits(),
    customRefs: customRefInfo(),
    prompts: {
      v34: promptForEpRatio(id, 'v34'),
      v916: promptForEpRatio(id, 'v916'),
      h169: promptForEpRatio(id, 'h169'),
      h43: promptForEpRatio(id, 'h43'),
    },
    agentTask: readAgentTask(id),
    busy: runningEps.has(id),
    settings: getSettingsPayload(),
  };
}

function searchHit(id, q) {
  const i = readInfo(id);
  let hay = [i.name, i.date, JSON.stringify(i.platforms), JSON.stringify(i.cover)].join(' ');
  try { hay += fs.readFileSync(path.join(epDir(id), '文字稿.txt'), 'utf8'); } catch {}
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.toLowerCase().includes(w));
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    // Host 校验对所有请求生效（防 DNS 重绑定把别的域名指到本机来读数据）
    const host = String(req.headers.host || '');
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
      return json(res, { error: '仅允许通过 localhost 访问' }, 403);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOriginRequest(req, host)) {
      return json(res, { error: '已拦截来自其他网页的请求' }, 403);
    }

    if (parts[0] === 'file') {
      const id = resolveId(parts[1]);
      const d = epDir(id);
      const f = path.join(d, ...parts.slice(2));
      if (!f.startsWith(d + path.sep)) throw new Error('非法路径');
      return sendFile(req, res, f);
    }
    if (parts[0] === 'custom-ref') {
      const f = path.join(getPaths().customRefs, path.basename(parts[1] || ''));
      return sendFile(req, res, f);
    }
    if (parts[0] === 'preset') {
      const f = path.join(REPO_ROOT, 'presets', path.basename(parts[1] || ''));
      return sendFile(req, res, f);
    }
    if (parts[0] === 'portrait') {
      const f = path.join(getPaths().portraits, path.basename(parts[1] || ''));
      return sendFile(req, res, f);
    }
    if (parts[0] !== 'api') {
      return sendFile(req, res, path.join(REPO_ROOT, 'public', 'index.html'));
    }

    // ---------- 全局设置与常驻头像上传 ----------
    if (parts[1] === 'settings') {
      if (req.method === 'GET') return json(res, { settings: getSettingsPayload(), presets: STYLE_PRESETS, savedPortraits: listSavedPortraits() });
      if (req.method === 'POST') {
        const body = JSON.parse((await readBody(req, 5e5)).toString() || '{}');
        const cfgPatch = {};
        for (const k of [
          'exportToDownloads', 'downloadsDir', 'extraArchiveDir', 'coverBrandText',
          'llmBaseUrl', 'llmModel', 'llmFallbackModel',
          'imageProvider', 'seedreamBaseUrl', 'seedreamModel',
          'geminiBaseUrl', 'geminiImageModel', 'openaiImageBaseUrl', 'openaiImageModel',
          'whisperBaseUrl', 'whisperModel',
          'defaultPortraitMode', 'defaultSavedPortrait', 'defaultStyleId', 'defaultConsistency', 'defaultPlatforms',
        ]) {
          if (body[k] !== undefined) cfgPatch[k] = body[k];
        }
        if (Object.keys(cfgPatch).length) saveLocalConfig(cfgPatch);
        if (body.keys) saveStoredKeys(body.keys);
        if (typeof body.accountText === 'string') saveAccount(body.accountText);
        if (typeof body.seedText === 'string') saveSeedText(body.seedText);
        return json(res, getSettingsPayload());
      }
    }

    // 「我的样板」：上传 / 删除用户自己的参考封面
    if (parts[1] === 'custom-ref' && req.method === 'POST') {
      const file = saveCustomRef(u.searchParams.get('name') || '样板.jpg', await readBody(req, 25e6));
      return json(res, { ok: true, file, customRefs: customRefInfo() });
    }
    if (parts[1] === 'custom-ref-delete' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1e4)).toString() || '{}');
      deleteCustomRef(body.file);
      return json(res, { ok: true, customRefs: customRefInfo() });
    }

    if (parts[1] === 'upload-portrait' && req.method === 'POST') {
      const rawName = path.basename(u.searchParams.get('name') || '头像.jpg');
      if (!IMG_EXT.includes(ext(rawName))) return json(res, { error: '请上传 jpg / png / webp 图片' }, 400);
      const buf = await readBody(req, 25e6);
      const safe = `${sanitize(path.basename(rawName, ext(rawName))) || '常驻头像'}_${Date.now().toString().slice(-4)}${ext(rawName)}`;
      const dst = path.join(getPaths().portraits, safe);
      fs.writeFileSync(dst, buf);
      return json(res, { ok: true, file: safe, savedPortraits: listSavedPortraits() });
    }

    if (parts[1] === 'eps') {
      const q = u.searchParams.get('q') || '';
      const { inbox } = getPaths();
      let waiting = [];
      try { waiting = fs.readdirSync(inbox).filter((f) => VIDEO_EXT.includes(ext(f)) && !f.startsWith('.')); } catch {}
      return json(res, {
        eps: listIds().filter((id) => !q || searchHit(id, q)).map(epSummary),
        waiting,
        platforms: loadPlatforms().platforms.map((p) => ({ id: p.id, name: p.name })),
        presets: STYLE_PRESETS,
        savedPortraits: listSavedPortraits(),
        settings: getSettingsPayload(),
      });
    }

    if (parts[1] === 'upload' && req.method === 'POST') {
      const name = path.basename(u.searchParams.get('name') || '').replace(/[\/\\:]/g, '');
      if (!name || name.startsWith('.') || ![...VIDEO_EXT, ...DOC_EXT].includes(ext(name))) {
        return json(res, { error: '仅支持上传视频或 .srt / .txt / .md 字幕文稿' }, 400);
      }
      const { inbox } = getPaths();
      const tmp = path.join(inbox, `.uploading_${Date.now()}_${name}`);
      await new Promise((ok, bad) => {
        const w = fs.createWriteStream(tmp);
        req.pipe(w);
        w.on('finish', ok);
        w.on('error', bad);
        req.on('error', bad);
      }).catch((e) => { fs.rmSync(tmp, { force: true }); throw e; });
      fs.renameSync(tmp, path.join(inbox, name));
      return json(res, { ok: true });
    }

    if (parts[1] === 'open-dir' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 1e4)).toString() || '{}');
      const p = getPaths();
      const target = body.what === 'portraits' ? p.portraits : body.what === 'downloads' ? (p.downloads || p.ws) : body.what === 'presets' ? path.join(REPO_ROOT, 'presets') : p.inbox;
      openFolderOnOS(target);
      return json(res, { ok: true });
    }

    // ---------- 单期作品操作 ----------
    if (parts[1] === 'ep') {
      let id = resolveId(parts[2]);
      epDir(id);
      const act = parts[3];
      if (req.method === 'GET') return json(res, epPayload(id));

      if (act === 'cover') {
        const buf = await readBody(req);
        const keyHint = u.searchParams.get('key') || '';
        const made = await importExternalCoverImage(id, buf, u.searchParams.get('name') || '封面.png', keyHint);
        return json(res, { ...epPayload(id), made });
      }

      const body = JSON.parse((await readBody(req, 2e6)).toString() || '{}');
      if (runningEps.has(id) && act !== 'reveal') return json(res, { error: '当前作品正在处理中，请稍候' }, 409);

      if (act === 'save') {
        const info = readInfo(id);
        if (body.portraitMode) info.portraitMode = body.portraitMode;
        if (body.chosen !== undefined) info.chosen = String(body.chosen || '');
        if (body.styleId) info.styleId = body.styleId;
        if (body.consistencyMode) info.consistencyMode = body.consistencyMode;
        if (Array.isArray(body.selectedPlatforms) && body.selectedPlatforms.length) info.selectedPlatforms = body.selectedPlatforms;
        if (body.platforms) {
          for (const [k, v] of Object.entries(body.platforms)) {
            info.platforms[k] = { title: String(v.title || ''), desc: String(v.desc || ''), tags: (v.tags || []).map(cleanTag).filter(Boolean) };
          }
        }
        if (body.cover) info.cover = mergeCover(info.cover, body.cover);
        if (body.links) info.links = body.links;
        writeInfo(id, info);
        buildMaterials(id);
        return json(res, epPayload(id));
      }

      if (act === 'rename') {
        const info = readInfo(id);
        if (/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) info.date = body.date;
        info.ep = body.ep ? Math.max(0, parseInt(body.ep, 10) || 0) || null : null;
        info.name = sanitize(body.name) || info.name;
        id = renameEp(id, info);
        return json(res, epPayload(id));
      }

      if (act === 'choose') {
        const info = readInfo(id);
        if (body.portraitMode) info.portraitMode = body.portraitMode;
        if (body.frame !== undefined) info.chosen = body.frame;
        writeInfo(id, info);
        buildMaterials(id);
        return json(res, epPayload(id));
      }

      if (act === 'save-to-portraits') {
        const info = readInfo(id);
        const savedFile = saveFrameToPortraitLibrary(id, body.frame || info.chosen, body.label || '');
        return json(res, { ...epPayload(id), savedFile });
      }

      if (act === 'frame') {
        await captureCustomFrame(id, +body.t || 0);
        return json(res, epPayload(id));
      }

      if (act === 'reframes') {
        runningEps.add(id);
        try { await extractFrames(id); buildMaterials(id); } finally { runningEps.delete(id); }
        return json(res, epPayload(id));
      }

      if (act === 'generate-copy') {
        const info0 = readInfo(id);
        if (body.portraitMode) info0.portraitMode = body.portraitMode;
        if (body.styleId) info0.styleId = body.styleId;
        if (body.consistencyMode) info0.consistencyMode = body.consistencyMode;
        if (Array.isArray(body.selectedPlatforms) && body.selectedPlatforms.length) info0.selectedPlatforms = body.selectedPlatforms;
        writeInfo(id, info0);

        runningEps.add(id);
        try {
          const newId = await generateCopyForEp(id, { hint: body.hint || '' });
          runningEps.delete(id);
          id = newId;
        } finally {
          runningEps.delete(id);
        }
        return json(res, epPayload(id));
      }

      if (act === 'generate-covers') {
        const info0 = readInfo(id);
        if (body.cover) info0.cover = mergeCover(info0.cover, body.cover);
        if (body.styleId) info0.styleId = body.styleId;
        if (body.consistencyMode) info0.consistencyMode = body.consistencyMode;
        if (body.portraitMode) info0.portraitMode = body.portraitMode;
        writeInfo(id, info0);
        buildMaterials(id);

        runningEps.add(id);
        let genRes;
        try {
          genRes = await generateCoversForEp(id, { keys: body.keys, extraHint: body.hint || '', provider: body.provider || '' });
        } finally {
          runningEps.delete(id);
        }
        return json(res, { ...epPayload(id), genRes });
      }

      if (act === 'queue-agent-cover') {
        const info0 = readInfo(id);
        if (body.cover) info0.cover = mergeCover(info0.cover, body.cover);
        if (body.styleId) info0.styleId = body.styleId;
        if (body.consistencyMode) info0.consistencyMode = body.consistencyMode;
        if (body.portraitMode) info0.portraitMode = body.portraitMode;
        writeInfo(id, info0);
        const agentTask = queueAgentCoverTask(id, { keys: body.keys, extraHint: body.hint || '' });
        return json(res, { ...epPayload(id), agentTask });
      }

      if (act === 'sync-covers') {
        const sync = syncCoversToOutputs(id);
        return json(res, { ...epPayload(id), sync });
      }

      if (act === 'rewrite') {
        runningEps.add(id);
        try { await generateCopyForEp(id, { only: body.only, hint: body.hint || '' }); } finally { runningEps.delete(id); }
        return json(res, epPayload(id));
      }

      if (act === 'retry') {
        preprocessEp(id).catch((e) => console.error(e));
        return json(res, { ok: true });
      }

      if (act === 'reveal') {
        const p = getPaths();
        const info = readInfo(id);
        if (body.what === 'downloads') { openFolderOnOS(p.downloads || p.ws); return json(res, { ok: true }); }
        if (body.what === 'archive') {
          const t = p.extraArchive ? path.join(p.extraArchive, archiveSubName(info)) : path.join(epDir(id), '封面');
          openFolderOnOS(t);
          return json(res, { ok: true });
        }
        const map = { folder: '', materials: '封面材料', covers: '封面' };
        const target = path.join(epDir(id), map[body.what] ?? '');
        if (body.what === 'materials') buildMaterials(id);
        openFolderOnOS(target);
        return json(res, { ok: true });
      }
    }

    json(res, { error: '未知接口' }, 404);
  } catch (e) {
    console.error(e);
    json(res, { error: String(e.message || e) }, 500);
  }
});

for (const id of listIds()) {
  try {
    const i = readInfo(id);
    if (i.status === 'working') { i.status = 'error'; i.error = '上次处理尚未完成时服务已停止，点击继续即可恢复'; writeInfo(id, i); }
  } catch {}
}
getPaths();
setInterval(pollInbox, 2500);

const PORT = Number(process.env.PORT || loadConfig().port || 6125);
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Video Publish Hub 已启动：http://localhost:${PORT}`);
  if (!hasTool('ffmpeg') || !hasTool('ffprobe')) console.warn(`⚠️  ${ffmpegMissingMessage()}`);
});
