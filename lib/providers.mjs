// 多模型与密钥适配层：
// 1. 文本大模型：任意 OpenAI 兼容接口（DeepSeek / OpenAI / Gemini / 通义千问 / 硅基流动 / 本地 Ollama）
// 2. 图像生成引擎：火山方舟 Seedream / Google Gemini Imagen 多图生图 / OpenAI Image / 本地零 API 高清 HTML 引擎
// 3. 语音转写兜底：云端 Whisper 兼容接口
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RATIO_META, renderLocalHtmlCover } from './presets.mjs';

const KEY_STORE_DIR = path.join(os.homedir(), '.config', 'video-publisher');
const KEY_STORE_FILE = path.join(KEY_STORE_DIR, 'keys.json');

export function parseDotEnv(repoRoot) {
  const envPath = path.join(repoRoot, '.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  try {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      out[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
    }
  } catch {}
  return out;
}

export const loadEnv = (repoRoot) => ({ ...(repoRoot ? parseDotEnv(repoRoot) : {}), ...process.env });
const hostOf = (u) => { try { return new URL(String(u || '')).hostname.toLowerCase(); } catch { return ''; } };

// 很多人电脑里本来就设了 OPENAI_API_KEY / DEEPSEEK_API_KEY 这类通用环境变量。
// 它们只能发给自家的官方接口：接口地址换成别家时不能带上，否则就把 A 家的密钥发给了 B 家。
function envKeyForUrl(url, env) {
  const h = hostOf(url);
  if (h === 'api.openai.com') return env.OPENAI_API_KEY || '';
  if (h === 'api.deepseek.com') return env.DEEPSEEK_API_KEY || '';
  return '';
}

// 云端转写的地址与模型：网页设置里填的（config.local.json）优先，其次 .env / 系统环境变量，最后默认 OpenAI
export function resolveWhisperEndpoint(cfg = {}, repoRoot = '') {
  const env = loadEnv(repoRoot);
  return {
    baseUrl: String(cfg.whisperBaseUrl || env.WHISPER_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
    model: String(cfg.whisperModel || env.WHISPER_API_MODEL || 'whisper-1').trim(),
  };
}

export function loadStoredKeys(repoRoot, cfg = {}) {
  const env = loadEnv(repoRoot);
  let saved = {};
  try { if (fs.existsSync(KEY_STORE_FILE)) saved = JSON.parse(fs.readFileSync(KEY_STORE_FILE, 'utf8')); } catch {}
  const llmUrl = cfg.llmBaseUrl || 'https://api.deepseek.com/v1';
  const imgUrl = cfg.openaiImageBaseUrl || 'https://api.openai.com/v1';
  const whisperUrl = resolveWhisperEndpoint(cfg, repoRoot).baseUrl;
  return {
    llmApiKey: saved.llmApiKey || env.LLM_API_KEY || envKeyForUrl(llmUrl, env),
    arkApiKey: saved.arkApiKey || env.ARK_API_KEY || '',
    geminiApiKey: saved.geminiApiKey || env.GEMINI_API_KEY || '',
    openaiImageApiKey: saved.openaiImageApiKey || env.OPENAI_IMAGE_API_KEY || envKeyForUrl(imgUrl, env),
    whisperApiKey: saved.whisperApiKey || env.WHISPER_API_KEY || envKeyForUrl(whisperUrl, env),
  };
}

export function saveStoredKeys(patch) {
  fs.mkdirSync(KEY_STORE_DIR, { recursive: true, mode: 0o700 });
  let cur = {};
  try { if (fs.existsSync(KEY_STORE_FILE)) cur = JSON.parse(fs.readFileSync(KEY_STORE_FILE, 'utf8')); } catch {}
  for (const [k, v] of Object.entries(patch || {})) {
    if (typeof v === 'string' && v.trim()) cur[k] = v.trim();
    else if (v === '__CLEAR__') delete cur[k];
  }
  fs.writeFileSync(KEY_STORE_FILE, JSON.stringify(cur, null, 2) + '\n', { mode: 0o600 });
  try { fs.chmodSync(KEY_STORE_FILE, 0o600); } catch {}
}

export function maskKey(k) {
  if (!k) return '';
  if (k.length <= 10) return '****';
  return `${k.slice(0, 4)}...${k.slice(-4)}`;
}

function normalizeChatUrl(baseUrl) {
  const b = String(baseUrl || 'https://api.deepseek.com/v1').trim().replace(/\/+$/, '');
  if (b.endsWith('/chat/completions')) return b;
  return `${b}/chat/completions`;
}

function extractJsonObject(raw) {
  const s = String(raw || '').trim();
  try { return JSON.parse(s); } catch {}
  const stripped = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(stripped); } catch {}
  const first = stripped.indexOf('{'), last = stripped.lastIndexOf('}');
  if (first >= 0 && last > first) return JSON.parse(stripped.slice(first, last + 1));
  throw new Error('模型返回的内容不是合法 JSON：' + s.slice(0, 180));
}

export async function callOpenAICompatibleLLM({ cfg, keys, messages }) {
  const url = normalizeChatUrl(cfg.llmBaseUrl);
  const isLocalOllama = /localhost:11434|127\.0\.0\.1:11434/.test(url);
  if (!keys.llmApiKey && !isLocalOllama) {
    throw new Error('尚未配置文案大模型 API Key：请点页面右上角「API 与引擎设置」填入 DeepSeek / OpenAI 等密钥（或在 .env 配置 LLM_API_KEY）');
  }
  const models = [cfg.llmModel, cfg.llmFallbackModel].map((m) => String(m || '').trim()).filter(Boolean);
  if (!models.length) models.push('deepseek-chat');

  let lastErr;
  for (const model of models) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (keys.llmApiKey) headers.Authorization = `Bearer ${keys.llmApiKey}`;
      const body = { model, messages, temperature: 0.75, stream: false };
      if (!/ollama|11434/.test(url)) body.response_format = { type: 'json_object' };
      const r = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(cfg.timeoutMs || 360000),
        headers,
        body: JSON.stringify(body),
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`文案模型请求失败（HTTP ${r.status}）：${text.slice(0, 240)}`);
      const j = JSON.parse(text);
      const content = j?.choices?.[0]?.message?.content;
      if (!content) throw new Error('文案模型未返回正文内容');
      return { data: extractJsonObject(content), model };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function fileToResizedJpegBuffer(runCmd, filePath, maxDim = 1500) {
  const tmpOut = path.join(os.tmpdir(), `vph_ref_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`);
  const r = await runCmd('ffmpeg', [
    '-loglevel', 'error', '-i', filePath,
    '-vf', `scale='min(${maxDim},iw)':'min(${maxDim},ih)':force_original_aspect_ratio=decrease`,
    '-frames:v', '1', '-q:v', '3', '-y', tmpOut,
  ]);
  try {
    const src = (r.code === 0 && fs.existsSync(tmpOut)) ? tmpOut : filePath;
    const buf = fs.readFileSync(src);
    const mime = src.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    return { buf, mime, b64: buf.toString('base64'), dataUri: `data:${mime};base64,${buf.toString('base64')}` };
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
}

const ASPECT_LABEL = { v34: '3:4', v916: '9:16', h169: '16:9', h43: '4:3' };
// gpt-image-2 / 2.5 支持自定义尺寸（两边都是 16 的倍数），直接出准确比例，后期就不用裁字
const OPENAI_EXACT_SIZES = { v34: '1152x1536', v916: '864x1536', h169: '1536x864', h43: '1536x1152' };

// 生成尺寸和目标比例对不上时，告诉模型哪几条边会被裁掉，让它把字和人脸往中间放
export function cropSafeHint(ratioKey, genSize) {
  const rm = RATIO_META[ratioKey] || RATIO_META.v34;
  const [gw, gh] = String(genSize).split('x').map(Number);
  const target = rm.w / rm.h, gen = gw / gh;
  if (!gw || !gh || Math.abs(target - gen) / target < 0.03) return '';
  const keep = target < gen ? target / gen : gen / target;
  const each = Math.round(((1 - keep) / 2) * 100);
  const sides = target < gen ? '左右' : '上下';
  return `【裁切安全区】这张图生成后会被裁成 ${ASPECT_LABEL[ratioKey] || ''}，画面${sides}各约 ${each}% 会被裁掉：所有文字、人脸和关键道具都必须放在中间区域，${sides}边缘只放背景。`;
}

export async function generateCoverByProvider({
  runCmd,
  provider,
  cfg,
  keys,
  prompt,
  refImagePaths = [],
  ratioKey = 'v34',
  info,
  styleId,
  consistencyMode,
  outRawPath,
}) {
  const engine = provider || cfg.imageProvider || 'seedream';

  // 引擎 1：本地零 API 高清矢量 HTML 渲染
  if (engine === 'local_html') {
    await renderLocalHtmlCover({
      runCmd,
      info,
      ratioKey,
      styleId: styleId || info.styleId,
      consistencyMode: consistencyMode || info.consistencyMode,
      brandText: String(cfg.coverBrandText || '').trim(),
      outPngPath: outRawPath,
    });
    return { engine: 'local_html', model: 'local-headless-html' };
  }

  // 引擎 2：火山引擎方舟 Seedream（支持多图参考）
  if (engine === 'seedream') {
    if (!keys.arkApiKey) throw new Error('尚未配置火山引擎方舟 API Key：可在右上角「API 与引擎设置」填入，或切换为「本地极简引擎（免API）」或「交由 AI Agent 代画」');
    const baseUrl = String(cfg.seedreamBaseUrl || 'https://ark.cn-beijing.volces.com/api/v3').replace(/\/+$/, '');
    const model = String(cfg.seedreamModel || 'doubao-seedream-5-5-261028').trim();
    const imgs = await Promise.all(refImagePaths.filter((p) => fs.existsSync(p)).map((p) => fileToResizedJpegBuffer(runCmd, p, 1500)));
    const sizeMap = cfg.seedreamSizeMap || { v34: '1728x2304', v916: '1440x2560', h169: '2560x1440', h43: '2304x1728' };
    const payload = {
      model,
      prompt,
      size: sizeMap[ratioKey] || '2K',
      response_format: 'b64_json',
      watermark: false,
    };
    if (imgs.length) payload.image = imgs.map((x) => x.dataUri);
    const r = await fetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      signal: AbortSignal.timeout(cfg.timeoutMs || 180000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.arkApiKey}` },
      body: JSON.stringify(payload),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Seedream 生成 ${ratioKey} 失败（HTTP ${r.status}）：${text.slice(0, 260)}`);
    const j = JSON.parse(text);
    const item = j?.data?.[0];
    if (!item) throw new Error('Seedream 未返回图像数据');
    let buf;
    if (item.b64_json) buf = Buffer.from(item.b64_json, 'base64');
    else if (item.url) {
      const dl = await fetch(item.url, { signal: AbortSignal.timeout(60000) });
      if (!dl.ok) throw new Error(`下载 Seedream 图片失败（${dl.status}）`);
      buf = Buffer.from(await dl.arrayBuffer());
    } else throw new Error('Seedream 返回缺少 b64_json / url');
    fs.writeFileSync(outRawPath, buf);
    return { engine: 'seedream', model };
  }

  // 引擎 3：Google Gemini 原生多模态生图接口（支持多张参考图 inlineData + 原生画幅比例）
  if (engine === 'gemini') {
    if (!keys.geminiApiKey) throw new Error('尚未配置 Google Gemini API Key：请在右上角「API 与引擎设置」填入 GEMINI_API_KEY');
    const baseUrl = String(cfg.geminiBaseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
    const model = String(cfg.geminiImageModel || 'gemini-2.5-flash-image').trim();
    const imgs = await Promise.all(refImagePaths.filter((p) => fs.existsSync(p)).map((p) => fileToResizedJpegBuffer(runCmd, p, 1500)));
    const aspect = ASPECT_LABEL[ratioKey] || '3:4';
    const parts = [
      ...imgs.map((x) => ({ inlineData: { mimeType: x.mime, data: x.b64 } })),
      { text: `${prompt}\n\n目标画幅比例：${aspect}。请直接输出生成的封面图片。` },
    ];
    // 密钥放请求头而不是网址里，避免出现在日志和报错信息中
    const callGemini = (withAspect) => fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: AbortSignal.timeout(cfg.timeoutMs || 180000),
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keys.geminiApiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          ...(withAspect ? { imageConfig: { aspectRatio: aspect } } : {}),
        },
      }),
    });
    let r = await callGemini(true);
    let text = await r.text();
    // 少数老模型不认 imageConfig，去掉再试一次（比例改靠提示词 + 后期裁切）
    if (!r.ok && r.status === 400 && /imageConfig|aspect/i.test(text)) {
      r = await callGemini(false);
      text = await r.text();
    }
    if (!r.ok) {
      const hint = r.status === 404 ? `（模型「${model}」可能已下线或名字写错：请到 https://ai.google.dev/gemini-api/docs/models 查最新的图像模型名，在设置里替换）` : '';
      throw new Error(`Gemini 生图失败（HTTP ${r.status}）${hint}：${text.slice(0, 260)}`);
    }
    const j = JSON.parse(text);
    const respParts = j?.candidates?.[0]?.content?.parts || [];
    const imgPart = respParts.find((p) => p.inlineData?.data);
    if (!imgPart) throw new Error('Gemini 接口未返回图片数据，请检查模型名是否支持图像输出：' + text.slice(0, 200));
    fs.writeFileSync(outRawPath, Buffer.from(imgPart.inlineData.data, 'base64'));
    return { engine: 'gemini', model };
  }

  // 引擎 4：OpenAI 兼容图像接口（gpt-image-2.5 等）
  // 有参考图（真人照、风格样板、基准封面）时走 /images/edits 把图一起传上去，否则真人模式会画成陌生人
  if (engine === 'openai') {
    if (!keys.openaiImageApiKey) throw new Error('尚未配置 OpenAI 生图 API Key：请在右上角「API 与引擎设置」填入');
    const baseUrl = String(cfg.openaiImageBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = String(cfg.openaiImageModel || 'gpt-image-2.5-sunburst').trim();
    const rm = RATIO_META[ratioKey] || RATIO_META.v34;
    const exactSize = (cfg.openaiImageSizeMap || OPENAI_EXACT_SIZES)[ratioKey];
    const stdSize = rm.isHoriz ? '1536x1024' : '1024x1536';
    const imgs = await Promise.all(refImagePaths.filter((p) => fs.existsSync(p)).map((p) => fileToResizedJpegBuffer(runCmd, p, 1500)));
    const auth = { Authorization: `Bearer ${keys.openaiImageApiKey}` };
    const call = (size, promptText, withRefs) => {
      if (withRefs && imgs.length) {
        const form = new FormData();
        form.append('model', model);
        form.append('prompt', promptText);
        form.append('size', size);
        form.append('n', '1');
        imgs.forEach((x, i) => form.append('image[]', new Blob([x.buf], { type: x.mime }), `ref_${i + 1}.jpg`));
        return fetch(`${baseUrl}/images/edits`, { method: 'POST', signal: AbortSignal.timeout(cfg.timeoutMs || 180000), headers: auth, body: form });
      }
      return fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        signal: AbortSignal.timeout(cfg.timeoutMs || 180000),
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt: promptText, size, n: 1 }),
      });
    };

    let size = exactSize || stdSize;
    let promptText = prompt;
    let withRefs = imgs.length > 0;
    let r = await call(size, promptText, withRefs);
    let text = await r.text();
    // 有的模型只认 1024x1536 / 1536x1024 这几档：退回标准尺寸，并提前告诉模型哪些边会被裁掉
    if (!r.ok && r.status === 400 && size !== stdSize && /size/i.test(text)) {
      size = stdSize;
      promptText = `${prompt}\n\n${cropSafeHint(ratioKey, stdSize)}`;
      r = await call(size, promptText, withRefs);
      text = await r.text();
    }
    // 部分「OpenAI 兼容」接口没有 /images/edits
    if (!r.ok && withRefs && (r.status === 404 || r.status === 405)) {
      if (info?.portraitMode && info.portraitMode !== 'none') {
        throw new Error('当前 OpenAI 兼容接口不支持带参考图生图（/images/edits），真人出镜会画成陌生人。请换 Seedream / Gemini，或改用「无需真人出镜」');
      }
      withRefs = false;
      r = await call(size, promptText, false);
      text = await r.text();
    }
    if (!r.ok) throw new Error(`OpenAI 生图失败（HTTP ${r.status}）：${text.slice(0, 260)}`);
    const j = JSON.parse(text);
    const item = j?.data?.[0];
    if (!item) throw new Error('OpenAI 生图未返回图片');
    let buf;
    if (item.b64_json) buf = Buffer.from(item.b64_json, 'base64');
    else if (item.url) {
      const dl = await fetch(item.url, { signal: AbortSignal.timeout(60000) });
      buf = Buffer.from(await dl.arrayBuffer());
    } else throw new Error('返回中无图片内容');
    fs.writeFileSync(outRawPath, buf);
    return { engine: 'openai', model, usedRefs: withRefs, size };
  }

  throw new Error(`未知的生图引擎：${engine}`);
}

const srtTime = (sec) => {
  const ms = Math.max(0, Math.round(Number(sec || 0) * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

// 把各家接口的返回统一成 SRT：本来就是 SRT 直接用；verbose_json 用分段时间轴；只有纯文字就整段放在开头
export function cloudTranscriptToSrt(body) {
  const t = String(body || '').replace(/^\uFEFF/, '').trim();
  if (/^\d+\s*\r?\n\s*\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(t)) return t;
  let j;
  try { j = JSON.parse(t); } catch { j = { text: t }; }
  const segs = (Array.isArray(j?.segments) ? j.segments : []).filter((x) => String(x?.text || '').trim() && Number.isFinite(Number(x.start)));
  if (segs.length) {
    return segs.map((x, i) => `${i + 1}\n${srtTime(x.start)} --> ${srtTime(Number.isFinite(Number(x.end)) ? x.end : Number(x.start) + 5)}\n${String(x.text).trim()}\n`).join('\n');
  }
  const text = String(j?.text || '').trim();
  return text ? `1\n00:00:00,000 --> 00:00:10,000\n${text}\n` : '';
}

// 各家支持的返回格式不一样：OpenAI whisper-1 能直接给 SRT；Groq 不支持 SRT，但 verbose_json 带分段时间；
// gpt-4o 系列转写模型只给 json（纯文字，没有时间轴）。所以依次尝试，接口回 400/422（多半是格式不支持）才换下一种。
export async function transcribeViaCloudWhisper({ cfg, keys, audioPath, repoRoot = '' }) {
  if (!keys.whisperApiKey) return null;
  const { baseUrl, model } = resolveWhisperEndpoint(cfg, repoRoot);
  const buf = fs.readFileSync(audioPath);
  const isMp3 = audioPath.toLowerCase().endsWith('.mp3');
  let lastErr = '', lastStatus = 0;
  for (const format of ['srt', 'verbose_json', 'json']) {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: isMp3 ? 'audio/mpeg' : 'audio/mp4' }), isMp3 ? 'audio.mp3' : 'audio.m4a');
    form.append('model', model);
    form.append('language', 'zh');
    form.append('response_format', format);
    const r = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      signal: AbortSignal.timeout(300000),
      headers: { Authorization: `Bearer ${keys.whisperApiKey}` },
      body: form,
    });
    const text = await r.text();
    if (r.ok) {
      const srt = cloudTranscriptToSrt(text);
      if (srt) return srt;
      lastErr = `接口返回了空内容（${format}）`;
      continue;
    }
    lastStatus = r.status;
    lastErr = `HTTP ${r.status}：${text.slice(0, 200)}`;
    if (r.status !== 400 && r.status !== 422) break;
  }
  const hint = [401, 403].includes(lastStatus) ? '（Key 不对或没开通，请检查「API 与账号设置」第 3 步）'
    : lastStatus === 404 ? '（接口地址或模型名不对，请检查「API 与账号设置」第 3 步）' : '';
  throw new Error(`云端转写失败${hint}：${lastErr}`);
}
