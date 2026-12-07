# AGENTS.md · AI 协同驱动指南

欢迎使用 **Video Publish Hub**（开源作者：**赢政用AI / Jayden**）。无论你是 Claude Code、Gemini、Antigravity、Codex、Cursor 还是 Windsurf，请严格按以下步骤帮用户把视频一键变成多平台文案与封面发布包：

1. **查看完整操作规程**：先阅读 `skills/video-publish-hub/SKILL.md`。
2. **核心守则**：
   - **选头像必停关卡**：运行 `node cli.mjs intake <视频>` 后，若 `portraitMode` 为 `frame` 且用户未指定免人像/常驻头像，**必须先展示 `候选截图/候选一览.jpg`（`#1~#8` 编号九宫格）让用户挑选**，绝不可替用户盲选！
   - **零编造红线**：视频里没明确承诺送免费资料时，严禁在任何平台文案或封面角标里编造“评论区扣XX领资料”或“附XX清单”。
   - **人像一致性**：若一期需要生成多个尺寸（如 `3:4`、`9:16`、`4:3`、`16:9`）且含真人出镜，先生成一张高颜值基准图（如 `4:3` 或 `3:4`），其余尺寸以其为底图延展重构，确保同一期所有封面人脸颜值、光线和衣服 100% 一致。
   - **归档回填**：所有生成的封面原图统一通过 `node cli.mjs import-cover --ep <epId> --key <key> --file <path>` 导回，程序会自动完成标准分辨率裁切、YouTube 2MB 体积控制、离线 `发布.html` 更新以及 `~/Downloads` 同步。
