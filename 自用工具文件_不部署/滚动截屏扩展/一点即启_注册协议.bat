@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 注册「打开面板自动拉起写入服务」
echo 只需做一次：注册协议 scrollshot-write://
echo 之后打开滚动截屏面板时，若服务没开会自动后台拉起。
echo.

set "VBS=%~dp0后台启动写入服务.vbs"

reg add "HKCU\Software\Classes\scrollshot-write" /ve /d "URL:Scrollshot Write Helper" /f >nul
reg add "HKCU\Software\Classes\scrollshot-write" /v "URL Protocol" /d "" /f >nul
reg add "HKCU\Software\Classes\scrollshot-write\shell\open\command" /ve /t REG_SZ /d "wscript.exe //B \"%VBS%\"" /f >nul

if errorlevel 1 (
  echo 注册失败。
  pause
  exit /b 1
)

echo 注册成功。正在试启一次…
wscript.exe //B "%VBS%"
timeout /t 1 >nul
echo.
echo 完成。可关掉本窗口；日常不必再手开「启动写入服务.bat」。
pause
