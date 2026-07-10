@echo off
SETLOCAL
TITLE TG-Task Unified Runner

echo ==========================================
echo    TG-Task Unified Runner (v1.1)
echo ==========================================

:: 1. Environment Check
if not exist "backend\.env" (
    echo [!] ERROR: backend\.env not found.
    echo Please create it with your TELEGRAM_BOT_TOKEN and DATABASE_URL.
    pause
    exit /b
)

:: 2. Backend Setup
echo [1/5] Setting up Backend...
cd backend
if not exist "node_modules" (
    echo [i] Installing backend dependencies...
    call npm install
)
echo [i] Syncing database schema (Prisma)...
call npx prisma db push
cd ..

:: 3. Frontend Setup and Build
echo [2/5] Setting up and Building Frontend...
cd frontend
if not exist "node_modules" (
    echo [i] Installing frontend dependencies...
    call npm install
)
:: Ensure rollup dependency for Windows is present
if not exist "node_modules\@rollup\rollup-win32-x64-msvc" (
    echo [i] Installing missing rollup dependency...
    call npm install @rollup/rollup-win32-x64-msvc --save-dev
)
echo [i] Building Mini App for production...
call npm run build
cd ..

:: 4. Start Services
echo [3/5] Starting Unified Backend...
:: Backend now serves the frontend from frontend/dist
:: Kill existing node processes to free up ports if necessary
taskkill /F /IM node.exe /T 2>nul
start "TG-Task Unified Server" cmd /k "cd backend && npm run dev"

:: 5. Start Tunnel
echo [4/5] Starting ngrok Tunnel...
echo [i] Waiting 10 seconds for backend to warm up...
timeout /t 10 > nul

start "TG-Task Tunnel" cmd /k "ngrok start unified --config ngrok.yml"

:: 6. Final Instructions
echo [5/5] Setup Complete!
echo.
echo ------------------------------------------
echo ✅ ПРОЕКТ РАЗВЕРНУТ ПО ОДНОЙ ССЫЛКЕ:
echo ------------------------------------------
echo URL (для @BotFather): https://sanora-scapose-incommodiously.ngrok-free.dev
echo.
echo Все запросы (UI и API) теперь идут через этот адрес.
echo Бэкенд автоматически раздает файлы из frontend/dist.
echo ------------------------------------------
echo Нажмите любую клавишу, чтобы закрыть это окно.
pause
