@echo off
chcp 65001 >nul
title 铝皮罐头大战 - 一键本地联机开服
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js LTS (https://nodejs.org)
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] 首次运行，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，可尝试切换国内镜像: npm config set registry https://registry.npmmirror.com
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [2/3] 正在打包前端与联机服务端...
  call npm run build
  if errorlevel 1 (
    echo [错误] 构建失败
    pause
    exit /b 1
  )
)

echo [3/3] 正在启动联机服务器 (端口 3000)...
echo.
echo   本机打开: http://localhost:3000
echo   远程好友: 用 SakuraFrp / cpolar / ZeroTier 映射本地 3000 端口后，在游戏内点「一键开房」即可。
echo.
call npm start
pause
