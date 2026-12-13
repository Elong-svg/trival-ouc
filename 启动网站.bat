@echo off
chcp 65001 >nul
echo ========================================
echo   YExplorer 海大文旅AI助手
echo   正在启动服务...
echo ========================================
echo.

cd /d "%~dp0"

echo [1/2] 检查Python环境...
python --version >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到Python环境！
    echo 请先安装Python 3.11: https://www.python.org/downloads/
    pause
    exit /b 1
)
echo [成功] Python环境已就绪

echo.
echo [2/2] 安装依赖并启动服务...
if not exist ".venv\Scripts\python.exe" (
    python -m venv .venv
    if errorlevel 1 goto :failed
)
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto :failed
pwsh -NoProfile -File ".\启动研学数据库.ps1"
if errorlevel 1 goto :assistant
".venv\Scripts\python.exe" -m flask --app app init-campus
if errorlevel 1 goto :assistant
echo http://127.0.0.1:5000/campus
goto :run

:assistant
echo [提示] 课堂数据库未就绪，本次仅启动原研学助手。
:run
".venv\Scripts\python.exe" run.py
if errorlevel 1 goto :failed
exit /b 0

:failed
echo [错误] 请检查上方提示、Python 环境和网络连接。
pause
exit /b 1
