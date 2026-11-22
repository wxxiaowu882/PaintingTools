' Wake write helper for scrollshot-write:// (opened by extension icon; NOT Windows Startup)
Option Explicit
Dim fso, sh, dir, nodeExe, cand1, cand2, script, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir

nodeExe = ""
cand1 = sh.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
cand2 = sh.ExpandEnvironmentStrings("%LocalAppData%\Programs\node\node.exe")
If fso.FileExists(cand1) Then nodeExe = cand1
If nodeExe = "" And fso.FileExists(cand2) Then nodeExe = cand2
If nodeExe = "" Then nodeExe = "node"

script = dir & "\write-server-ensure.mjs"
cmd = """" & nodeExe & """ """ & script & """"
' Hidden; wait until ensure exits (server stays detached)
sh.Run cmd, 0, True
