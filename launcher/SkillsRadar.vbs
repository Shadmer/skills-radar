Option Explicit

Dim fso, shell, launcherDir, startCmd, result
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

launcherDir = fso.GetParentFolderName(WScript.ScriptFullName)
startCmd = fso.BuildPath(launcherDir, "start-radar.cmd")
If Not fso.FileExists(startCmd) Then startCmd = fso.BuildPath(launcherDir, "launcher\start-radar.cmd")

' Wait for the hidden launcher so that a failure does not look like a lost click.
result = shell.Run("cmd.exe /d /s /c " & Chr(34) & Chr(34) & startCmd & Chr(34) & Chr(34), 0, True)
If result = 2 Then
  MsgBox "A different version of Skills Radar is already running." & vbCrLf & "Run launcher\stop-radar.cmd in its folder, then open Skills Radar again.", vbInformation, "Skills Radar"
ElseIf result <> 0 Then
  MsgBox "Could not start Skills Radar." & vbCrLf & "Run launcher\start-radar.cmd in a terminal to see the details.", vbExclamation, "Skills Radar"
End If
WScript.Quit result
