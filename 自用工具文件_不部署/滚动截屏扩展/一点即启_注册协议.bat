@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 注册「点开插件自动拉起写入服务」
echo ========================================
echo  只需做一次（不是开机自启）
echo  注册协议 scrollshot-write://
echo  之后：点扩展图标 / 开面板时自动后台拉起
echo  不会写入「启动」文件夹，也不会开机常驻
echo ========================================
echo.

set "VBS=%~dp0wake-write.vbs"

reg add "HKCU\Software\Classes\scrollshot-write" /ve /d "URL:Scrollshot Write Helper" /f >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$p='HKCU:\Software\Classes\scrollshot-write'; if(-not (Test-Path $p)){New-Item $p -Force|Out-Null}; New-ItemProperty -Path $p -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null; $c=Join-Path $p 'shell\open\command'; New-Item $c -Force | Out-Null; $vbs=(Resolve-Path -LiteralPath '%VBS%').Path; Set-ItemProperty -Path $c -Name '(default)' -Value ('wscript.exe //B \"'+$vbs+'\"')"

if errorlevel 1 (
  echo 注册失败。
  pause
  exit /b 1
)

echo 注册成功。正在试启一次（验证 Node 可用）…
wscript.exe //B "%VBS%"
timeout /t 1 >nul
echo.
echo 完成。可关掉本窗口。
echo 日常：点「滚动截屏」扩展图标即可；不必开机自启，也不必手开「启动写入服务.bat」。
pause
