@echo off & chcp 65001 >nul
:: 自动定位项目根目录（脚本所在目录的上一级），避免硬编码路径导致移动项目后失效
pushd "%~dp0.." >nul 2>&1
set PROJECT_PATH=%CD%
popd >nul
set DEV_URL=http://127.0.0.1:8787/

echo.
echo   (((((((((((((((((((((((((((((((((((((((((((((((((
echo   (                                                (
echo   (   *  .   *    .  *      .   *    .  *   .  *   (
echo   (      *   .   米奇妙妙屋 v2.0   .   *    .       (
echo   (   *      .   *    .   *    .      *   .         (
echo   (                                                (
echo   (((((((((((((((((((((((((((((((((((((((((((((((((((
echo.
echo   [INIT] 妙妙屋正在打哈欠... 伸个懒腰~ (zzZ)
ping -n 2 127.0.0.1 >nul
echo   [OK]   Node.js 引擎已点火 🔥  咔哒咔哒...轰隆隆！
echo   [OK]   npm 包管理器已就位 📦  里面塞满了好东西！
ping -n 2 127.0.0.1 >nul
echo   [WARN] ⚠️ 警告：检测到程序员咖啡因浓度低于阈值！
echo          └─ 建议立即投喂一杯拿铁，否则可能出现写bug症状 (☉_☉)
ping -n 2 127.0.0.1 >nul
echo   [INFO] 正在绕过次元壁防火墙... [██████████] 100%%
echo          └─ 穿越成功！已抵达代码的彼方 ✨
echo.
echo   +----------------------------------------------+
echo   ^|   "妙妙屋里没有魔法，只有 127.0.0.1:8787"     ^|
echo   ^|         —— 但偶尔也会出现奇迹 (bug)            ^|
echo   +----------------------------------------------+
echo.

cd /d "%PROJECT_PATH%"
if %errorlevel% neq 0 ( 
    echo   [FATAL] 💥 哎呀！找不到妙妙屋的入口！
    echo          └─ 路径 %PROJECT_PATH% 似乎不存在...
    echo          └─ 也许妙妙屋被外星人绑架了？^(｡•́︿•̀｡^)
    pause 
    exit /b 1 
)

echo   [START] 大门已就绪，正在念咒语... "Oh CRUD, let there be code!"
echo   [CMD]   咒语翻译: ^> npm run dev
echo   [HINT]  Vite 将自动打开 %DEV_URL%，并按本机配置自动登录。
echo.

:: 启动开发服务器
call npm run dev
pause
