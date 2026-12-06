@echo off
setlocal
set "CI=true"
cd /d "D:\01_Dev\06_AI_Proj\12_GBA-ELink-WebUI\elink-web\repository"
if errorlevel 1 goto failed
echo Local ELink page: http://127.0.0.1:5176/
echo Keep this window open while testing. Press Ctrl+C to stop.
node node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5176 --strictPort
if errorlevel 1 goto failed
exit /b 0
:failed
echo Local server did not start. If port 5176 is already in use, open the URL above.
pause
exit /b 1
