' 无黑窗后台确保写入服务在跑（供协议 / 快捷方式调用）
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
' 0 = 隐藏窗口；False = 不等待
sh.Run "cmd /c node write-server-ensure.mjs", 0, False
