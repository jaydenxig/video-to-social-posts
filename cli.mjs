#!/usr/bin/env node
// Video Publish Hub · AI Agent 命令行驱动器（支持 Claude Code / Gemini / Antigravity / Cursor / Codex）
import fs from 'node:fs';
import path from 'node:path';
import {
  REPO_ROOT,
  STYLE_PRESETS,
  loadConfig,
  saveLocalConfig,
  loadPlatforms,
  loadAccount,
  loadCoverCopyRules,
  listIds,
  listSavedPortraits,
  epDir,
  readInfo,
  writeInfo,
  renameEp,
  cleanTag,
  sanitize,
  intakeVideoFile,
  captureCustomFrame,
  saveFrameToPortraitLibrary,
  generateCopyForEp,
  generateCoversForEp,
  importExternalCoverImage,
  buildRefImageListForRatio,
  promptForEpRatio,
  requiredCoverRatiosForPlatforms,
  buildMaterials,
  syncCoversToOutputs,
  customRefInfo,
  getPaths,
  CUSTOM_REFS_MISSING,
} from './lib/core.mjs';

function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[k] = next; i++; }
      else flags[k] = true;
    } else pos.push(a);
  }
  return { cmd: pos[0] || 'help', rest: pos.slice(1), flags };
}

const outJson = (obj) => console.log(JSON.stringify(obj, null, 2));

async function main() {
  const { cmd, rest, flags } = parseArgs(process.argv.slice(2));

  if (cmd === 'help' || flags.help || cmd === '--help') {
    console.log(`Video Publish Hub CLI（开源作者：赢政用AI / Jayden）

用法：
  1) 查看内置 8 套封面风格预设：
     node cli.mjs styles

  2) 第一步（收片 + 转文字 + 抽帧并生成 #1~#8 编号九宫格选图板）：
     node cli.mjs intake <视频路径> [--srt 字幕.srt] [--ep 24] [--portrait-mode frame|saved|none] [--style burst_dark|custom] [--consistency consistent|varied] [--platforms douyin,xiaohongshu,bilibili,shipinhao,youtube]

  3) 第二步（锁定用户挑选的出镜头像，或设为无需真人/常驻头像）：
     node cli.mjs choose --ep <epId> [--pick 1..8 | --time <秒数> | --saved <常驻头像文件名> | --none] [--save-to-library <保存名>] [--remember-default]

  4) 第三步（写入/生成多平台文案与封面方案，并输出各尺寸完整生图提示词与参考图路径）：
     node cli.mjs prepare --ep <epId> [--use-llm | --copy-json <json文件>] [--style <styleId>] [--consistency consistent|varied] [--platforms douyin,...] [--hint "额外要求"]

  5) 第四步 A（调用已配置的生图 API 或免 API 本地 HTML 引擎直接出图归档）：
     node cli.mjs generate-covers --ep <epId> [--provider seedream|gemini|openai|local_html] [--keys v34,v916,h43,h169] [--hint "额外画面要求"]

  6) 第四步 B（若由 AI Agent 自身生图工具画好了原图，导入自动裁切并同步到下载目录）：
     node cli.mjs import-cover --ep <epId> --file <图片路径> [--key v34|v916|h43|h169]

  7) 一键全自动直出（适合无需真人 --portrait-mode none 或已配置常驻头像 saved）：
     node cli.mjs oneclick <视频路径> [--srt 字幕.srt] [--portrait-mode none|saved] [--style geek_cli] [--consistency consistent|varied] [--provider seedream|gemini|openai|local_html] [--platforms douyin]
`);
    return;
  }

  if (cmd === 'styles') {
    outJson({
      styles: STYLE_PRESETS.map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        supportsPortrait: s.supportsPortrait,
        supportsLocalHtml: s.supportsLocalHtml,
        refPreview: s.isCustom
          ? customRefInfo().map((c) => path.join(getPaths().customRefs, c.file))
          : path.join(REPO_ROOT, 'presets', s.refPortraitVert),
        desc: s.isCustom ? `${s.desc}（样板放在：${getPaths().customRefs}）` : s.desc,
      })),
      overviewImage: path.join(REPO_ROOT, 'presets', 'styles-overview.jpg'),
    });
    return;
  }

  if (cmd === 'list') {
    outJson({
      episodes: listIds().map((id) => {
        const i = readInfo(id);
        return { id, date: i.date, ep: i.ep, name: i.name, portraitMode: i.portraitMode, chosen: i.chosen, styleId: i.styleId, consistencyMode: i.consistencyMode, covers: Object.keys(i.covers || {}) };
      }),
      savedPortraits: listSavedPortraits(),
    });
    return;
  }

  if (cmd === 'intake') {
    const videoPath = rest[0] || flags.video;
    if (!videoPath) throw new Error('请提供视频路径：node cli.mjs intake <视频路径>');
    const docs = [flags.srt, flags.doc].filter(Boolean);
    const plats = typeof flags.platforms === 'string' ? flags.platforms.split(',').map((s) => s.trim()).filter(Boolean) : null;
    const epId = await intakeVideoFile({
      videoPath: path.resolve(videoPath),
      docPaths: docs.map((p) => path.resolve(p)),
      moveSource: false,
      epOverride: flags.ep ? parseInt(flags.ep, 10) : null,
      portraitMode: typeof flags['portrait-mode'] === 'string' ? flags['portrait-mode'] : null,
      styleId: typeof flags.style === 'string' ? flags.style : null,
      consistencyMode: typeof flags.consistency === 'string' ? flags.consistency : null,
      selectedPlatforms: plats,
    });
    const d = epDir(epId);
    const info = readInfo(epId);
    const sheet = path.join(d, '候选截图', '候选一览.jpg');
    const needsPick = info.portraitMode === 'frame' && !info.chosen;
    outJson({
      ok: true,
      epId,
      epDir: d,
      transcriptPath: path.join(d, '文字稿.txt'),
      portraitMode: info.portraitMode,
      chosen: info.chosen,
      contactSheetPath: fs.existsSync(sheet) ? sheet : '',
      candidates: (info.frames || []).map((f, idx) => ({ pick: idx + 1, file: f, path: path.join(d, '候选截图', f) })),
      savedPortraits: listSavedPortraits(),
      needsUserPortraitChoice: needsPick,
      instructionForAgent: needsPick
        ? '【必停关卡】请先把 contactSheetPath（候选一览.jpg）展示给用户，请用户回复编号 #1~#N 挑一张满意的出镜头像（或回复“不要人脸”/“截某秒”/“用常驻头像”），严禁 AI 私自替用户盲选后直接生图！'
        : '出镜模式已就绪，可继续执行 prepare 与生图步骤。',
    });
    return;
  }

  if (cmd === 'choose') {
    const id = flags.ep;
    if (!id) throw new Error('请指定 --ep <epId>');
    let info = readInfo(id);
    if (flags.none) {
      info.portraitMode = 'none';
      info.chosen = '';
      writeInfo(id, info);
    } else if (flags.time !== undefined) {
      info = await captureCustomFrame(id, parseFloat(flags.time));
    } else if (typeof flags.saved === 'string') {
      const sp = listSavedPortraits();
      if (!sp.includes(flags.saved)) throw new Error(`常驻头像库中没有 ${flags.saved}，可选：${sp.join(', ') || '（空）'}`);
      info.portraitMode = 'saved';
      info.chosen = flags.saved;
      writeInfo(id, info);
    } else if (flags.pick !== undefined || flags.frame) {
      let target = flags.frame;
      if (flags.pick !== undefined) {
        const idx = parseInt(flags.pick, 10) - 1;
        if (idx < 0 || idx >= (info.frames || []).length) throw new Error(`编号超出范围（可选 1 ~ ${info.frames.length}）`);
        target = info.frames[idx];
      }
      if (!info.frames.includes(target)) throw new Error(`候选截图中没有 ${target}`);
      info.portraitMode = 'frame';
      info.chosen = target;
      writeInfo(id, info);
    }

    let savedAs = '';
    if (flags['save-to-library'] && info.portraitMode === 'frame' && info.chosen) {
      const label = typeof flags['save-to-library'] === 'string' ? flags['save-to-library'] : '';
      savedAs = saveFrameToPortraitLibrary(id, info.chosen, label);
    }
    if (flags['remember-default']) {
      const patch = { defaultPortraitMode: info.portraitMode };
      if (savedAs) patch.defaultSavedPortrait = savedAs;
      else if (info.portraitMode === 'saved' && info.chosen) patch.defaultSavedPortrait = info.chosen;
      saveLocalConfig(patch);
    }
    buildMaterials(id);
    outJson({ ok: true, epId: id, portraitMode: info.portraitMode, chosen: info.chosen, savedToLibrary: savedAs });
    return;
  }

  if (cmd === 'prepare') {
    let id = flags.ep;
    if (!id) throw new Error('请指定 --ep <epId>');
    let info = readInfo(id);
    if (typeof flags.style === 'string') info.styleId = flags.style;
    if (typeof flags.consistency === 'string') info.consistencyMode = flags.consistency;
    if (typeof flags['portrait-mode'] === 'string') info.portraitMode = flags['portrait-mode'];
    if (typeof flags.platforms === 'string') {
      info.selectedPlatforms = flags.platforms.split(',').map((s) => s.trim()).filter(Boolean);
    }
    writeInfo(id, info);

    if (typeof flags['copy-json'] === 'string') {
      // 由 AI Agent 自身撰写好文案与封面 JSON 直接注入（无需额外配 DeepSeek Key 也能跑！）
      const data = JSON.parse(fs.readFileSync(path.resolve(flags['copy-json']), 'utf8'));
      const P = loadPlatforms();
      info = readInfo(id);
      if (data.name) info.name = sanitize(data.name) || info.name;
      if (Array.isArray(data.chapters)) info.chapters = data.chapters;
      if (data.cover) {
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
      if (data.platforms) {
        for (const p of P.platforms) {
          const got = data.platforms[p.id];
          if (!got) continue;
          let desc = String(got.desc || '').trim();
          if (p.chapters && info.chapters?.length && !desc.includes('00:00')) {
            desc += `\n\n${info.chapters.map((c) => `${c.t} ${c.title}`).join('\n')}`;
          }
          info.platforms[p.id] = {
            title: String(got.title || '').trim(),
            desc,
            tags: [...new Set((got.tags || []).map(cleanTag).filter(Boolean))].slice(0, p.tagsMax),
          };
        }
      }
      info.writtenBy = 'ai-agent';
      writeInfo(id, info);
      id = renameEp(id, info);
      buildMaterials(id);
    } else if (flags['use-llm']) {
      id = await generateCopyForEp(id, { hint: typeof flags.hint === 'string' ? flags.hint : '' });
    } else {
      // 仅输出规则与文字稿，供 AI Agent 阅读生成，或读取现有方案生成提示词
      buildMaterials(id);
    }

    const finalInfo = readInfo(id);
    const C = loadPlatforms().covers;
    const ratios = requiredCoverRatiosForPlatforms(finalInfo.selectedPlatforms);
    const coverTasks = ratios.map((k) => {
      const { refs } = buildRefImageListForRatio(id, k);
      return {
        key: k,
        label: C[k].label,
        targetSize: `${C[k].w}x${C[k].h}`,
        refPaths: refs,
        prompt: promptForEpRatio(id, k, typeof flags.hint === 'string' ? flags.hint : ''),
      };
    });

    outJson({
      ok: true,
      epId: id,
      epDir: epDir(id),
      transcriptPath: path.join(epDir(id), '文字稿.txt'),
      accountRules: loadAccount(),
      coverCopyRules: loadCoverCopyRules(),
      hasCopy: Object.keys(finalInfo.platforms || {}).length > 0,
      coverPlan: finalInfo.cover,
      selectedPlatforms: finalInfo.selectedPlatforms,
      coverTasks,
      ...(coverTasks.length && buildRefImageListForRatio(id, ratios[0]).customMissing ? { warning: CUSTOM_REFS_MISSING } : {}),
    });
    return;
  }

  if (cmd === 'generate-covers') {
    const id = flags.ep;
    if (!id) throw new Error('请指定 --ep <epId>');
    const keys = typeof flags.keys === 'string' ? flags.keys.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = await generateCoversForEp(id, {
      keys,
      extraHint: typeof flags.hint === 'string' ? flags.hint : '',
      provider: typeof flags.provider === 'string' ? flags.provider : '',
    });
    const sync = syncCoversToOutputs(id, res.ok);
    outJson({ ok: true, epId: id, generated: res.ok, errors: res.errors, warnings: res.warnings, synced: sync, publishHtml: path.join(epDir(id), '发布.html') });
    return;
  }

  if (cmd === 'import-cover') {
    const id = flags.ep, file = flags.file;
    if (!id || !file) throw new Error('用法：node cli.mjs import-cover --ep <epId> --file <图片路径> [--key v34|v916|h43|h169]');
    const made = await importExternalCoverImage(id, path.resolve(file), path.basename(file), typeof flags.key === 'string' ? flags.key : '');
    const sync = syncCoversToOutputs(id, made);
    outJson({ ok: true, epId: id, importedKeys: made, synced: sync, publishHtml: path.join(epDir(id), '发布.html') });
    return;
  }

  if (cmd === 'oneclick') {
    const videoPath = rest[0] || flags.video;
    if (!videoPath) throw new Error('用法：node cli.mjs oneclick <视频路径> [--srt 字幕.srt] [--portrait-mode none|saved] [--style geek_cli] [--provider seedream|gemini|openai|local_html]');
    const cfg = loadConfig();
    const pMode = typeof flags['portrait-mode'] === 'string' ? flags['portrait-mode'] : (cfg.defaultPortraitMode !== 'frame' ? cfg.defaultPortraitMode : 'none');
    if (pMode === 'frame') {
      throw new Error('oneclick 一键无打断模式需要 --portrait-mode none（无需真人）或 --portrait-mode saved（常驻头像）；若需从本期视频挑头像请先跑 intake -> choose');
    }
    const docs = [flags.srt, flags.doc].filter(Boolean);
    const plats = typeof flags.platforms === 'string' ? flags.platforms.split(',').map((s) => s.trim()).filter(Boolean) : null;
    let id = await intakeVideoFile({
      videoPath: path.resolve(videoPath),
      docPaths: docs.map((p) => path.resolve(p)),
      moveSource: false,
      epOverride: flags.ep ? parseInt(flags.ep, 10) : null,
      portraitMode: pMode,
      styleId: typeof flags.style === 'string' ? flags.style : null,
      consistencyMode: typeof flags.consistency === 'string' ? flags.consistency : null,
      selectedPlatforms: plats,
    });
    id = await generateCopyForEp(id, { hint: typeof flags.hint === 'string' ? flags.hint : '' });
    const covRes = await generateCoversForEp(id, {
      provider: typeof flags.provider === 'string' ? flags.provider : '',
      extraHint: typeof flags['cover-hint'] === 'string' ? flags['cover-hint'] : '',
    });
    const sync = syncCoversToOutputs(id, covRes.ok);
    outJson({
      ok: true,
      epId: id,
      epDir: epDir(id),
      generatedCovers: covRes.ok,
      errors: covRes.errors,
      warnings: covRes.warnings,
      synced: sync,
      publishHtml: path.join(epDir(id), '发布.html'),
    });
    return;
  }

  throw new Error(`未知命令：${cmd}（运行 node cli.mjs --help 查看帮助）`);
}

main().catch((e) => {
  console.error(JSON.stringify({ ok: false, error: String(e.message || e) }, null, 2));
  process.exit(1);
});
