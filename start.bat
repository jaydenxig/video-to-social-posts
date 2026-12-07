@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo 需要先安装 Node.js 18+：https://nodejs.org/
  pause
  exit /b 1
)
where ffmpeg >nul 2>nul
if %errorlevel% neq 0 (
  echo 未检测到 ffmpeg（抽帧、读视频时长、裁封面都要用它）。
  echo 请在「命令提示符」里运行：winget install Gyan.FFmpeg
  echo 装好后关掉这个窗口，重新双击 start.bat
  pause
  exit /b 1
)
for /f %%p in ('node scripts\port.mjs') do set PORT=%%p
if "%PORT%"=="" set PORT=6125
start "Video Publish Hub" cmd /c "node server.mjs"
timeout /t 2 >nul
start http://localhost:%PORT%
