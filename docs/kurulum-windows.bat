@echo off
chcp 65001 >nul
setlocal

set "INSTALL_DIR=%LOCALAPPDATA%\FilmPartisi"
set "UPDATER_PS=%INSTALL_DIR%\updater.ps1"

echo =======================================================
echo  Film Partisi - Windows Otomatik Guncelleyici Kurulumu
echo  Kurulum dizini: %INSTALL_DIR%
echo =======================================================

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

> "%UPDATER_PS%" (
  echo $ErrorActionPreference = 'Stop'
  echo $baseUrl = 'https://bekircansnk.github.io/filmsync-watch-party'
  echo $installDir = Join-Path $env:LOCALAPPDATA 'FilmPartisi'
  echo $ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds^(^)
  echo $remote = Invoke-RestMethod -Uri "$baseUrl/version.json?t=$ts" -TimeoutSec 15
  echo if ^(-not $remote -or -not $remote.version^) { exit 0 }
  echo $localVerFile = Join-Path $installDir 'version.json'
  echo $localVer = ''
  echo if ^(Test-Path $localVerFile^) {
  echo   try { $localVer = ^(Get-Content $localVerFile -Raw ^| ConvertFrom-Json^).version } catch {}
  echo }
  echo if ^($localVer -eq $remote.version -and ^(Test-Path ^(Join-Path $installDir 'manifest.json'^)^)^) { exit 0 }
  echo $tmpRoot = Join-Path $env:TEMP ^('filmpartisi_' + [guid]::NewGuid^(^).ToString^('N'^)^)
  echo New-Item -ItemType Directory -Path $tmpRoot -Force ^| Out-Null
  echo try {
  echo   $zipPath = Join-Path $tmpRoot 'ext.zip'
  echo   Invoke-WebRequest -Uri "$baseUrl/film-partisi-extension.zip?t=$ts" -OutFile $zipPath -TimeoutSec 60
  echo   if ^($remote.sha256^) {
  echo     $actual = ^(Get-FileHash -Path $zipPath -Algorithm SHA256^).Hash.ToLower^(^)
  echo     if ^($actual -ne $remote.sha256.ToLower^(^)^) { throw 'SHA-256 dogrulama hatasi!' }
  echo   }
  echo   $unpack = Join-Path $tmpRoot 'unpack'
  echo   Expand-Archive -Path $zipPath -DestinationPath $unpack -Force
  echo   $extSub = Join-Path $unpack 'extension'
  echo   $srcDir = if ^(Test-Path ^(Join-Path $extSub 'manifest.json'^)^) { $extSub } else { $unpack }
  echo   if ^(-not ^(Test-Path ^(Join-Path $srcDir 'manifest.json'^)^)^) { throw 'manifest.json bulunamadi!' }
  echo   Get-ChildItem -Path $installDir -Force ^| Where-Object { $_.Name -ne 'updater.ps1' } ^| Remove-Item -Recurse -Force
  echo   Copy-Item -Path ^(Join-Path $srcDir '*'^) -Destination $installDir -Recurse -Force
  echo } finally {
  echo   Remove-Item -Path $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
  echo }
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%UPDATER_PS%"

schtasks /Create /F /TN "FilmPartisiAutoUpdate" /SC MINUTE /MO 30 /TR "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%UPDATER_PS%\"" >nul 2>&1

echo.
echo [OK] Film Partisi kuruldu ve 30 dakikalik otomatik guncelleme aktif edildi!
echo.
echo Son tek seferlik adim:
echo   1^) Chrome'da chrome://extensions acin ve Gelistirici modunu acin.
echo   2^) "Paketlenmemis oge yukle" ile su klasoru secin:
echo      %INSTALL_DIR%
echo.
start "" explorer.exe "%INSTALL_DIR%"
pause
