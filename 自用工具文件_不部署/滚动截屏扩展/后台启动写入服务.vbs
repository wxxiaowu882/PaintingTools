' 兼容旧名：转调 wake-write.vbs（点开插件拉起；非开机自启）
Option Explicit
Dim fso, sh, dir, wake
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
wake = dir & "\wake-write.vbs"
sh.Run "wscript.exe //B """ & wake & """", 0, True
