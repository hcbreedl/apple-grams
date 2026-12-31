@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org, then run this again. & pause & exit /b 1)
node -e "const v=process.versions.node.split('.');process.exit(v[0]*1000+v[1]*1>=20011?0:1)" || (echo Node.js 20.11 or newer is needed. Get the LTS version from https://nodejs.org, then run this again. & pause & exit /b 1)
rem Also repairs a setup that was interrupted.
call npm ls --omit=dev --all >nul 2>nul || (echo Setting up, first run only... & call npm install --omit=dev --no-audit --no-fund || (echo Setup failed. Check your internet connection. & pause & exit /b 1))
node server\index.js
pause
