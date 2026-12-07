#!/bin/bash
# 口播转写：自动跳过开头静音 → 逐词时间戳 SRT
#
# 用法: ./转写.sh <视频或音频> <输出前缀> ["专有名词1、专有名词2"]
# 输出: <前缀>_w.srt（逐词）+ 打印真实开口时刻
#
# 为什么要跳静音：whisper 会把第一句的时间戳算到 0 秒，
# 如果录制前有几秒静音，整段字幕就会比人声早。必须从真正开口处转写再把偏移加回去。

set -e
SRC="$1"; OUT="${2:-out}"; VOCAB="${3:-}"
MODEL="${WHISPER_MODEL:-$HOME/.whisper-models/ggml-large-v3-turbo.bin}"

[ -f "$SRC" ] || { echo "找不到文件: $SRC"; exit 1; }
[ -f "$MODEL" ] || { echo "找不到 whisper 模型: $MODEL（下载命令见 README「本地免费转写」一节）"; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

ffmpeg -loglevel error -i "$SRC" -ar 16000 -ac 1 -c:a pcm_s16le "$TMP/full.wav" -y

# 找第一段静音的结束点 = 真正开口时刻
ONSET=$(ffmpeg -hide_banner -nostats -i "$TMP/full.wav" \
        -af "silencedetect=noise=-32dB:d=0.4" -f null - 2>&1 \
        | grep -m1 "silence_end" | sed -E 's/.*silence_end: ([0-9.]+).*/\1/')
# 只有当静音是从 0 开始的才算开头静音
HEAD=$(ffmpeg -hide_banner -nostats -i "$TMP/full.wav" \
       -af "silencedetect=noise=-32dB:d=0.4" -f null - 2>&1 \
       | grep -m1 "silence_start" | sed -E 's/.*silence_start: ([0-9.-]+).*/\1/')
OFFSET=0
if [ -n "$ONSET" ] && [ -n "$HEAD" ]; then
  if awk "BEGIN{exit !($HEAD < 0.2)}"; then
    OFFSET=$(awk "BEGIN{printf \"%.2f\", ($ONSET > 0.15 ? $ONSET - 0.05 : 0)}")
  fi
fi
echo "真正开口时刻: ${OFFSET}s"

ffmpeg -loglevel error -ss "$OFFSET" -i "$TMP/full.wav" -c copy "$TMP/trim.wav" -y

PROMPT="以下是普通话口播。"
[ -n "$VOCAB" ] && PROMPT="${PROMPT}涉及词汇：${VOCAB}。"

whisper-cli -m "$MODEL" -f "$TMP/trim.wav" -l zh -np -ml 1 -osrt \
            -of "$TMP/w" --prompt "$PROMPT" >/dev/null 2>&1

# 把偏移加回去（用 Node 处理：发布台本来就要求装 Node，新电脑不一定有 python3）
node - "$TMP/w.srt" "${OUT}_w.srt" "$OFFSET" <<'JS'
const fs = require('fs');
const [src, dst, offStr] = process.argv.slice(2);
const off = Math.round(parseFloat(offStr) * 1000);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const fmt = (ms) => `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
const toMs = (t) => { const [h, m, s, ms] = t.match(/(\d+):(\d+):(\d+),(\d+)/).slice(1).map(Number); return ((h * 60 + m) * 60 + s) * 1000 + ms; };
const txt = fs.readFileSync(src, 'utf8').replace(/([\d:,]+) --> ([\d:,]+)/g, (_, a, b) => `${fmt(toMs(a) + off)} --> ${fmt(toMs(b) + off)}`);
fs.writeFileSync(dst, txt, 'utf8');
JS

echo "逐词字幕: ${OUT}_w.srt  （$(grep -c '^[0-9]*$' "${OUT}_w.srt") 条）"
