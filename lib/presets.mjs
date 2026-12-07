// 8 套内置封面风格库 + 「真人 / 常驻头像 / 无需真人」三态构图 + 「保持高度一致 / 相似有变化」双档提示词引擎 + 免 API 本地高清 HTML 封面渲染器
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RATIO_META = {
  v34: {
    label: '竖版 3:4（小红书 / 视频号 / 抖音主页）',
    w: 1080, h: 1440, isHoriz: false,
    layoutPortrait: '竖版 3:4 构图：大字两行主标题与副标题胶囊占画面上半区（约 5%~44%），右下角放真人出镜半身像（带清晰白色贴纸描边，脸部完整绝不被文字遮挡），左侧垂直排列清单要点，左下角放核心 3D 视觉道具，右下角人物胸前叠放重点短签。',
    layoutNoFace: '竖版 3:4 无真人纯视觉构图（画面中 0 人脸、0 人物、0 手部）：上半区（约 5%~44%）居中或左对齐排布超大双行主标题、右上角印章与副标题条；下半区释放全部空间，左侧排要点清单（极简风可省略清单），中下部至右侧大气摆放放大的核心 3D 视觉道具/终端/图表主视觉，底角叠放重点短签，重心饱满不空洞。',
  },
  v916: {
    label: '竖版 9:16（抖音全屏）',
    w: 1080, h: 1920, isHoriz: false,
    layoutPortrait: '竖版 9:16 抖音全屏安全区构图：顶部留出约 12% 背景安全留白，主标题、副标题、清单、3D 视觉道具与右下角白描边真人人像紧凑排布在纵向 12%~83% 核心安全区内（兼顾抖音个人主页 3:4 网格裁切不切脸不切字），底部 17% 留作深色/干净背景或衣服自然下延，绝不放任何文字以免被抖音底部文案遮挡。',
    layoutNoFace: '竖版 9:16 抖音全屏无真人安全区构图（0 人脸、0 人物、0 手部）：顶部留出约 12% 安全留白、底部留出约 17% 安全留白避开抖音文案栏；所有主标题、副标题、核心放大 3D 道具/终端/图表与短签完整紧凑排布在画面中部 12%~83% 黄金安全区内（兼顾主页 3:4 网格裁切）。',
  },
  h169: {
    label: '横版 16:9（YouTube 宽屏）',
    w: 1920, h: 1080, isHoriz: true,
    layoutPortrait: '横版 16:9 宽屏构图：左侧约 34% 放白描边真人半身像（可自然伸手指向右侧核心主题），右侧约 66% 上半放超大双行主标题、右上角印章与副标题条，下半左放清单要点与底角短签、下半右放核心 3D 视觉道具；四周留约 5% 安全边距。',
    layoutNoFace: '横版 16:9 宽屏无真人构图（0 人脸、0 人物、0 手部）：采用左右黄金分栏或居中聚焦宽屏排版——左侧约 52% 放超大双行主标题、副标题条与要点短签，右侧约 48% 放大展示高细节 3D 核心视觉道具/终端界面/对比图表，四周留约 6% 安全边距。',
  },
  h43: {
    label: '横版 4:3（B站封面）',
    w: 1440, h: 1080, isHoriz: true,
    layoutPortrait: '横版 4:3 饱满构图：左侧约 36% 放白描边真人半身像（面容清晰明亮、自然指向右侧），右侧约 64% 紧凑排布超大双行主标题、右上角印章、副标题胶囊、清单要点与右下角核心 3D 道具；四周留约 5% 安全边距绝不贴边裁切。',
    layoutNoFace: '横版 4:3 无真人饱满构图（0 人脸、0 人物、0 手部）：上半区排布超大双行主标题、印章与副标题胶囊条，下半区居中或左右分栏放大展示核心 3D 视觉道具/对比卡片/数据图表与要点短签，四周留约 5% 安全边距。',
  },
};

export const STYLE_PRESETS = [
  {
    id: 'burst_dark',
    name: '01 · 暗夜暖光斑实测爆款',
    category: '经典高点击（支持真人 / 无真人）',
    supportsPortrait: true,
    supportsLocalHtml: false,
    refPortraitVert: '01_burst_portrait_dark.jpg',
    refPortraitHoriz: '02_burst_portrait_bright.jpg',
    refNoFace: '04_burst_noface_3d.jpg',
    desc: '深色虚化城市暖光斑夜景 + 白/黄微斜粗黑描边超大字 + 亮黄手绘刷漆笔触底 + 正红副标题条 + 黑底荧光绿勾清单 + 3D 电脑/卡片道具。',
    styleRules: '背景为深色虚化暖光斑夜景，主体层次分明；主标题第一行纯白粗斜体配粗黑描边硬阴影，第二行亮黄粗斜体配粗黑描边并垫粗粝亮黄手绘刷漆笔触底；紧下方正红圆角胶囊副标题条；右上角做旧正红双边框斜角印章；黑底白字圆角条配荧光绿圆形白对勾 ✓ 列出要点；底角亮黄刷漆短签带手绘红下划线；空闲区放精致 3D MacBook/手机界面与浮动小卡片并用黄色手绘弯曲箭头串联。',
  },
  {
    id: 'burst_bright',
    name: '02 · 明快影棚干货爆款',
    category: '经典高点击（支持真人 / 无真人）',
    supportsPortrait: true,
    supportsLocalHtml: false,
    refPortraitVert: '01_burst_portrait_dark.jpg',
    refPortraitHoriz: '02_burst_portrait_bright.jpg',
    refNoFace: '04_burst_noface_3d.jpg',
    desc: '清新浅蓝白高质感室内虚化背景 + 纯白黑边首行字 + 正红黄刷漆底次行字 + 黑底黄白字胶囊条 + 3D 道具。',
    styleRules: '背景为明亮清爽的浅蓝白高质感影棚/室内虚化背景；主标题第一行纯白超大粗斜体配粗黑描边，第二行正红超大粗斜体配白黑双描边并垫亮黄色手绘刷漆底；副标题为黑底圆角胶囊（重点数字亮黄、其余纯白）；配黑底荧光绿勾清单条、右上角做旧红框印章、底角黄刷漆红下划线短签与精致 3D 科技道具。',
  },
  {
    id: 'story_proof',
    name: '03 · 亲历故事 + 证据高亮',
    category: '亲历热点 / 踩坑复盘',
    supportsPortrait: true,
    supportsLocalHtml: false,
    refPortraitVert: '03_story_proof_portrait.jpg',
    refPortraitHoriz: '03_story_proof_portrait.jpg',
    refNoFace: '04_burst_noface_3d.jpg',
    desc: '把官方邮件、后台截图、报错弹窗或账单数字作为核心证据放大展示并用荧光黄高亮关键词，故事感与可信度拉满。',
    styleRules: '明快高对比度背景；把本期最关键的「真实证据界面」（如电脑屏幕上的邮件通知、审核通过页、账单明细或关键通知弹窗）清晰放大摆在视觉焦点位置，并用亮黄色荧光笔高亮其中最核心的一个词或数字；主标题双行超大粗斜体（第二行正红大字垫亮黄刷漆底），配黑底高对比副标题条、2~3 条绿勾关键步骤与做旧红印章。',
  },
  {
    id: 'noface_3d',
    name: '04 · 3D 实物设备爆款（无真人）',
    category: '无需真人出镜',
    supportsPortrait: false,
    supportsLocalHtml: false,
    refPortraitVert: '04_burst_noface_3d.jpg',
    refPortraitHoriz: '04_burst_noface_3d.jpg',
    refNoFace: '04_burst_noface_3d.jpg',
    desc: '不出镜首选：深色高对比暖光斑底 + 超大双行刷漆爆款字 + 放大版 3D 笔记本/手机发光界面与立体悬浮图标。',
    styleRules: '纯视觉无真人海报（0人脸0人手）：深色高对比暖光斑背景，上半区超大粗斜体双行标题（白字+亮黄刷漆底黄字）与正红副标题胶囊、右上角正红印章；下半区左侧排黑底绿勾清单，中右下大幅放大 3D 银灰 MacBook/设备屏幕（屏幕内用超大发光符号、清晰大词与彩色上升柱状折线图展示主题，严禁细小模糊乱码字），周围环绕 3D 磨砂质感功能图标与黄色手绘箭头。',
  },
  {
    id: 'geek_cli',
    name: '05 · 极客终端极简风（支持免API直出）',
    category: '无需真人 · 极简科技',
    supportsPortrait: false,
    supportsLocalHtml: true,
    localTemplate: 'cli',
    refPortraitVert: '05_geek_cli_minimal.jpg',
    refPortraitHoriz: '05_geek_cli_minimal.jpg',
    refNoFace: '05_geek_cli_minimal.jpg',
    desc: '深炭黑科技网格 + 红青霓虹微错位大字 + C 位超大发光终端窗口（>_ CLI / 核心命令），砍掉一切冗余碎卡片。',
    styleRules: '极简暗黑开发者海报风格（无真人、无碎卡片、无繁琐绿勾列表）：深炭黑细微网格背景配青色与玫红双色柔和极光晕；上方仅放两行极粗斜体大字（首行纯白带轻微红青色差发光，次行亮黄斜切色块黑粗字）；画面中心C位仅放一个精致暗色磨砂 macOS 终端大窗口（红黄绿三圆点顶栏），窗口正中超大发光符号与核心英文/短词（如 >_ CLI 或产品核心词）配底部一行简洁胶囊命令提示。',
  },
  {
    id: 'versus_pk',
    name: '06 · 红蓝 PK 对抗测评（支持免API直出）',
    category: '无需真人 · 横评对比',
    supportsPortrait: false,
    supportsLocalHtml: true,
    localTemplate: 'pk',
    refPortraitVert: '06_versus_pk_battle.jpg',
    refPortraitHoriz: '06_versus_pk_battle.jpg',
    refNoFace: '06_versus_pk_battle.jpg',
    desc: '深蓝 vs 暗红斜切对抗背景 + 中央醒目黄色 VS 圆章 + 左右双卡片核心指标正面交锋，适合横评与二选一。',
    styleRules: '高张力红蓝双色斜切分屏 PK 对抗海报：背景左深蓝、右暗红，中间一道亮黄闪电斜线劈开；上半区超大粗斜体主标题与亮黄底黑字悬念次标题，紧接深色圆角对比维度条；下半区左右对称两张暗色高质感对比大卡（分别展示对比双方醒目大图标/名称与 3 项核心指标对比），正中央叠放亮黄黑边圆形「VS」徽章，底部配亮黄结论短签。',
  },
  {
    id: 'editorial_note',
    name: '07 · 清爽奶油杂志笔记（支持免API直出）',
    category: '无需真人 · 小红书/知识深度',
    supportsPortrait: false,
    supportsLocalHtml: true,
    localTemplate: 'editorial',
    refPortraitVert: '07_editorial_note_clean.jpg',
    refPortraitHoriz: '07_editorial_note_clean.jpg',
    refNoFace: '07_editorial_note_clean.jpg',
    desc: '温暖奶油米白点阵纸感底 + 高级粗衬线/宋体大标题 + 荧光黄手写划重点 + 硬阴影白底步骤卡，清爽耐看无 AI 油腻感。',
    styleRules: '干净高级的纸质杂志编辑风（Editorial Note）：温暖奶油米白细点阵背景（#F6F3EC），顶部极简细黑分割线与砖红分类小胶囊标签；主标题采用厚重高质感中文粗宋体/衬线黑字，核心关键词下方垫一笔亮黄色荧光马克笔涂抹高亮；下方一张干净纯白圆角大卡片（粗黑描边 + 右下硬黑投影），内列 01/02/03 编号步骤要点，右下角配一枚砖红斜角印章，整体极简高级、留白讲究。',
  },
  {
    id: 'business_chart',
    name: '08 · 商业数据账单图表（支持免API直出）',
    category: '无需真人 · 商业/财经/成本拆解',
    supportsPortrait: false,
    supportsLocalHtml: true,
    localTemplate: 'chart',
    refPortraitVert: '08_business_data_chart.jpg',
    refPortraitHoriz: '08_business_data_chart.jpg',
    refNoFace: '08_business_data_chart.jpg',
    desc: '深海蓝金质感底 + 流金渐变标题大字 + 直观对比柱状/趋势图大卡与底部 3 项核心成本指标，适合商业与搞钱拆解。',
    styleRules: '深海流金商业数据可视化海报：深海暗蓝（#081324）配柔和金/蓝光晕背景；顶部琥珀金细框分类胶囊；主标题首行纯白极粗黑体、次行亮金橙渐变发光大字，配浅灰白一句话副标题；下半区一张深蓝磨砂玻璃数据图表大卡，内含醒目绿色百分比/核心结论数字、四柱阶梯对比图（主角柱体呈亮金发光高亮，其余呈蓝色渐变）及底部三格关键数据胶囊。',
  },
  {
    // 用户自己上传的样板封面（存在 workspace/0_自定义参考封面），只有选了这一套才会用
    id: 'custom',
    name: '★ 我的样板（用你自己上传的封面当参考）',
    category: '自定义 · 真人 / 无真人都可以',
    isCustom: true,
    supportsPortrait: true,
    supportsLocalHtml: false,
    refPortraitVert: '',
    refPortraitHoriz: '',
    refNoFace: '',
    desc: '上传你自己做过、数据好的封面（竖版、横版各一张最好），AI 会照着它的版式和配色画新一期。',
    styleRules: '完全以用户上传的样板封面为准：学习它的版式结构、标题字号占比、字体与描边、标题底块和标签条等装饰、配色、背景质感和画面重心，做成与样板同一个系列的新一期封面；样板里的旧文字一律换成本期文字。',
  },
];

// 「风格相似但有变化」模式的 4 套构图与色彩创意微变池
const VARIATION_POOL = [
  {
    name: '左主右字 · 电光青黄撞色',
    guide: '【本期创意变化要求】：在保持高点击清晰大字质感的前提下，调整构图与色调——主视觉道具/人物与文字采用和参考图相反的左右镜像站位；背景改用深邃暗蓝科技冷光斑，主强调色采用「纯白 + 电光亮黄 + 青色发光点缀」，带来明显新鲜感。',
  },
  {
    name: '居中巨物 · 活力橙红高反差',
    guide: '【本期创意变化要求】：采用「上大字 + 下居中巨物聚焦」的对称张力构图；背景采用暗黑暖橙电影感柔光，主标题采用纯白配活力亮橙黄刷漆色块与黑色粗描边，核心 3D 道具在画面正中偏下放大突出，更具视觉压迫感。',
  },
  {
    name: '明快浅底 · 墨黑正红杂志冲击',
    guide: '【本期创意变化要求】：将背景切换为高亮度浅灰白渐变高质感影棚底（区别于深色底），大字改用「墨黑粗斜体 + 正红大字垫亮黄手绘笔触底」，信息条采用深墨黑圆角胶囊配荧光绿亮点，画面明亮清爽一眼跳出信息流。',
  },
  {
    name: '对角分割 · 赛博紫金高能风',
    guide: '【本期创意变化要求】：背景引入微妙的对角线明暗冷暖分割（深紫蓝与暗金暖光交汇），标题略带更有动感的微仰斜角，副标题与道具周围加入利落的几何高光边框与动态箭头，保持极高可读性的同时呈现不同以往的封面节奏。',
  },
];

// 「我的样板」不套内置风格的固定站位，只给通用的画幅和安全区要求
const CUSTOM_LAYOUT = {
  v34: '竖版 3:4：照样板的构图在新画幅里重新排版，文字和人物离四边留出约 5% 安全边距。',
  v916: '竖版 9:16 抖音全屏：照样板的构图重新排版；顶部约 12%、底部约 17% 不放任何文字（会被抖音界面挡住），主要内容放在中间 12%~83% 的区域，兼顾主页 3:4 裁切不切脸不切字。',
  h169: '横版 16:9：照样板的构图在宽画幅里重新排版，四周留出约 5% 安全边距。',
  h43: '横版 4:3：照样板的构图重新排版，四周留出约 5% 安全边距，不要贴边。',
};

export function getPresetById(styleId) {
  return STYLE_PRESETS.find((s) => s.id === styleId) || STYLE_PRESETS[0];
}

export function pickPresetRefFile(preset, ratioKey, portraitMode) {
  const isHoriz = Boolean(RATIO_META[ratioKey]?.isHoriz);
  if (portraitMode === 'none' || !preset.supportsPortrait) return preset.refNoFace;
  return isHoriz ? preset.refPortraitHoriz : preset.refPortraitVert;
}

function hashSeed(str) {
  let h = 0;
  for (const ch of String(str || '')) h = ((h << 5) - h + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export function buildCoverPrompt({
  info,
  ratioKey = 'v34',
  styleId,
  portraitMode,
  consistencyMode,
  extraHint = '',
  hasPortraitImage = false,
  hasPrevEpisodeRef = false,
  hasBaseRef = false,
  baseLabel = '',
}) {
  const c = info.cover || {};
  const rm = RATIO_META[ratioKey] || RATIO_META.v34;
  const preset = getPresetById(styleId || info.styleId);
  const mode = portraitMode || info.portraitMode || (preset.supportsPortrait ? 'frame' : 'none');
  const usePortrait = mode !== 'none' && hasPortraitImage;
  const cons = consistencyMode || info.consistencyMode || 'consistent';
  const isCustom = Boolean(preset.isCustom);

  const lines = [
    `请帮我生成一张高点击率的中文自媒体视频封面海报，严格按【${rm.label}】比例构图。`,
    '',
  ];

  if (usePortrait) {
    lines.push(
      '参考图说明（务必严格遵守）：',
      '1. 图1 是本期指定的真人出镜照片。封面人物必须是图1里的本人，严格保持五官长相、脸型、发型、眼镜与衣服特征一致，做自然通透的影棚正面打光与清晰好气色优化（切勿把人脸画暗、画灰或画肿），人物外轮廓加清晰干净的白色贴纸描边；彻底清除图1原截图里可能带有的视频字幕和杂乱背景。',
      '2. 后面的参考图是目标封面风格样板。只学习其版式质感、字体描边、刷漆笔触和视觉冲击力；【严禁】照抄参考图里的任何旧文字、旧日期、旧品牌Logo或无关道具！',
      isCustom
        ? '3. 风格样板是用户以前做的封面，里面如果有人物，只用来示意人物的站位和大小；封面人物的长相只以图1为准。'
        : '3. 风格样板里的人物面部已做马赛克处理，只用来示意人物的站位、大小和白色描边效果；封面人物的长相只以图1为准，画面中绝不能出现马赛克。'
    );
  } else {
    lines.push(
      '参考图与【无真人硬红线】（务必严格遵守）：',
      '1. 本期选择【无需真人出镜（纯视觉封面）】模式：画面中【严禁出现任何真人、人脸、人像、人物剪影或人手】（0 人脸、0 人物、0 手部）！',
      '2. 提供的参考图仅用于学习字体排版、高对比配色、刷漆笔触与 3D 道具质感（若参考图里有人物请完全忽略该人物，将其空间释放给放大的核心视觉道具）；【严禁】照抄参考图里的任何旧文字、旧日期或无关品牌Logo！'
    );
  }

  if (hasBaseRef) {
    lines.push(
      `4. 最后一张参考图是本期刚定稿的「${baseLabel || '基准'}」封面：${usePortrait ? '人物的脸、发型、眼镜、衣服和光线，' : ''}文字内容、字体描边、配色和核心道具都必须和它完全一致，只按本张的新画幅重新排版，不要重新设计。`
    );
  }

  lines.push('');
  if (cons === 'consistent') {
    lines.push(
      '【一致性档位：保持高度一致（系列模板强锁定）】：',
      isCustom
        ? '- 严格复刻用户上传样板（及附带的上一期定稿封面，如有）的版式骨架：标题的字号占比、字体与描边、标题底块和标签条等装饰、背景明暗色温以及整体视觉重心都要和样板保持同一系列，让人一眼认出是同一个栏目的连续封面；只替换本期的准确文字与核心视觉道具。'
        : '- 严格复刻参考样板（及附带的上一期定稿封面，如有）的版式骨架：主标题的字号占比、微斜粗描边风格、第二行亮色底块样式、副标题胶囊条位置、背景明暗色温以及整体视觉重心必须与参考样板保持同一系列家族感，让人一眼认出是同一个栏目的连续封面；仅替换本期的准确文字与核心视觉道具。'
    );
    if (hasPrevEpisodeRef) {
      lines.push('- 最后一张参考图是本账号上一期刚发布的定稿封面，请确保本期封面的色调质感与排版节奏和上一期高度统一。');
    }
  } else {
    const vIdx = hashSeed(`${info.ep || ''}_${info.name || ''}_${ratioKey}`) % VARIATION_POOL.length;
    const variation = VARIATION_POOL[vIdx];
    lines.push(
      `【一致性档位：风格相似但有变化（${variation.name}）】：`,
      `- ${variation.guide}`,
      '- 保留该风格类别的高可读性粗体大字与高级质感，但不要死板照搬参考图的同一套站位和同一组颜色。'
    );
  }

  const isMinimal = preset.id === 'geek_cli';
  lines.push(
    '',
    '本期封面必须出现且仅出现以下准确中文文字（一字不差、笔画清晰工整、零错字乱码）：',
    `- 主标题第一行：${c.line1 || '（未填）'}`,
    `- 主标题第二行（最强视觉焦点）：${c.line2 || '（未填）'}`
  );
  if (!isMinimal && c.sub) lines.push(`- 副标题条：${c.sub}`);
  if (!isMinimal && c.badge) lines.push(`- 右上角印章角标：${c.badge}`);
  if (!isMinimal && c.stickers?.length) lines.push(`- 要点列表（2~4条）：${c.stickers.join('、')}`);
  if (!isMinimal && c.bottomTag) lines.push(`- 底角重点短签：${c.bottomTag}`);

  if (c.props) {
    lines.push('', `本期专属核心视觉道具（紧扣视频真实内容，禁止画细小模糊的英文乱码）：\n${c.props}`);
  }
  const layout = isCustom
    ? `${CUSTOM_LAYOUT[ratioKey] || CUSTOM_LAYOUT.v34}${usePortrait ? '人物的脸要完整，不被文字挡住。' : '画面里不出现任何人物。'}`
    : (usePortrait ? rm.layoutPortrait : rm.layoutNoFace);
  lines.push('', `画幅与构图要求：\n${layout}`);
  lines.push('', `所选风格【${preset.name}】视觉规范：\n${preset.styleRules}`);
  if (extraHint) lines.push('', `本次额外调整要求：\n${extraHint}`);
  lines.push('', '要求：整体画面饱满有冲击力，无任何平台水印或多余英文乱码。');
  return lines.join('\n');
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// 本地零 API 高清 HTML 封面渲染生成（支持 4 种比例 + 4 套无真人现代风格 + 一致/微变配色切换）
export function buildLocalCoverHtml({ info, ratioKey = 'v34', styleId = 'geek_cli', consistencyMode = 'consistent', brandText = '' }) {
  const rm = RATIO_META[ratioKey] || RATIO_META.v34;
  const W = rm.w, H = rm.h, isH = rm.isHoriz;
  const preset = getPresetById(styleId);
  const tpl = preset.localTemplate || 'cli';
  const c = info.cover || {};
  const line1 = c.line1 || info.name?.slice(0, 6) || 'AI实操干货';
  const line2 = c.line2 || info.name?.slice(6, 12) || '全流程跑通';
  const sub = c.sub || '真实跑通经验与核心步骤拆解';
  const badge = c.badge || (info.ep ? `第${info.ep}期` : '实测');
  const stickers = (c.stickers?.length ? c.stickers : ['核心思路拆解', '关键步骤实操', '避坑指南汇总']).slice(0, 4);
  const bottomTag = c.bottomTag || '实操复盘';

  // 若选了「相似有变化」，根据期数切换主题色盘
  const variedIdx = consistencyMode === 'varied' ? (hashSeed(`${info.ep}_${info.name}`) % 3) : 0;
  const accents = [
    { hi: '#ffe600', hiInk: '#0b0d14', c1: '#00f2ea', c2: '#ff0050' },
    { hi: '#38bdf8', hiInk: '#06101e', c1: '#4ade80', c2: '#6366f1' },
    { hi: '#fb923c', hiInk: '#140903', c1: '#fde047', c2: '#ef4444' },
  ][variedIdx];

  // 从标题/道具自动提取一个极简大号英文或短词给终端模式使用
  const matchEng = `${line1} ${line2} ${sub} ${c.props || ''}`.match(/\b(CLI|MCP|API|Agent|Skill|AI|SaaS|GPT|Claude|Gemini|DeepSeek|SEO|GEO)\b/i);
  const heroWord = (matchEng ? matchEng[1].toUpperCase() : 'AI').slice(0, 8);

  const padTop = ratioKey === 'v916' ? 235 : isH ? 64 : 88;
  const padBot = ratioKey === 'v916' ? 335 : isH ? 64 : 92;
  const padX = isH ? 84 : 62;

  let bodyHtml = '';
  if (tpl === 'editorial') {
    const bg = variedIdx === 1 ? '#eef3f7' : variedIdx === 2 ? '#f7efe8' : '#f6f3ec';
    bodyHtml = `
    <div style="width:${W}px;height:${H}px;background:${bg};color:#1c1a17;padding:${padTop}px ${padX}px ${padBot}px;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden">
      <div style="position:absolute;inset:0;background-image:radial-gradient(#d4cdc0 1.5px,transparent 1.5px);background-size:32px 32px;opacity:.6"></div>
      <div style="position:relative;display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #1c1a17;padding-bottom:18px">
        <span style="font-size:${isH ? 28 : 32}px;font-weight:800;color:#b4452c;background:#f2e2dc;padding:7px 22px;border-radius:99px;letter-spacing:2px">${escHtml(badge)}</span>
        <span style="font-family:monospace;font-size:${isH ? 26 : 28}px;font-weight:700;color:#6e675c">${escHtml(info.date || 'NOTE')}</span>
      </div>
      <div style="position:relative;display:flex;flex-direction:${isH ? 'row' : 'column'};gap:${isH ? '54px' : '38px'};align-items:${isH ? 'center' : 'stretch'};justify-content:space-between;flex:1;margin:28px 0">
        <div style="flex:1.05">
          <div style="font-family:'Songti SC','STSong',serif;font-size:${isH ? 104 : 118}px;font-weight:900;line-height:1.15;color:#181613;-webkit-text-stroke:2.5px #181613">${escHtml(line1)}</div>
          <div style="font-family:'Songti SC','STSong',serif;font-size:${isH ? 104 : 118}px;font-weight:900;line-height:1.18;color:#181613;-webkit-text-stroke:2.5px #181613;margin-top:8px"><span style="background:linear-gradient(transparent 54%, ${accents.hi} 54%);padding:0 8px">${escHtml(line2)}</span></div>
          <div style="margin-top:24px;font-size:${isH ? 34 : 40}px;font-weight:700;color:#575148;line-height:1.45">${escHtml(sub)}</div>
        </div>
        <div style="flex:1;background:#fff;border:3px solid #1c1a17;border-radius:26px;padding:${isH ? '34px 38px' : '40px 44px'};box-shadow:12px 12px 0 #1c1a17;display:flex;flex-direction:column;gap:22px">
          ${stickers.map((s, idx) => `<div style="display:flex;align-items:center;gap:20px;font-size:${isH ? 34 : 40}px;font-weight:800"><span style="width:54px;height:54px;border-radius:14px;background:#1c1a17;color:${accents.hi};display:flex;align-items:center;justify-content:center;font-family:monospace;font-size:30px;font-weight:900;flex-shrink:0">0${idx + 1}</span><span>${escHtml(s)}</span></div>`).join('')}
        </div>
      </div>
      <div style="position:relative;display:flex;justify-content:space-between;align-items:center;font-size:${isH ? 28 : 32}px;font-weight:800;color:#6e675c">
        <span>${escHtml(brandText)}</span>
        ${bottomTag ? `<span style="border:4px solid #c93b2b;color:#c93b2b;padding:6px 22px;border-radius:10px;transform:rotate(-3deg);font-weight:900">${escHtml(bottomTag)}</span>` : ''}
      </div>
    </div>`;
  } else if (tpl === 'pk') {
    const leftName = stickers[0] || '方案 A';
    const rightName = stickers[1] || '方案 B';
    bodyHtml = `
    <div style="width:${W}px;height:${H}px;background:linear-gradient(112deg,#0d2247 0%,#102e63 48.8%,${accents.hi} 48.8%,${accents.hi} 51.2%,#5c111b 51.2%,#3d0a12 100%);padding:${padTop}px ${padX}px ${padBot}px;display:flex;flex-direction:column;justify-content:space-between;align-items:center;position:relative;overflow:hidden;color:#fff">
      <div style="text-align:center;z-index:2">
        <div style="font-size:${isH ? 104 : 124}px;font-weight:900;-webkit-text-stroke:3.5px #fff;transform:skewX(-6deg);text-shadow:0 10px 28px rgba(0,0,0,.7)">${escHtml(line1)}</div>
        <div style="display:inline-block;margin-top:16px;background:${accents.hi};color:${accents.hiInk};font-size:${isH ? 98 : 116}px;font-weight:900;-webkit-text-stroke:3px ${accents.hiInk};padding:8px 38px;border-radius:16px;transform:skewX(-6deg);box-shadow:0 12px 0 #000">${escHtml(line2)}</div>
        <div style="margin-top:20px;background:rgba(0,0,0,.72);border:2px solid rgba(255,255,255,.22);font-size:${isH ? 32 : 38}px;font-weight:800;padding:12px 34px;border-radius:99px;display:inline-block">${escHtml(sub)}</div>
      </div>
      <div style="position:relative;width:100%;display:grid;grid-template-columns:1fr 1fr;gap:42px;margin:16px 0">
        <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-8deg);width:138px;height:138px;border-radius:50%;background:${accents.hi};border:8px solid #0b0d14;display:flex;align-items:center;justify-content:center;font-size:66px;font-weight:900;color:#0b0d14;-webkit-text-stroke:2.5px #0b0d14;z-index:5;box-shadow:0 12px 30px rgba(0,0,0,.7)">VS</div>
        <div style="background:rgba(10,14,26,.84);border:2.5px solid rgba(255,255,255,.2);border-radius:28px;padding:${isH ? '28px' : '38px 30px'};display:flex;flex-direction:column;align-items:center;gap:18px">
          <div style="width:116px;height:116px;border-radius:30px;background:linear-gradient(135deg,#2563eb,#06b6d4);display:flex;align-items:center;justify-content:center;font-size:58px;font-weight:900">A</div>
          <div style="font-size:${isH ? 40 : 46}px;font-weight:900;text-align:center">${escHtml(leftName)}</div>
        </div>
        <div style="background:rgba(10,14,26,.84);border:2.5px solid rgba(255,255,255,.2);border-radius:28px;padding:${isH ? '28px' : '38px 30px'};display:flex;flex-direction:column;align-items:center;gap:18px">
          <div style="width:116px;height:116px;border-radius:30px;background:linear-gradient(135deg,#ea580c,#e11d48);display:flex;align-items:center;justify-content:center;font-size:58px;font-weight:900">B</div>
          <div style="font-size:${isH ? 40 : 46}px;font-weight:900;text-align:center">${escHtml(rightName)}</div>
        </div>
      </div>
      <div style="background:${accents.hi};color:${accents.hiInk};font-size:${isH ? 34 : 40}px;font-weight:900;padding:12px 38px;border-radius:14px;box-shadow:0 8px 0 #000">${escHtml(bottomTag)} · ${escHtml(badge)}</div>
    </div>`;
  } else if (tpl === 'chart') {
    bodyHtml = `
    <div style="width:${W}px;height:${H}px;background:radial-gradient(760px 560px at 78% 22%,rgba(245,158,11,.22),transparent 65%),radial-gradient(700px 600px at 18% 82%,rgba(14,165,233,.22),transparent 65%),linear-gradient(165deg,#071120 0%,#0b192e 52%,#060d18 100%);padding:${padTop}px ${padX}px ${padBot}px;display:flex;flex-direction:${isH ? 'row' : 'column'};justify-content:space-between;align-items:${isH ? 'center' : 'stretch'};gap:40px;color:#fff;overflow:hidden">
      <div style="flex:1">
        <span style="display:inline-block;background:rgba(245,158,11,.16);border:2px solid rgba(245,158,11,.55);color:#fbbf24;font-size:30px;font-weight:800;padding:8px 24px;border-radius:99px">${escHtml(badge)}</span>
        <div style="font-size:${isH ? 102 : 118}px;font-weight:900;-webkit-text-stroke:3px #fff;line-height:1.12;margin-top:20px">${escHtml(line1)}</div>
        <div style="font-size:${isH ? 100 : 114}px;font-weight:900;color:${accents.hi};-webkit-text-stroke:2.5px ${accents.hi};line-height:1.15;margin-top:10px">${escHtml(line2)}</div>
        <div style="margin-top:20px;font-size:${isH ? 34 : 38}px;font-weight:700;color:#cbd5e1;line-height:1.45">${escHtml(sub)}</div>
      </div>
      <div style="flex:1;background:rgba(15,29,52,.92);border:2px solid rgba(148,163,184,.22);border-radius:30px;padding:38px 40px;box-shadow:0 28px 64px rgba(0,0,0,.65);display:flex;flex-direction:column;gap:22px">
        <div style="height:${isH ? 240 : 260}px;display:flex;align-items:flex-end;gap:24px;border-bottom:2px solid rgba(255,255,255,.12);padding-bottom:14px">
          <div style="flex:1;height:42%;border-radius:14px 14px 4px 4px;background:linear-gradient(180deg,#38bdf8,rgba(56,189,248,.18))"></div>
          <div style="flex:1;height:62%;border-radius:14px 14px 4px 4px;background:linear-gradient(180deg,#38bdf8,rgba(56,189,248,.18))"></div>
          <div style="flex:1;height:82%;border-radius:14px 14px 4px 4px;background:linear-gradient(180deg,#38bdf8,rgba(56,189,248,.18))"></div>
          <div style="flex:1;height:100%;border-radius:14px 14px 4px 4px;background:linear-gradient(180deg,#fde047,#f59e0b);box-shadow:0 0 34px rgba(245,158,11,.55)"></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
          ${stickers.map((s) => `<div style="background:rgba(255,255,255,.06);border-radius:14px;padding:14px 18px;font-size:28px;font-weight:800;color:#e2e8f0">✓ ${escHtml(s)}</div>`).join('')}
        </div>
      </div>
    </div>`;
  } else {
    // 默认：极客终端极简风 (cli)
    bodyHtml = `
    <div style="width:${W}px;height:${H}px;background:radial-gradient(720px 620px at 16% 20%,rgba(0,242,234,.24),transparent 66%),radial-gradient(760px 660px at 84% 78%,rgba(255,0,80,.26),transparent 66%),linear-gradient(180deg,#0b0f19 0%,#07090f 55%,#0a0c14 100%);padding:${padTop}px ${padX}px ${padBot}px;display:flex;flex-direction:${isH ? 'row' : 'column'};align-items:center;justify-content:center;gap:${isH ? '60px' : '54px'};position:relative;overflow:hidden">
      <div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.038) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.038) 1px,transparent 1px);background-size:48px 48px"></div>
      <div style="position:relative;z-index:2;text-align:${isH ? 'left' : 'center'};display:flex;flex-direction:column;align-items:${isH ? 'flex-start' : 'center'};gap:24px;flex:${isH ? '1.05' : 'none'}">
        <div style="font-size:${isH ? 124 : 144}px;font-weight:900;line-height:1.06;letter-spacing:5px;color:#fff;-webkit-text-stroke:4px #fff;transform:skewX(-7deg);text-shadow:-7px 0 0 ${accents.c1}88,7px 0 0 ${accents.c2}88,0 14px 36px rgba(0,0,0,.85)">${escHtml(line1)}</div>
        <div style="position:relative;display:inline-block;padding:12px 42px 14px">
          <div style="position:absolute;inset:4px -6px 2px -6px;background:${accents.hi};transform:skewX(-8deg) rotate(-1deg);border-radius:16px;box-shadow:-7px 7px 0 ${accents.c2},0 16px 40px rgba(0,0,0,.45)"></div>
          <div style="position:relative;font-size:${isH ? 118 : 136}px;font-weight:900;line-height:1.08;letter-spacing:4px;color:${accents.hiInk};-webkit-text-stroke:3.5px ${accents.hiInk};transform:skewX(-7deg)">${escHtml(line2)}</div>
        </div>
      </div>
      <div style="position:relative;z-index:2;width:${isH ? '820px' : '920px'};flex:${isH ? '1' : 'none'};border-radius:34px;background:linear-gradient(165deg,rgba(20,25,39,.97),rgba(11,14,22,.99));border:2px solid rgba(255,255,255,.16);box-shadow:0 32px 80px rgba(0,0,0,.8),0 0 60px ${accents.c1}2b;overflow:hidden">
        <div style="height:64px;padding:0 28px;background:rgba(255,255,255,.045);border-bottom:1px solid rgba(255,255,255,.09);display:flex;align-items:center;justify-content:space-between">
          <div style="display:flex;gap:13px"><span style="width:18px;height:18px;border-radius:50%;background:#ff5f56"></span><span style="width:18px;height:18px;border-radius:50%;background:#ffbd2e"></span><span style="width:18px;height:18px;border-radius:50%;background:#27c93f"></span></div>
          <div style="font-family:monospace;font-size:24px;font-weight:700;color:rgba(255,255,255,.55)">terminal — zsh</div>
          <div style="width:64px"></div>
        </div>
        <div style="padding:${isH ? '62px 42px' : '78px 48px 72px'};display:flex;flex-direction:column;align-items:center;gap:34px">
          <div style="display:flex;align-items:center;gap:24px;font-family:'SF Mono','Menlo',monospace;line-height:1">
            <span style="font-size:${isH ? 132 : 164}px;font-weight:900;color:${accents.c1};text-shadow:0 0 36px ${accents.c1}99;letter-spacing:-10px">&gt;_</span>
            <span style="font-size:${heroWord.length > 4 ? (isH ? 124 : 152) : (isH ? 188 : 232)}px;font-weight:900;color:#fff;-webkit-text-stroke:4px #fff;letter-spacing:10px;text-shadow:-9px 0 0 ${accents.c1},9px 0 0 ${accents.c2}">${escHtml(heroWord)}</span>
          </div>
          <div style="font-family:monospace;font-size:${isH ? 28 : 32}px;font-weight:700;color:#e2e8f0;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);padding:13px 32px;border-radius:99px;max-width:92%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="color:${accents.c1};margin-right:10px">$</span>${escHtml(sub)}</div>
        </div>
      </div>
    </div>`;
  }

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden;font-family:"Hiragino Sans GB","Heiti SC","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}</style></head><body>${bodyHtml}</body></html>`;
}

export function detectLocalBrowser() {
  const candidates = [
    process.env.BROWSER_BIN,
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch {}
  }
  return '';
}

export async function renderLocalHtmlCover({ runCmd, info, ratioKey, styleId, consistencyMode, brandText = '', outPngPath }) {
  const browser = detectLocalBrowser();
  if (!browser) throw new Error('未检测到本机 Chrome 或 Edge 浏览器，无法使用本地 HTML 极简封面引擎（可在环境变量 BROWSER_BIN 指定浏览器路径，或切换为 Seedream / Gemini / OpenAI 生图接口）');
  const rm = RATIO_META[ratioKey] || RATIO_META.v34;
  const html = buildLocalCoverHtml({ info, ratioKey, styleId, consistencyMode, brandText });
  const tmpHtml = path.join(os.tmpdir(), `vph_cover_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.html`);
  fs.writeFileSync(tmpHtml, html, 'utf8');
  try {
    const fileUrl = process.platform === 'win32' ? `file:///${tmpHtml.replace(/\\/g, '/')}` : `file://${tmpHtml}`;
    const r = await runCmd(browser, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--force-device-scale-factor=1',
      `--window-size=${rm.w},${rm.h}`,
      `--screenshot=${outPngPath}`,
      fileUrl,
    ]);
    if (!fs.existsSync(outPngPath)) throw new Error('本地浏览器截图未生成：' + (r.err || r.out).slice(-200));
    return outPngPath;
  } finally {
    fs.rmSync(tmpHtml, { force: true });
  }
}
