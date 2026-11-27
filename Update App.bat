@echo off
setlocal
title Update Prototype
pushd "%~dp0"
if errorlevel 1 goto failed

echo Updating Prototype from this folder's current code.
echo Your saved app data is kept by the installer.
echo.
powershell -NoProfile -Command "if (Get-Process -Name prototype_app -ErrorAction SilentlyContinue) { Write-Host 'Close Prototype first, then run this file again.'; exit 1 }"
if errorlevel 1 goto failed

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Node.js and npm must be installed and available on PATH.
  goto failed
)
rem Reinstall when node_modules is missing or older than package-lock.json (npm writes node_modules\.package-lock.json).
powershell -NoProfile -Command "$m = Get-Item 'node_modules/.package-lock.json' -ErrorAction SilentlyContinue; if (-not $m -or (Get-Item 'package-lock.json').LastWriteTime -gt $m.LastWriteTime) { exit 1 }"
if errorlevel 1 (
  echo Installing dependencies...
  call npm ci
  if errorlevel 1 goto failed
)

echo Building the desktop app and its bundled study adapter...
rem Favor quick rebuilds for local updates. Cargo caches dependencies after the first build.
set "CARGO_PROFILE_RELEASE_LTO=false"
set "CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16"
call npm run tauri build -- --bundles nsis
if errorlevel 1 goto failed

echo Installing the update...
rem Tauri embeds NSS in the installer executable, then restores UNK in the build output.
rem Verify the installed bytes against the build with that bundle marker adjusted in memory.
powershell -NoProfile -Command "$ErrorActionPreference = 'Stop'; try { if (Get-Process -Name prototype_app -ErrorAction SilentlyContinue) { throw 'Close Prototype before installing, then run this file again.' }; $installer = Get-ChildItem -LiteralPath 'src-tauri/target/release/bundle/nsis' -Filter '*-setup.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if (-not $installer) { throw 'Desktop installer was not found.' }; $result = Start-Process -FilePath $installer.FullName -ArgumentList '/S' -WindowStyle Hidden -Wait -PassThru; if ($result.ExitCode -ne 0) { throw ('Installer failed with exit code ' + $result.ExitCode) }; $installed = Join-Path $env:LOCALAPPDATA 'prototype_app'; foreach ($pair in @(@('src-tauri/target/release/prototype_app.exe', 'prototype_app.exe'), @('mcp/dist/server.mjs', 'mcp/server.mjs'))) { $target = Join-Path $installed $pair[1]; $expectedBytes = [IO.File]::ReadAllBytes((Join-Path (Get-Location) $pair[0])); if ($pair[1] -eq 'prototype_app.exe') { $marker = '__TAURI_BUNDLE_TYPE_VAR_'; $offset = [Text.Encoding]::ASCII.GetString($expectedBytes).IndexOf($marker + 'UNK' + [char]0, [StringComparison]::Ordinal); if ($offset -lt 0) { throw 'Tauri bundle marker was not found.' }; [Text.Encoding]::ASCII.GetBytes('NSS').CopyTo($expectedBytes, $offset + $marker.Length) }; $sha = [Security.Cryptography.SHA256]::Create(); try { $expectedHash = [BitConverter]::ToString($sha.ComputeHash($expectedBytes)).Replace('-', '') } finally { $sha.Dispose() }; if ($expectedHash -ne (Get-FileHash -LiteralPath $target).Hash) { throw ('Installed file verification failed: ' + $target) } }; Write-Host 'Update installed and verified. Open Prototype from your usual shortcut.' } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 goto failed

popd
echo.
pause
exit /b 0

:failed
echo.
echo Update stopped. Review the message above; the update was not confirmed.
popd
pause
exit /b 1
