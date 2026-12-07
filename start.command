#!/bin/bash
# macOS 双击启动器：自动重启最新代码并在浏览器打开工作台
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js（需要 Node.js 18+），请先安装：brew install node"
  read -p "按回车关闭"
  exit 1
fi
if ! command -v ffmpeg >/dev/null 2>&1 || ! command -v ffprobe >/dev/null 2>&1; then
  echo "未检测到 ffmpeg（抽帧、读视频时长、裁封面都要用它），请先在终端运行：brew install ffmpeg"
  command -v brew >/dev/null 2>&1 || echo "你的电脑还没装 Homebrew，先打开 https://brew.sh 按首页那一行命令安装，再装 ffmpeg"
  echo "装好后重新双击 start.command"
  read -p "按回车关闭"
  exit 1
fi
PORT=$(node scripts/port.mjs)
# 只重启发布台自己的旧进程；端口被别的程序占着就提示，不误杀
for PID in $(lsof -ti tcp:$PORT -sTCP:LISTEN 2>/dev/null); do
  if ps -o command= -p "$PID" | grep -q "server.mjs"; then
    kill "$PID" 2>/dev/null && sleep 1
  else
    echo "端口 $PORT 被其他程序占用（$(ps -o comm= -p "$PID")）。请在 config.local.json 里写 {\"port\": 6126} 换个端口后再双击。"
    read -p "按回车关闭"
    exit 1
  fi
done
nohup node server.mjs > server.log 2>&1 </dev/null &
sleep 1
open "http://localhost:$PORT"
echo "Video Publish Hub 已启动：http://localhost:$PORT"
