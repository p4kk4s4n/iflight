@echo off
title AetherWing Offline Wi-Fi Co-Op Host
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo [AetherWing] Building dist/ first...
  call npm run build
)
echo [AetherWing] Starting local LAN server on TCP port 3000...
echo [Tip] If phones cannot connect, allow Node.js on Private Networks in Windows Defender Firewall.
node server\lanServer.mjs
pause
