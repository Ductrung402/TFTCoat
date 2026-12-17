@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=

title TFTCoat Dev Launcher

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

echo [TFTCoat] Dang khoi dong TFTCoat o che do Dev (Hot Reload)...
call npm.cmd run dev

if errorlevel 1 (
  echo [TFTCoat] Ung dung Dev da thoat voi ma loi %ERRORLEVEL%.
  pause
  exit /b %ERRORLEVEL%
)

endlocal
