@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=

title TFTCoat Launcher

where node >nul 2>nul
if errorlevel 1 (
  echo [TFTCoat] Khong tim thay Node.js trong PATH. Vui long cai dat Node.js LTS roi thu lai.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [TFTCoat] Chua co node_modules, dang cai dat dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo [TFTCoat] Cai dat dependencies that bai!
    pause
    exit /b 1
  )
)

if not exist "out\main\index.js" (
  echo [TFTCoat] Chua co ban build, dang chay npm run build...
  call npm.cmd run build
  if errorlevel 1 (
    echo [TFTCoat] Build that bai!
    pause
    exit /b 1
  )
)

echo [TFTCoat] Dang khoi dong TFTCoat...
if exist "node_modules\electron\dist\electron.exe" (
  "%CD%\node_modules\electron\dist\electron.exe" .
) else (
  call npm.cmd run preview
)

if errorlevel 1 (
  echo [TFTCoat] Ung dung da thoat voi ma loi %ERRORLEVEL%.
  pause
  exit /b %ERRORLEVEL%
)

endlocal
