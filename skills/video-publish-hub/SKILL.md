---
name: video-publish-hub
description: AI 自媒体多平台一键发布与封面生成工作流（开源作者：赢政用AI / Jayden）。当用户让你帮一条视频生成封面、写抖音/小红书/视频号/B站/YouTube发布文案、处理发布台待画任务，或一键打包视频发布材料时调用本 skill。内置 8 套爆款封面风格、真人/常驻头像/无需真人三态模式，以及「保持高度一致 vs 风格相似有变化」两档控制。 Use when the user wants to turn a video into ready-to-post titles, descriptions, hashtags and cover thumbnails for Douyin, WeChat Channels, Xiaohongshu (RED), Bilibili or YouTube.
---

# Video Publish Hub · AI 驱动操作规范

本项目支持由你（Claude Code / Gemini / Antigravity / Cursor / Codex）直接通过命令行 `cli.mjs` 驱动全流程，并在用户确定默认偏好后实现**后续每期一键出图归档**。

**所有命令都在仓库根目录（有 `cli.mjs` 的那个文件夹）运行。** 如果这个 skill 是单独装的、手边没有仓库，先找用户电脑上的 `video-to-social-posts`（或旧名 `video-publish-hub`）文件夹，找不到就 `git clone https://github.com/jaydenxig/video-to-social-posts.git`。开始前确认 `node -v` ≥ 18、`ffmpeg -version` 能运行。

## 第一铁律：严禁私自替用户盲选出镜头像！

当用户给你一条新视频且未明确说「不要人脸」或「用默认常驻头像」时，**必须分两步走**：

### Step 1：只跑 `intake` 并把 `#1~#8` 九宫格选图板展示给用户
```bash
node cli.mjs intake "<视频绝对路径>" [--srt "<字幕路径>"] [--style burst_dark] [--consistency consistent] [--platforms douyin,shipinhao,xiaohongshu,bilibili,youtube]
```
- 命令返回的 JSON 中包含 `contactSheetPath`（即 `候选截图/候选一览.jpg`，上面带醒目的 `#1 ~ #8` 编号角标）以及 `savedPortraits`（常驻头像库）。
- **若返回 `needsUserPortraitChoice: true`**：
  1. 立即将该 `contactSheetPath` 图片展示给用户（或请用户看一眼编号）；
  2. 同时询问用户三件事（简短一句话即可）：
     - 选 `#1 ~ #8` 哪张头像？（也可说“不要人脸”切为纯视觉封面，或选常驻头像，并可顺手存为以后每期的默认免打断模式）
     - 选哪套风格（默认 `01 暗夜暖光斑` / `02 明快影棚` / `04 3D设备无真人` / `05 极客终端CLI` / `06 红蓝PK` / `07 奶油杂志` / `08 商业图表`，或 `custom` 我的样板）？
     - 要 **保持高度一致（`consistent`）** 还是 **风格相似有变化（`varied`）**？
  3. **在用户回复前，绝不允许自行盲选一张帧去生图！**

### Step 2：锁定用户选择（可顺手设为后续一键默认）
```bash
# 例 A：用户选了第 3 号截图，并希望存入常驻头像库作为以后默认（实现后续每期零打断一键生图！）
node cli.mjs choose --ep "<epId>" --pick 3 --save-to-library "主力头像" --remember-default

# 例 B：用户说「不要人脸」（无需真人出镜纯视觉封面）
node cli.mjs choose --ep "<epId>" --none

# 例 C：用户指定视频里某一秒（如 01:25 = 85秒）
node cli.mjs choose --ep "<epId>" --time 85
```

### Step 3：生成文案与封面提示词
- **若用户配置了 DeepSeek / OpenAI 等文案 API**：
  ```bash
  node cli.mjs prepare --ep "<epId>" --use-llm --style <styleId> --consistency <consistent|varied>
  ```
- **若用户未配外部文案 API（纯靠你自身大模型能力）**：
  1. 先读取 `intake` 返回的 `transcriptPath`（`文字稿.txt`）、账号人设（优先 `workspace/账号设定.md`，没有才用 `rules/account.md`）、代表作（`workspace/代表作.json`，如有）、`rules/cover-copy-rules.md` 和 `rules/platforms.json`；
  2. **遵守硬红线**：只写视频真实讲过的内容；视频原话没明确说“免费送资料+怎么领”时，**严禁编造「评论区扣XX领资料」「附工具清单」**；
  3. 将写好的 JSON 存入临时文件并通过 `node cli.mjs prepare --ep "<epId>" --copy-json /tmp/copy.json` 写入，命令会自动返回所有目标尺寸的完整 `prompt` 与 `refPaths`（参考图列表）。
- **注意**：`prepare` 写入文案后，作品文件夹会按作品名改名，返回 JSON 里的 `epId` 是新名字，后续命令优先用它（旧 epId 也能用，程序记着改名记录）。
- **用户自己的封面风格**：用户想照着自己的旧封面画时，把用户给的封面图复制进 `workspace/0_自定义参考封面/`（竖版、横版各一张最好），再用 `--style custom`。这个文件夹空着时 `prepare` 会返回 `warning`，`generate-covers` 会直接报错。
- **多尺寸人脸一致**：自己生图时先画一张 3:4 作基准，其余尺寸把这张基准图加进参考图、按新画幅重新排版，不要四张各画各的。

### Step 4：生图与自动裁切同步（自动同步至 `~/Downloads`）
任选以下最合适的一种方式完成出图：
1. **用你自身的图像生成工具（如 `image-generator`）**：读取 `prepare` 输出中每个 `coverTasks` 的 `refPaths`（真人照 + 风格样板 + 上期封面）与 `prompt` 生成高清原图，逐张导回：
   ```bash
   node cli.mjs import-cover --ep "<epId>" --key v34 --file "<生成的图片路径>"
   ```
2. **调用已配置的生图 API 或免 API 本地高清 HTML 引擎**：
   ```bash
   node cli.mjs generate-covers --ep "<epId>" --provider <seedream|gemini|openai|local_html>
   ```

## 后续一键全自动模式（无需再次询问）
当用户明确说「无需真人一键出」「按上次默认头像一键出」，或已在网页点击「交由 AI Agent 代画」生成了 `待画任务.json` 时：
- 若收到 `待画任务.json` 路径：直接读取该 JSON 里的 `tasks`（100% 严格按用户在网页锁定的 `chosenPortraitPath`、文字和尺寸生图），画完执行 `node cli.mjs import-cover` 回填，网页会自动轮询刷新！
- 若配置好默认无真人或常驻头像 + API/本地引擎，可直接一条命令跑通：
  ```bash
  node cli.mjs oneclick "<视频路径>" --portrait-mode none --style geek_cli --provider local_html --platforms douyin
  ```
