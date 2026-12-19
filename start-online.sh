#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js LTS"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/3] 首次运行，正在安装依赖..."
  npm install
fi

if [ ! -f "dist/index.html" ]; then
  echo "[2/3] 正在打包前端与联机服务端..."
  npm run build
fi

echo "[3/3] 正在启动联机服务器 (端口 3000)..."
echo "  本机打开: http://localhost:3000"
echo "  远程好友: 映射本地 3000 端口 (如 SakuraFrp / cpolar / ZeroTier) 后在游戏内点「一键开房」即可。"
npm start
