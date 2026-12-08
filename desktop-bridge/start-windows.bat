@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv" (
  echo Creating Python virtual environment...
  python -m venv .venv
)
call ".venv\Scripts\activate.bat"
pip install -q -r requirements.txt
echo Starting Framely Local Desktop Cursor Bridge on ws://127.0.0.1:48123 ...
python framely_bridge.py %*
pause
