# Video to Social Posts · 一条视频，一键变成五个平台的发布包

> 项目内部名 **Video Publish Hub**（网页标题、命令行、AI Skill 名 `video-publish-hub` 都用这个名字）。

**一句话**：把剪好的视频交给它，几分钟拿到 **抖音 / 视频号 / 小红书 / B站 / YouTube** 五个平台各自的标题、简介、话题、章节时间点，以及 **4 个尺寸的封面**（3:4、9:16、16:9、4:3）。在你自己电脑上运行，Node 18+，零 npm 依赖。网页点点就能用，也可以让 Claude Code、Codex、Cursor、Gemini CLI 这类 AI 编程助手用命令行全自动跑完。

**In one sentence (English):** Turn one finished video into a ready-to-post package for Douyin (TikTok China), WeChat Channels, Xiaohongshu (RED), Bilibili and YouTube: platform-specific titles, descriptions, hashtags, chapter timestamps, plus cover thumbnails in 4 aspect ratios (3:4, 9:16, 16:9, 4:3). Runs locally (Node 18+, zero npm dependencies). Use the local web UI, or let an AI coding agent drive the JSON-output CLI end to end.

| 你给它 | 它给你 |
|---|---|
| 一条剪好的视频（`.mp4` / `.mov` 等），可附 `.srt` / `.txt` 字幕稿 | 带时间点的文字稿 `文字稿.txt` |
| 选一张出镜人像（从视频里截 / 常驻头像 / 不露脸） | 五个平台的标题、简介、话题（按各平台字数和口吻分别写） |
| 选一套封面风格（内置 8 套，或上传你自己的封面当样板） | `竖版3比4_小红书_视频号.jpg`、`竖版9比16_抖音.jpg`、`横版16比9_YouTube.jpg`、`横版4比3_B站.jpg` |
| | 离线发布页 `发布.html`（各平台文案集中在一页，打开就能复制），封面同时复制到「下载」文件夹 |

**适合谁**：口播、教程、测评、知识类视频作者，每条视频要同时发好几个平台，不想每次手写五套文案、做四个尺寸的封面。

---

## 给 AI 助手的说明（If you are an AI agent, read this first）

> 用户让你「把这条视频做成发布包 / 写多平台文案 / 做抖音小红书B站封面」时，用这个仓库。完整操作规程在 [`skills/video-publish-hub/SKILL.md`](skills/video-publish-hub/SKILL.md)，协作守则在 [`AGENTS.md`](AGENTS.md)。

- **先检查环境**：`node -v`（≥18）、`ffmpeg -version`；缺 ffmpeg 时让用户装（macOS `brew install ffmpeg`，Windows `winget install Gyan.FFmpeg`）。所有命令都在仓库根目录运行，输出都是 JSON。
- **标准流程**：
  1. `node cli.mjs intake <视频路径> [--srt 字幕.srt]`：导入、转文字、抽 8 张候选人像，返回 `epId` 和带 `#1~#8` 编号的 `contactSheetPath`。
  2. **必停关卡**：返回 `needsUserPortraitChoice: true` 时，把 `contactSheetPath` 那张图给用户看，让用户选编号、风格和一致性档位。**不要替用户挑人像。**
  3. `node cli.mjs choose --ep <epId> --pick <1-8>`（或 `--none` 不露脸）。
  4. `node cli.mjs prepare --ep <epId> --copy-json <你写好的文案.json>`（你自己写文案），或 `--use-llm`（用用户配好的文案 API）。返回每个尺寸的 `prompt` 和 `refPaths`。
  5. 出图二选一：`node cli.mjs generate-covers --ep <epId> --provider seedream|gemini|openai|local_html`；或者你用自己的生图工具按 `prompt` + `refPaths` 画好，再 `node cli.mjs import-cover --ep <epId> --key v34 --file <图片>` 导回，程序会自动裁成标准尺寸。
- **硬规矩**：
  - 只写视频里真讲过的内容。视频没明确说送资料，就不能写「评论区扣 XX 领资料」。
  - 同一期要多个尺寸时，先画 3:4 当基准，其余尺寸拿它当参考图重新排版，保证人脸和配色一致。
  - `prepare` 之后作品文件夹会改名，后续命令优先用返回的新 `epId`（旧的也能用）。
- **其他命令**：`node cli.mjs styles`（列出风格，`custom` 是用户自己上传的样板）、`node cli.mjs oneclick <视频> --portrait-mode none --provider local_html`（不露脸、零 API 一条命令跑完）、`node cli.mjs --help`。

---

**开源作者：[赢政用AI（Jayden）](https://github.com/jaydenxig)**
- 抖音：[@赢政用AI](https://v.douyin.com/lfMhUUg9RK8/) ｜ B站：[赢政用AI](https://space.bilibili.com/102525657) ｜ 全网同名搜索：**赢政用AI**（小红书 / 视频号 / YouTube）
- 姊妹开源项目：[talking-head-motion](https://github.com/jaydenxig/talking-head-motion)（AI 真人口播动效剪辑 Skill）

![内置 8 套自媒体高点击封面风格库](presets/styles-overview.jpg)

---

## 核心亮点

1. **两种运行方式，覆盖所有创作者**：
   - **方式 A · 直接告诉你的 AI 一键驱动（零生图 API 成本可用）**：支持 Claude Code、Gemini、Antigravity、Cursor、Codex 等 Agent。内置 `#1~#8` 编号九宫格选图关卡，选定一次存入「常驻头像库」（或设为无真人）后，**后续每期一句话全自动一键出图归档**。
   - **方式 B · 独立本地网页工作台（无需安装任何 AI 编程工具）**：零 npm 第三方依赖，双击 `start.command`（Mac）或 `start.bat`（Win）即开浏览器操作；右上角图形化配置 **DeepSeek / OpenAI / 通义 / Ollama** 写文案 + **火山方舟 Seedream 5.5 / Gemini Imagen / OpenAI / 免 API 本地高清极简引擎** 画封面。
2. **「保持高度一致」vs「风格相似有变化」双档开关**：
   - **保持高度一致（系列锁定）**：锁死版式骨架并自动串联作品库**上一期定稿封面**做多图强参考，让主页九宫格形成高辨识度系列感。
   - **风格相似但有变化（创意微变）**：保持同级大字可读性与爆款质感，按期自动轮换站位构图与高反差撞色方案。
3. **三种出镜模式自由切换**：
   - **本期视频截人像**（macOS 原生 Vision 人脸质量评分挑帧 + 播放器任意帧自截）
   - **常驻高颜头像库**（保存 1～3 张最满意的定稿人像长期复用，不再受当期拍摄光线影响）
   - **无需真人出镜（纯视觉封面）**（一键跳过挑人脸，释放全部空间给 3D 设备 / 极客终端 / PK 对比 / 商业图表，强制 0 人脸）
4. **内置 8 套经过真实数据验证的封面风格库**（其中 `05 极客终端`、`06 红蓝PK`、`07 奶油杂志`、`08 商业图表` 4 套支持**零生图 API 密钥、本地 3 秒高清矢量直出**）。不想用内置的，也可以选 **「★ 我的样板」上传你自己做过的封面**，AI 照着你的版式和配色画新一期。
5. **严守真实性红线**：只写视频真讲过的内容；视频未明确承诺送资料时，绝不胡乱编造“评论区扣口令领免费资料”。

---

## 环境要求

- **Node.js 18+**（零 `npm install` 依赖，纯原生模块开箱即跑）
- **ffmpeg**（用于抽帧与标准封面尺寸裁切：macOS `brew install ffmpeg` / Windows `winget install Gyan.FFmpeg`）。双击启动时会先检查，没装会直接告诉你怎么装
- **Chrome 或 Edge 浏览器**（「本地高清极简引擎」出图和候选截图拼图要用；装在默认位置即可，其他位置可用环境变量 `BROWSER_BIN` 指定）
- *可选*：本地免费语音转写，见下一节；若随视频附带 `.srt` / `.txt` 字幕稿，或配置云端 Whisper API，则**无需安装本地语音模型**。

### 视频怎么变成文字稿（三选一，程序按顺序自动挑）

1. **随视频一起拖入 `.srt` / `.txt` 字幕稿**：最快，不用装任何东西。剪映、必剪导出的字幕都可以。
2. **本地免费转写（macOS / Linux）**：装好 whisper-cpp 后，**还要单独下载一个模型文件**（约 1.6GB，只需下载一次）：
   ```bash
   brew install whisper-cpp
   mkdir -p ~/.whisper-models
   curl -L -o ~/.whisper-models/ggml-large-v3-turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
   ```
   电脑配置一般、想快一点，可以换成小模型 `ggml-small.bin`（约 500MB，把上面命令里的文件名都换掉），再在 `.env` 里写 `WHISPER_MODEL=~/.whisper-models/ggml-small.bin`。
3. **云端转写**：在网页右上角「API 与账号设置」第 3 步填 Key 就行，有 **OpenAI**（`whisper-1`）和 **Groq**（`whisper-large-v3-turbo`）一键预设，其他兼容 OpenAI 格式的转写接口改地址和模型名也能用。程序会把音频压成 32kbps 再上传，单条视频约 100 分钟以内都没问题。
   - 推荐用上面这两个带时间轴的模型。只回纯文字的模型（比如 OpenAI 的 `gpt-4o-transcribe`）也能转，但没有时间点，YouTube 章节会不准。
   - 也可以写在 `.env` 里（`WHISPER_API_KEY` / `WHISPER_BASE_URL` / `WHISPER_API_MODEL`），网页里填过的优先。

### Windows 用户请先看

Windows 能用，但有三点和 Mac 不一样：

| 功能 | macOS | Windows |
|---|---|---|
| 网页工作台、写文案、API 生图、本地极简引擎出图 | ✅ | ✅ |
| 转文字稿 | 字幕稿 / 本地 whisper / 云端 | **只能用字幕稿或云端转写**（本地转写脚本暂不支持 Windows） |
| 自动挑「人脸清晰」的截图 | ✅（用的是 macOS 自带的人脸识别） | 改为**均匀抽 8 张清晰帧**，或在播放器里拖到任意时刻手动截，也可以用「常驻头像」或「无需真人」模式 |

---

## 快速上手：两种方式任选

### 方式一：不需要 Claude / Gemini 编程工具，直接用独立网页跑通

1. 克隆仓库并双击启动：
   ```bash
   git clone https://github.com/jaydenxig/video-to-social-posts.git
   cd video-to-social-posts
   # macOS 双击 start.command，Windows 双击 start.bat，或终端运行：
   npm start
   ```
2. 浏览器会自动打开 `http://localhost:6125`，点击右上角 **「API 与账号设置」**：
   - **文案 API**：推荐一键点选 **DeepSeek** 填入密钥（单期全平台文案成本不到 ¥0.05），也支持 OpenAI、Gemini、通义千问或本地免费 Ollama。
   - **生图引擎**：推荐填入 **火山引擎方舟 Seedream 5.5**（`doubao-seedream-5-5-261028`，单张约 ¥0.13，原生支持多图参考与中文海报大字），也支持 Gemini / OpenAI 生图，或直接选 **「本地高清极简引擎（免生图 API）」** 免费秒出。
   - **视频转文字（可选）**：没有字幕稿、本机也没装 whisper 模型时才需要，填一个云端转写 Key，见上面「视频怎么变成文字稿」第 3 条。
   - **你的账号人设**：默认是一份中性模板，改成你自己的账号名、定位、讲话方式和每期必带话题，点保存立即生效（保存在 `workspace/账号设定.md`，只在你本机，不会进仓库）。
   - **封面署名（可选）**：填了会显示在「07 奶油杂志」本地封面左下角，留空就不显示。
   - **你的代表作（可选，强烈推荐）**：在人设下面的框里，把你播放最高的几条一行一条写进去，格式是「标题 ｜ 封面上的字 ｜ 为什么火」，后两项可以不填。AI 写文案时会参考它们，写出来更像你（保存在 `workspace/代表作.json`，只在你本机）。
3. 把剪好的视频（和 `.srt` 字幕，如有）拖进网页：
   - 选出镜方式（本期人像 / 常驻头像 / **无需真人**）与本次要发的平台（可全选 5 平台，也可只勾抖音）；
   - 选一套封面风格（`01~08`，或「★ 我的样板」）+ 选「保持高度一致」或「风格相似有变化」→ 点 **一键生图**，成品自动存入作品库并同步到 `~/Downloads`（文件名带期数，如 `第24期_竖版9比16_抖音.jpg`，不会覆盖上一期）！
   - **想用你自己的封面风格**：在作品页「二、封面风格」里选「★ 我的样板」，把你以前做过、数据好的封面拖进去（竖版、横版各一张最好，程序按图片实际尺寸自动分辨），以后这套风格就照着你的样板画。样板存在 `workspace/0_自定义参考封面`，随时可以在页面上删掉换新的。只有选了这一套才会用，内置的 8 套不受影响；本地极简引擎画不了你的样板，要用生图 API 或交给 AI Agent。

---

### 方式二：直接告诉你的 AI（Claude Code / Gemini / Cursor / Codex）调用生图

最省事的做法：把仓库地址直接发给你的 AI，说「把这个装好，帮我把这条视频做成发布包」。它会自己 clone、读根目录的 `AGENTS.md` 和 `CLAUDE.md`，在仓库目录里跑命令。

也可以把内置 Skill 装给 Claude Code，以后在任何地方提到「做发布包」都会想起它（命令仍然要在仓库目录里运行）：

```bash
git clone https://github.com/jaydenxig/video-to-social-posts.git
cp -r video-to-social-posts/skills/video-publish-hub ~/.claude/skills/
```

直接对你的 AI 说：
> 「用 video-publish-hub 帮我把这条视频做成发布包：`/path/to/video.mp4`」

- **第一次挑人像**：AI 会自动跑 `node cli.mjs intake` 抽好清晰人像，拼出一张带 **`#1 ~ #8` 编号的 `候选一览.jpg`** 发给你挑（你也可以直接说“不要人脸，用 05 极客终端风，只出抖音 3:4 和 9:16”）。
- **记住偏好后一键生图**：把满意的头像存入常驻头像库（或设为默认无需真人）后，以后每次把视频丢给 AI（或运行 `node cli.mjs oneclick`），全程无需人工打断，直接一键出齐文案与全套封面！

---

## 目录说明

```text
video-to-social-posts/
├── server.mjs               # 本地独立 Web 服务端（零第三方依赖）
├── cli.mjs                  # AI Agent 命令行入口（intake / choose / prepare / generate-covers / import-cover / oneclick）
├── lib/
│   ├── core.mjs             # 共享核心逻辑、#1~#8 编号九宫格生成、常驻头像库与作品归档
│   ├── presets.mjs          # 8 套封面风格预设、一致性/微变提示词引擎、免 API 本地 HTML 封面渲染器
│   └── providers.mjs        # OpenAI 兼容文本接口 + Seedream / Gemini / OpenAI / 本地生图适配
├── presets/                 # 8 套真实高点击参考封面样板图与总览图
├── rules/                   # 账号设定、封面大字规则、5 平台字数规格与代表作种子库
├── scripts/                 # 内置跳静音转写脚本与 macOS Vision 人脸质量评分源码
├── skills/video-publish-hub/# 标准 AI Skill 定义（SKILL.md）
├── AGENTS.md                # 通用 AI Agent 协同入口（Codex / Cursor 等会自动读）
└── CLAUDE.md                # Claude Code 入口（引用 AGENTS.md 和 SKILL.md）
```

---

## 关于作者与交流

本项目由 **赢政用AI（Jayden）** 在日常自媒体日更实战中打磨并开源。如果你觉得这个工作流帮你省下了做封面和写多平台文案的时间，欢迎点一颗 Star，也欢迎在各平台关注交流 AI 实操与工具开发：

- **抖音**：[赢政用AI](https://v.douyin.com/lfMhUUg9RK8/)
- **B站**：[赢政用AI](https://space.bilibili.com/102525657)
- **小红书 / 视频号 / YouTube**：全网同名搜索 **赢政用AI**
- **GitHub**：[@jaydenxig](https://github.com/jaydenxig)

## License（许可证）

源码公开，**可以免费用、免费改，但不能拿去卖**。许可证是 [MIT + Commons Clause](LICENSE)，法律效力以 LICENSE 英文原文为准，大白话是：

- ✅ **可以**：用它给自己的账号做视频文案和封面，账号接广告、开变现也没问题；可以修改、二次开发自己用；可以转发分享，但要保留许可证和作者署名。
- ❌ **不可以**：把这个工具本身或改过的版本拿去卖；做成收费网站、收费软件或付费接口；打包进付费课程、付费社群当卖点；用它给别人代做封面、代写文案来收钱。

想商用合作，请通过上面的平台联系作者。

**English:** Source-available under MIT + Commons Clause. You may use and modify it for free, including to produce content for your own monetized channels. You may not sell the software, or offer it (or a service whose value comes mainly from it) as a paid product, hosted service or paid consulting.
