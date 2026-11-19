@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 滚动截屏-本地写入服务
echo 正在确保写入服务在后台运行…
echo （成功后可关掉本窗口；不必一直开着）
echo.
node "%~dp0write-server-ensure.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败：请确认已安装 Node.js，并加入 PATH。
  pause
  exit /b 1
)
echo.
echo 已在后台运行（http://127.0.0.1:19528）。本窗口可关。
timeout /t 2 >nul
