@echo off
chcp 65001 >nul
setlocal

for /f "usebackq delims=" %%D in (`powershell.exe -NoProfile -Command "try { (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path } catch { Join-Path $env:USERPROFILE 'Downloads' }"`) do set "DOWNLOADS_DIR=%%D"
if "%DOWNLOADS_DIR%"=="" set "DOWNLOADS_DIR=%USERPROFILE%\Downloads"
set "INSTALL_DIR=%DOWNLOADS_DIR%\extension"
set "UPDATER_PS=%INSTALL_DIR%\.filmsync-updater.ps1"

echo ============================================================
echo  Film Partisi - Windows Yerinde Otomatik Guncelleyici
echo  Hedef klasor: %INSTALL_DIR%
echo ============================================================

if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

> "%UPDATER_PS%" (
  echo $ErrorActionPreference = 'Stop'
  echo $pagesUrl = 'https://bekircansnk.github.io/filmsync-watch-party'
  echo $rawUrl = 'https://raw.githubusercontent.com/bekircansnk/filmsync-watch-party/main/docs'
  echo try { $downloads = ^(New-Object -ComObject Shell.Application^).NameSpace^('shell:Downloads'^).Self.Path } catch { $downloads = Join-Path $env:USERPROFILE 'Downloads' }
  echo if ^(-not $downloads^) { $downloads = Join-Path $env:USERPROFILE 'Downloads' }
  echo $installDir = Join-Path $downloads 'extension'
  echo if ^(-not ^(Test-Path $installDir^)^) { New-Item -ItemType Directory -Path $installDir -Force ^| Out-Null }
  echo $ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds^(^)
  echo $remote = $null
  echo $activeBase = $pagesUrl
  echo try { $remote = Invoke-RestMethod -Uri "$pagesUrl/version.json?t=$ts" -TimeoutSec 10 } catch {
  echo   try { $remote = Invoke-RestMethod -Uri "$rawUrl/version.json?t=$ts" -TimeoutSec 10; $activeBase = $rawUrl } catch {}
  echo }
  echo if ^(-not $remote -or -not $remote.version^) { exit 0 }
  echo $localVerFile = Join-Path $installDir 'version.json'
  echo $localVer = ''
  echo if ^(Test-Path $localVerFile^) { try { $localVer = ^(Get-Content $localVerFile -Raw ^| ConvertFrom-Json^).version } catch {} }
  echo if ^($localVer -eq $remote.version -and ^(Test-Path ^(Join-Path $installDir 'manifest.json'^)^)^) { exit 0 }
  echo $tmpRoot = Join-Path $env:TEMP ^('filmpartisi_' + [guid]::NewGuid^(^).ToString^('N'^)^)
  echo New-Item -ItemType Directory -Path $tmpRoot -Force ^| Out-Null
  echo try {
  echo   $zipPath = Join-Path $tmpRoot 'ext.zip'
  echo   try { Invoke-WebRequest -Uri "$activeBase/film-partisi-extension.zip?t=$ts" -OutFile $zipPath -TimeoutSec 60 } catch {
  echo     Invoke-WebRequest -Uri "$rawUrl/film-partisi-extension.zip?t=$ts" -OutFile $zipPath -TimeoutSec 60
  echo   }
  echo   if ^($remote.sha256^) {
  echo     $actual = ^(Get-FileHash -Path $zipPath -Algorithm SHA256^).Hash.ToLower^(^)
  echo     if ^($actual -ne $remote.sha256.ToLower^(^)^) { throw 'SHA-256 dogrulama hatasi!' }
  echo   }
  echo   $unpack = Join-Path $tmpRoot 'unpack'
  echo   Expand-Archive -Path $zipPath -DestinationPath $unpack -Force
  echo   $extSub = Join-Path $unpack 'extension'
  echo   $srcDir = if ^(Test-Path ^(Join-Path $extSub 'manifest.json'^)^) { $extSub } else { $unpack }
  echo   if ^(-not ^(Test-Path ^(Join-Path $srcDir 'manifest.json'^)^)^) { throw 'manifest.json bulunamadi!' }
  echo   Get-ChildItem -Path $installDir -Force ^| Where-Object { $_.Name -ne '.filmsync-updater.ps1' } ^| Remove-Item -Recurse -Force
  echo   Copy-Item -Path ^(Join-Path $srcDir '*'^) -Destination $installDir -Recurse -Force
  echo } finally {
  echo   Remove-Item -Path $tmpRoot -Recurse -Force -ErrorAction SilentlyContinue
  echo }
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%UPDATER_PS%"

schtasks /Create /F /TN "FilmPartisiAutoUpdate" /SC MINUTE /MO 15 /TR "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"%UPDATER_PS%\"" >nul 2>&1

echo.
echo [OK] %INSTALL_DIR% guncel surume getirildi ve 15 dakikalik oto-guncelleme kuruldu!
echo.
echo - Chrome'da 'Indirilenler\extension' zaten yukluyse TEKRAR YUKLEME GEREKMEZ;
echo   eklenti otomatik yenilenir (veya popup icinden 'Yenile' butonuna basin).
echo - Ilk kez yukluyorsaniz chrome://extensions -^> Paketlenmemis oge yukle -^> %INSTALL_DIR%
echo.
start "" explorer.exe "%INSTALL_DIR%"
pause
