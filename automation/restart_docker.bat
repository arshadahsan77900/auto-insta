@echo off
echo === Restarting Docker Desktop ===

echo Shutting down WSL...
wsl --shutdown
timeout /t 3 /nobreak >nul

echo Killing Docker Desktop...
taskkill /F /IM "Docker Desktop.exe" 2>nul
taskkill /F /IM "com.docker.backend.exe" 2>nul 
taskkill /F /IM "com.docker.service" 2>nul
timeout /t 5 /nobreak >nul

echo Starting Docker Desktop...
start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"

echo Waiting for Docker to start...
:loop
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo Still waiting...
    goto loop
)

echo Docker is ready!
docker version
echo DOCKER_READY
