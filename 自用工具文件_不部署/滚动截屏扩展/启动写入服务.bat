@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 滚动截屏-本地写入服务
echo 滚动截屏本地写入服务（用于去掉「来自网络」标记，资源管理器才能预览）
echo 保持本窗口开着；面板保存时会自动走本服务。
echo.
node "%~dp0write-server.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败：请确认已安装 Node.js，并加入 PATH。
  pause
)
