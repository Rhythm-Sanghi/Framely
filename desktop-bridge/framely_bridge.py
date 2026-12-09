#!/usr/bin/env python3
"""
Framely Local Desktop Cursor Bridge (v1.0.0)
100% offline, localhost-only (ws://127.0.0.1:48123) companion capturing
OS-wide normalized cursor coordinates, clicks, and shortcut chords (with modifiers)
for full-screen / native desktop app recordings in Framely.
"""

import asyncio
import argparse
import errno
import json
import platform
import signal
import sys
import threading
import time
from http import HTTPStatus
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import urlparse

from pynput import keyboard, mouse
import websockets

HOST = "127.0.0.1"
PORT = 48123
VERSION = "1.0.0"


def is_allowed_origin(origin: Optional[str]) -> bool:
    """Restrict WebSocket connections to trusted Framely Studio and loopback origins."""
    if not origin:
        return True  # Non-browser loopback CLI clients do not send Origin
    try:
        parsed = urlparse(origin.strip())
    except Exception:
        return False
    host = (parsed.hostname or "").lower()
    scheme = (parsed.scheme or "").lower()
    if scheme == "https" and (
        host == "framely.works"
        or host == "www.framely.works"
        or host == "framely.pages.dev"
        or host.endswith(".framely.pages.dev")
        or host == "framely-studio.workers.dev"
        or host.endswith(".framely-studio.workers.dev")
    ):
        return True
    if scheme in ("http", "https") and host in ("localhost", "127.0.0.1"):
        return True
    return False


def _validate_ws_origin(connection: Any, request: Any) -> Any:
    """Reject cross-origin WebSocket upgrades from untrusted web pages (HTTP 403)."""
    headers = getattr(request, "headers", None)
    if headers is None and hasattr(connection, "get"):
        headers = connection
    origin = headers.get("Origin") if headers is not None else None
    if not is_allowed_origin(origin):
        respond = getattr(connection, "respond", None)
        if callable(respond):
            return respond(HTTPStatus.FORBIDDEN, "Forbidden origin\n")
        return (HTTPStatus.FORBIDDEN, [("Content-Type", "text/plain")], b"Forbidden origin\n")
    return None

MODIFIER_MAP = {
    keyboard.Key.ctrl: "Ctrl",
    keyboard.Key.ctrl_l: "Ctrl",
    keyboard.Key.ctrl_r: "Ctrl",
    keyboard.Key.shift: "Shift",
    keyboard.Key.shift_l: "Shift",
    keyboard.Key.shift_r: "Shift",
    keyboard.Key.alt: "Alt",
    keyboard.Key.alt_l: "Alt",
    keyboard.Key.alt_r: "Alt",
    keyboard.Key.cmd: "Cmd",
    keyboard.Key.cmd_l: "Cmd",
    keyboard.Key.cmd_r: "Cmd",
}


def detect_screen_bounds() -> tuple[int, int, int, int]:
    """Returns (origin_x, origin_y, width, height) covering primary or virtual desktop bounds."""
    try:
        if sys.platform.startswith("win"):
            import ctypes
            user32 = ctypes.windll.user32
            user32.SetProcessDPIAware()
            vx = int(user32.GetSystemMetrics(76))  # SM_XVIRTUALSCREEN
            vy = int(user32.GetSystemMetrics(77))  # SM_YVIRTUALSCREEN
            vw = int(user32.GetSystemMetrics(78))  # SM_CXVIRTUALSCREEN
            vh = int(user32.GetSystemMetrics(79))  # SM_CYVIRTUALSCREEN
            if vw > 0 and vh > 0:
                return vx, vy, vw, vh
            pw = int(user32.GetSystemMetrics(0)) or 1920
            ph = int(user32.GetSystemMetrics(1)) or 1080
            return 0, 0, pw, ph
    except Exception:
        pass
    try:
        import tkinter as tk
        root = tk.Tk()
        root.withdraw()
        w, h = root.winfo_screenwidth(), root.winfo_screenheight()
        root.destroy()
        return 0, 0, int(w) or 1920, int(h) or 1080
    except Exception:
        return 0, 0, 1920, 1080


def detect_monitor_rect_for_point(x: int, y: int) -> Optional[Tuple[int, int, int, int]]:
    """On Windows, resolves the specific monitor (left, top, width, height) containing (x, y)."""
    try:
        if sys.platform.startswith("win"):
            import ctypes
            from ctypes import wintypes

            class MONITORINFO(ctypes.Structure):
                _fields_ = [
                    ("cbSize", wintypes.DWORD),
                    ("rcMonitor", wintypes.RECT),
                    ("rcWork", wintypes.RECT),
                    ("dwFlags", wintypes.DWORD),
                ]

            user32 = ctypes.windll.user32
            pt = wintypes.POINT(x, y)
            hmon = user32.MonitorFromPoint(pt, 2)  # MONITOR_DEFAULTTONEAREST
            if hmon:
                info = MONITORINFO()
                info.cbSize = ctypes.sizeof(MONITORINFO)
                if user32.GetMonitorInfoW(hmon, ctypes.byref(info)):
                    r = info.rcMonitor
                    w = r.right - r.left
                    h = r.bottom - r.top
                    if w > 0 and h > 0:
                        return int(r.left), int(r.top), int(w), int(h)
    except Exception:
        pass
    return None


def detect_foreground_window_rect() -> Optional[Tuple[int, int, int, int]]:
    """Optional active-window bounds (left, top, width, height) for --window mode."""
    try:
        if sys.platform.startswith("win"):
            import ctypes
            from ctypes import wintypes

            user32 = ctypes.windll.user32
            hwnd = user32.GetForegroundWindow()
            if hwnd:
                rect = wintypes.RECT()
                if user32.GetWindowRect(hwnd, ctypes.byref(rect)):
                    w = rect.right - rect.left
                    h = rect.bottom - rect.top
                    if w > 120 and h > 120:
                        return int(rect.left), int(rect.top), int(w), int(h)
    except Exception:
        pass
    return None


class BridgeState:
    def __init__(self, track_window: bool = False) -> None:
        self.track_window = track_window
        ox, oy, sw, sh = detect_screen_bounds()
        self.origin_x, self.origin_y = ox, oy
        self.bounds_w, self.bounds_h = sw, sh
        self.screen_w, self.screen_h = sw, sh
        self.capturing = False
        self.start_wall_ms = 0.0
        self.last_move_ms = 0.0
        self.lock = threading.Lock()
        self.cursor_events: List[Dict[str, Any]] = []
        self.key_events: List[Dict[str, Any]] = []
        self.active_modifiers: Set[str] = set()

    def _refresh_bounds(self) -> None:
        ox, oy, sw, sh = detect_screen_bounds()
        if self.track_window:
            rect = detect_foreground_window_rect()
            if rect:
                self.origin_x, self.origin_y, self.bounds_w, self.bounds_h = rect
                self.screen_w, self.screen_h = self.bounds_w, self.bounds_h
                return
        self.origin_x, self.origin_y = ox, oy
        self.bounds_w, self.bounds_h = sw, sh
        self.screen_w, self.screen_h = sw, sh

    def _normalize_point(self, x: int, y: int) -> tuple[float, float]:
        # If tracking display (not a single window), adapt bounds cleanly when pointer moves onto a secondary monitor
        if not self.track_window:
            mon = detect_monitor_rect_for_point(x, y)
            if mon:
                ox, oy, w, h = mon
                self.origin_x, self.origin_y, self.bounds_w, self.bounds_h = ox, oy, w, h
        nx = max(0.0, min(1.0, (x - self.origin_x) / max(1, self.bounds_w)))
        ny = max(0.0, min(1.0, (y - self.origin_y) / max(1, self.bounds_h)))
        return nx, ny

    def elapsed_ms(self) -> int:
        return max(0, int(time.monotonic() * 1000 - self.start_wall_ms))

    def start(self) -> None:
        with self.lock:
            self._refresh_bounds()
            self.start_wall_ms = time.monotonic() * 1000
            self.last_move_ms = 0.0
            self.cursor_events.clear()
            self.key_events.clear()
            self.capturing = True

    def stop(self) -> Dict[str, Any]:
        with self.lock:
            self.capturing = False
            payload = {
                "type": "TELEMETRY",
                "cursorEvents": list(self.cursor_events),
                "keyEvents": list(self.key_events),
            }
            self.cursor_events.clear()
            self.key_events.clear()
            return payload

    def drain_batch(self) -> Dict[str, Any] | None:
        with self.lock:
            if not self.cursor_events and not self.key_events:
                return None
            payload = {
                "type": "TELEMETRY",
                "cursorEvents": list(self.cursor_events),
                "keyEvents": list(self.key_events),
            }
            self.cursor_events.clear()
            self.key_events.clear()
            return payload

    def on_move(self, x: int, y: int) -> None:
        if not self.capturing:
            return
        now_ms = time.monotonic() * 1000
        if now_ms - self.last_move_ms < 16.0:  # 60Hz throttle
            return
        self.last_move_ms = now_ms
        nx, ny = self._normalize_point(x, y)
        with self.lock:
            self.cursor_events.append({
                "t": self.elapsed_ms(),
                "x": round(nx, 4),
                "y": round(ny, 4),
                "type": "move",
                "cursorStyle": "default",
            })

    def on_click(self, x: int, y: int, _button: Any, pressed: bool) -> None:
        if not self.capturing or not pressed:
            return
        nx, ny = self._normalize_point(x, y)
        with self.lock:
            self.cursor_events.append({
                "t": self.elapsed_ms(),
                "x": round(nx, 4),
                "y": round(ny, 4),
                "type": "click",
                "cursorStyle": "pointer",
            })

    def on_key_press(self, key: Any) -> None:
        mod = MODIFIER_MAP.get(key)
        if mod:
            self.active_modifiers.add(mod)
            return
        # Privacy guard: strictly record modifier shortcut chords, NEVER raw typing!
        if not self.capturing or not self.active_modifiers:
            return
        label = getattr(key, "char", None) or str(key).replace("Key.", "")
        label = label.upper() if len(label) == 1 else label.capitalize()
        chord = sorted(self.active_modifiers) + [label]
        with self.lock:
            self.key_events.append({
                "t": self.elapsed_ms(),
                "keys": chord,
                "durationMs": 1300,
            })

    def on_key_release(self, key: Any) -> None:
        mod = MODIFIER_MAP.get(key)
        if mod:
            self.active_modifiers.discard(mod)


state = BridgeState()


async def handle_client(ws: Any) -> None:
    hello = {
        "type": "HELLO",
        "version": VERSION,
        "screenWidth": state.screen_w,
        "screenHeight": state.screen_h,
        "platform": platform.system(),
    }
    await ws.send(json.dumps(hello))

    async def pump_batches() -> None:
        while True:
            await asyncio.sleep(0.05)
            batch = state.drain_batch()
            if batch:
                await ws.send(json.dumps(batch))

    pump_task = asyncio.create_task(pump_batches())
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            mtype = msg.get("type")
            if mtype == "PING":
                await ws.send(json.dumps({
                    "type": "HELLO",
                    "version": VERSION,
                    "screenWidth": state.screen_w,
                    "screenHeight": state.screen_h,
                    "platform": platform.system(),
                }))
            elif mtype == "START_CAPTURE":
                state.start()
            elif mtype == "STOP_CAPTURE":
                final_batch = state.stop()
                await ws.send(json.dumps(final_batch))
    finally:
        pump_task.cancel()


async def main() -> None:
    m_listener = mouse.Listener(on_move=state.on_move, on_click=state.on_click)
    k_listener = keyboard.Listener(on_press=state.on_key_press, on_release=state.on_key_release)
    m_listener.start()
    k_listener.start()

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except (NotImplementedError, RuntimeError):
            pass

    print(f"Framely Desktop Cursor Bridge v{VERSION} listening strictly on ws://{HOST}:{PORT}")
    print(f"Detected virtual/primary display: {state.screen_w}x{state.screen_h} origin=({state.origin_x},{state.origin_y}) ({platform.system()})")
    try:
        async with websockets.serve(handle_client, HOST, PORT, process_request=_validate_ws_origin):
            await stop_event.wait()
    except OSError as exc:
        if exc.errno in (errno.EADDRINUSE, 10048, 98):
            print(f"\n[Error] Address already in use on ws://{HOST}:{PORT} — close any other running framely_bridge.py instance first.")
            sys.exit(1)
        raise
    finally:
        m_listener.stop()
        k_listener.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Framely Local Desktop Cursor Bridge")
    parser.add_argument(
        "--window",
        action="store_true",
        help="Track normalized coordinates inside the active foreground window instead of full screen.",
    )
    args = parser.parse_args()
    state.track_window = bool(args.window)
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nBridge stopped cleanly.")
