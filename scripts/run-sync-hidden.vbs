Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
rootDir = fso.GetParentFolderName(scriptDir)
appData = sh.ExpandEnvironmentStrings("%APPDATA%")

nodeExe = ""
If fso.FileExists(appData & "\fnm\aliases\default\node.exe") Then
  nodeExe = appData & "\fnm\aliases\default\node.exe"
ElseIf fso.FolderExists(appData & "\fnm\node-versions") Then
  For Each subf In fso.GetFolder(appData & "\fnm\node-versions").SubFolders
    If fso.FileExists(subf.Path & "\installation\node.exe") Then
      nodeExe = subf.Path & "\installation\node.exe"
    End If
  Next
End If
If nodeExe = "" Then nodeExe = "node"

sh.CurrentDirectory = rootDir
sh.Run """" & nodeExe & """ """ & scriptDir & "\sync-to-cloud.mjs""", 0, False
