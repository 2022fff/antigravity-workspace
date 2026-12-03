@echo off
chcp 65001 > nul
echo [庁舎の系譜] Windows実行ファイル (庁舎の系譜.exe) をビルドしています...
"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /out:"%~dp0..\gov-org-sim\庁舎の系譜.exe" "%~dp0Program.cs"
if %ERRORLEVEL% EQU 0 (
  echo ビルド完了: src\gov-org-sim\庁舎の系譜.exe
) else (
  echo ビルドに失敗しました。
)
pause
