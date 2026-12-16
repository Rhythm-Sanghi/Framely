# Framely Local Desktop Cursor Bridge

Optional 100% offline localhost companion (`ws://127.0.0.1:48123`) that captures OS-wide cursor coordinates, clicks, and strictly opt-in allowlisted shortcut keycaps when recording native desktop apps such as **VS Code, Terminal, Blender, Figma Desktop, or PowerPoint**.

## 1-Click Launch (Recommended)

- **Windows:** Double-click `start-windows.bat` (auto-creates `.venv`, installs dependencies, and launches `framely_bridge.py`).
- **macOS / Linux:** Run `./start-mac-linux.sh` in Terminal (`chmod +x start-mac-linux.sh` first).

Optional CLI flags:

- `--window`: Record coordinates relative to the active foreground window instead of full display.
- `--enable-shortcuts`: Allow paired Framely sessions to opt into allowlisted shortcut keycaps (cursor-only is the default).
- `--dev`: Allow local Framely dev/preview loopback origins (`http://localhost:5173`, `http://localhost:4173`, `http://127.0.0.1:5173`, `http://127.0.0.1:4173`).

## Manual Setup & Short-Lived Pairing

```bash
pip install -r requirements.txt
python framely_bridge.py
```

The bridge prints a short-lived one-time **Pairing Code** (`XXXX-XXXX`, valid 5 minutes). Paste that code inside Framely's **Tools -> Cursor Tracking Companions -> Desktop Cursor Bridge -> Pair & Connect** before starting your screen recording. Stopping recording or closing the tab immediately revokes capture authorization and rotates the pairing code.

## Privacy & Security Guarantees

- **Strict Origin & Pairing Gate:** Binds strictly to `127.0.0.1:48123`, trusts only `https://framely.works` by default (exact parsed URL match), and rejects capture commands from unpaired clients.
- **Cursor-Only by Default:** Keyboard capture is disabled unless both `--enable-shortcuts` is enabled locally and the user opts in within Framely.
- **AltGr & Printable Protection:** Suppresses Windows/international `AltGr` (`Ctrl+Alt` synthesis), `Alt+Ctrl` printable characters, and raw typing. Shortcut collection is strictly limited to safe command allowlists.
- **macOS Users:** Grant **Accessibility / Input Monitoring** to Terminal/Python in System Settings -> Privacy & Security.
