@echo off
echo ============================================
echo   SHORT VIDEO MAKER + INSTAGRAM AUTO UPLOAD
echo   %date% %time%
echo ============================================

:: Start the server if not running
echo Checking if server is running...
curl -s http://localhost:3123/health >nul 2>&1
if errorlevel 1 (
    echo Server is not running. Starting server...
    start "VideoServer" cmd /c "cd /d C:\Users\Ahsan\Desktop\free\short-video-maker && node dist\index.js"
    echo Waiting 90 seconds for server to initialize...
    timeout /t 90 /nobreak >nul
) else (
    echo Server is already running!
)

:: Run the automation (video + Instagram upload)
echo Starting video generation + Instagram upload...
cd /d C:\Users\Ahsan\Desktop\free\short-video-maker\automation
node automate.js one

echo ============================================
echo   Done! Video created + uploaded to Instagram
echo   Check automation\videos\ for local copy
echo ============================================
pause
