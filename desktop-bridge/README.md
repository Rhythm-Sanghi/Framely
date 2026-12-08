# Framely Local Desktop Cursor Bridge

Optional 100% offline localhost companion (`ws://127.0.0.1:48123`) that captures OS-wide cursor coordinates, clicks, and modifier shortcut chords (never plain typed text) when recording native desktop apps such as **VS Code, Terminal, Blender, Figma Desktop, or PowerPoint**.

## 1-Click Launch (Recommended)

- **Windows:** Double-click `start-windows.bat` (auto-creates `.venv`, installs dependencies, and launches `framely_bridge.py`).
- **macOS / Linux:** Run `./start-mac-linux.sh` in Terminal (`chmod +x start-mac-linux.sh` first).

Pass `--window` (`start-windows.bat --window` or `./start-mac-linux.sh --window`) if recording a single application window rather than your full display.

## Manual Setup

```bash
pip install -r requirements.txt
python framely_bridge.py
```

Keep the terminal open, then click **"Connect / Test Bridge"** inside Framely's **Cursor Companions -> Desktop Cursor Bridge** modal before clicking **Select Screen & Record**. Framely automatically reconnects (up to 3 silent retries) if you restart the bridge during a session.

## Privacy Guarantees
- Binds strictly to `127.0.0.1:48123` (never exposed to LAN or external networks).
- Shortcut-chord filter: plain typing without `Ctrl`/`Cmd`/`Alt` is never recorded or buffered.
- macOS users: grant **Accessibility / Input Monitoring** to Terminal/Python in System Settings -> Privacy & Security.
