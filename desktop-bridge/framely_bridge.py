#!/usr/bin/env python3
"""
Framely Local Desktop Cursor Bridge (v2.1.1)
100% offline, loopback-only (ws://127.0.0.1:48123) companion capturing
OS-wide normalized cursor coordinates, clicks, and strictly opt-in allowlisted
shortcut chords for native desktop app recordings in Framely.
"""

import argparse
import asyncio
import errno
import hmac
import json
import platform
import secrets
import signal
import string
import sys
import threading
import time
from http import HTTPStatus
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple
from urllib.parse import urlparse

from pynput import keyboard, mouse
import websockets

HOST = "127.0.0.1"
PORT = 48123
VERSION = "2.1.1"

PAIRING_TTL_SEC = 300.0
CAPTURE_LEASE_TTL_SEC = 1800.0
MAX_FAILED_PAIR_ATTEMPTS = 5

PRODUCTION_ORIGINS = frozenset({"https://framely.works"})
DEV_LOOPBACK_ORIGINS = frozenset(
    {
        "http://localhost:4173",
        "http://localhost:4174",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://127.0.0.1:4174",
        "http://127.0.0.1:5173",
    }
)

ALLOW_DEV_ORIGINS = False

SAFE_PAIRING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
ALLOWED_SHORTCUT_CHARS = frozenset(
    string.ascii_uppercase + string.digits + "/.,-="
)
ALLOWED_SPECIAL_KEY_NAMES = {
    "enter": "Enter",
    "esc": "Escape",
    "escape": "Escape",
    "tab": "Tab",
    "backspace": "Backspace",
    "delete": "Delete",
    "space": "Space",
    "up": "ArrowUp",
    "down": "ArrowDown",
    "left": "ArrowLeft",
    "right": "ArrowRight",
    "home": "Home",
    "end": "End",
    "page_up": "PageUp",
    "page_down": "PageDown",
    **{f"f{i}": f"F{i}" for i in range(1, 13)},
}


def generate_pairing_code() -> str:
    """Generates a cryptographically random short-lived pairing code (XXXX-XXXX)."""
    part1 = "".join(secrets.choice(SAFE_PAIRING_ALPHABET) for _ in range(4))
    part2 = "".join(secrets.choice(SAFE_PAIRING_ALPHABET) for _ in range(4))
    return f"{part1}-{part2}"


def parse_exact_origin(origin: Optional[str]) -> Optional[str]:
    """Parses and normalizes an HTTP/HTTPS Origin header, returning None if malformed."""
    if not origin or not isinstance(origin, str):
        return None
    raw = origin.strip()
    if not raw or any(ch.isspace() or ord(ch) < 32 for ch in raw):
        return None
    if raw.lower() == "null":
        return None
    try:
        parsed = urlparse(raw)
    except Exception:
        return None
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    if parsed.path not in ("", "/") or parsed.params or parsed.query or parsed.fragment:
        return None
    host = (parsed.hostname or "").lower()
    if not host:
        return None
    try:
        port = parsed.port
    except ValueError:
        return None
    if (scheme == "https" and port == 443) or (scheme == "http" and port == 80):
        port = None
    return f"{scheme}://{host}" if port is None else f"{scheme}://{host}:{port}"


def is_allowed_origin(origin: Optional[str], allow_dev: Optional[bool] = None) -> bool:
    """Restricts WebSocket connections strictly to exact verified Framely origins."""
    normalized = parse_exact_origin(origin)
    if not normalized:
        return False
    if normalized in PRODUCTION_ORIGINS:
        return True
    dev_enabled = ALLOW_DEV_ORIGINS if allow_dev is None else bool(allow_dev)
    if dev_enabled and normalized in DEV_LOOPBACK_ORIGINS:
        return True
    return False


def _validate_ws_origin(connection: Any, request: Any) -> Any:
    """Rejects missing or untrusted cross-origin WebSocket upgrades (HTTP 403)."""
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


def _safe_key_attr(name: str) -> Any:
    return getattr(keyboard.Key, name, None)


def _build_modifier_map() -> Dict[Any, str]:
    raw = {
        "ctrl": "Ctrl",
        "ctrl_l": "Ctrl",
        "ctrl_r": "Ctrl",
        "shift": "Shift",
        "shift_l": "Shift",
        "shift_r": "Shift",
        "alt": "Alt",
        "alt_l": "Alt",
        "alt_r": "Alt",
        "alt_gr": "AltGr",
        "cmd": "Cmd",
        "cmd_l": "Cmd",
        "cmd_r": "Cmd",
    }
    return {
        obj: label
        for attr, label in raw.items()
        if (obj := _safe_key_attr(attr)) is not None
    }


MODIFIER_MAP = _build_modifier_map()
CTRL_L_KEY = _safe_key_attr("ctrl_l")
ALT_R_KEY = _safe_key_attr("alt_r")
ALT_GR_KEY = _safe_key_attr("alt_gr")


def is_altgr_synthesized_or_active(raw_modifiers: Iterable[Any]) -> bool:
    """
    Detects AltGr both directly (Key.alt_gr) and via Windows/international synthesis
    where pressing AltGr emits LCtrl + RAlt (ctrl_l + alt_r).
    """
    mods = set(raw_modifiers)
    if ALT_GR_KEY is not None and ALT_GR_KEY in mods:
        return True
    if CTRL_L_KEY is not None and ALT_R_KEY is not None and CTRL_L_KEY in mods and ALT_R_KEY in mods:
        return True
    return False


def classify_shortcut_chord(raw_modifiers: Iterable[Any], key: Any) -> Optional[List[str]]:
    """
    Returns an allowlisted shortcut chord (e.g. ['Ctrl', 'K']) or None if the input
    must be suppressed (unmodified typing, AltGr character composition, Ctrl+Alt
    printable ambiguity, or non-allowlisted printable symbols).
    """
    mods = set(raw_modifiers)
    if is_altgr_synthesized_or_active(mods):
        return None

    logical_mods: Set[str] = set()
    for m in mods:
        label = MODIFIER_MAP.get(m)
        if label and label != "AltGr":
            logical_mods.add(label)

    has_command_mod = any(m in logical_mods for m in ("Ctrl", "Cmd", "Alt"))
    if not has_command_mod:
        # Never capture unmodified or Shift-only keystrokes OS-wide (ordinary typing / passwords)
        return None

    char = getattr(key, "char", None)
    if isinstance(char, str) and len(char) > 0:
        # Suppress Ctrl+Alt printable characters globally as potential AltGr/international layout input
        if "Ctrl" in logical_mods and "Alt" in logical_mods:
            return None
        upper = char.upper()
        # Handle ASCII control characters produced when Ctrl is held (e.g. Ctrl+K -> \x0b)
        if len(upper) == 1 and 1 <= ord(upper) <= 26 and "Ctrl" in logical_mods:
            upper = chr(ord(upper) + 64)
        if upper in ALLOWED_SHORTCUT_CHARS:
            return sorted(logical_mods) + [upper]
        return None

    key_name = str(key).replace("Key.", "").lower()
    special = ALLOWED_SPECIAL_KEY_NAMES.get(key_name)
    if special:
        return sorted(logical_mods) + [special]

    return None


def detect_screen_bounds() -> tuple[int, int, int, int]:
    """Returns (origin_x, origin_y, width, height) covering primary or virtual desktop bounds."""
    try:
        if sys.platform.startswith("win"):
            import ctypes
            user32 = ctypes.windll.user32
            user32.SetProcessDPIAware()
            vx = int(user32.GetSystemMetrics(76))
            vy = int(user32.GetSystemMetrics(77))
            vw = int(user32.GetSystemMetrics(78))
            vh = int(user32.GetSystemMetrics(79))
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
            hmon = user32.MonitorFromPoint(pt, 2)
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
    def __init__(self, track_window: bool = False, allow_shortcuts_cli: bool = False) -> None:
        self.track_window = track_window
        self.allow_shortcuts_cli = allow_shortcuts_cli
        self.client_keyboard_opt_in = False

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
        self.active_raw_modifiers: Set[Any] = set()

        self.pairing_code: str = generate_pairing_code()
        self.pairing_expires_at: float = time.monotonic() + PAIRING_TTL_SEC
        self.failed_pair_attempts: int = 0
        self.authorized_client: Any = None
        self.capture_lease_expires_at: float = 0.0

    def effective_keyboard_enabled(self) -> bool:
        return bool(self.allow_shortcuts_cli and self.client_keyboard_opt_in)

    def _rotate_pairing_code_locked(self, announce: bool = True) -> str:
        self.pairing_code = generate_pairing_code()
        self.pairing_expires_at = time.monotonic() + PAIRING_TTL_SEC
        self.failed_pair_attempts = 0
        if announce:
            print(
                f"\n[Framely Bridge] New Pairing Code: {self.pairing_code} "
                f"(valid {int(PAIRING_TTL_SEC // 60)} min — paste in Framely -> Cursor Companions)"
            )
        return self.pairing_code

    def current_pairing_code_valid(self) -> bool:
        with self.lock:
            return time.monotonic() <= self.pairing_expires_at

    def refresh_expired_pairing_code(self) -> None:
        with self.lock:
            if time.monotonic() > self.pairing_expires_at and self.authorized_client is None:
                self._rotate_pairing_code_locked(announce=True)

    def authorize_client(self, ws: Any, token: str, keyboard_opt_in: bool = False, announce_rotate: bool = False) -> Tuple[bool, str]:
        with self.lock:
            now = time.monotonic()
            if now > self.pairing_expires_at:
                self._rotate_pairing_code_locked(announce=announce_rotate)
                return False, "Pairing code expired. Enter the new code printed in your bridge terminal."
            candidate = str(token or "").strip().upper()
            if not candidate or not hmac.compare_digest(candidate, self.pairing_code):
                self.failed_pair_attempts += 1
                if self.failed_pair_attempts >= MAX_FAILED_PAIR_ATTEMPTS:
                    self._rotate_pairing_code_locked(announce=announce_rotate)
                    return False, "Too many invalid attempts; pairing code rotated in terminal."
                return False, "Invalid pairing code."

            # One-time consumption of pairing code on successful pairing; grants single client lease
            self.authorized_client = ws
            self.capture_lease_expires_at = now + CAPTURE_LEASE_TTL_SEC
            self.client_keyboard_opt_in = bool(keyboard_opt_in)
            self.failed_pair_attempts = 0
            return True, ""

    def is_client_authorized(self, ws: Any) -> bool:
        with self.lock:
            if self.authorized_client is None or self.authorized_client != ws:
                return False
            if time.monotonic() > self.capture_lease_expires_at:
                self._stop_and_revoke_locked(rotate_code=False)
                return False
            return True

    def _stop_and_revoke_locked(self, rotate_code: bool = True, announce: bool = False) -> Dict[str, Any]:
        self.capturing = False
        payload = {
            "type": "TELEMETRY",
            "cursorEvents": list(self.cursor_events),
            "keyEvents": list(self.key_events),
        }
        self.cursor_events.clear()
        self.key_events.clear()
        self.authorized_client = None
        self.capture_lease_expires_at = 0.0
        self.client_keyboard_opt_in = False
        if rotate_code:
            self._rotate_pairing_code_locked(announce=announce)
        return payload

    def revoke_client(self, ws: Any, announce: bool = True) -> None:
        with self.lock:
            if self.authorized_client == ws:
                self._stop_and_revoke_locked(rotate_code=True, announce=announce)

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

    def start(self, ws: Any, keyboard_opt_in: Optional[bool] = None) -> bool:
        with self.lock:
            now = time.monotonic()
            if self.authorized_client is None or self.authorized_client != ws or now > self.capture_lease_expires_at:
                return False
            self._refresh_bounds()
            self.start_wall_ms = now * 1000
            self.last_move_ms = 0.0
            self.cursor_events.clear()
            self.key_events.clear()
            if keyboard_opt_in is not None:
                self.client_keyboard_opt_in = bool(keyboard_opt_in)
            self.capturing = True
            return True

    def stop(self, ws: Optional[Any] = None, announce_rotate: bool = True) -> Optional[Dict[str, Any]]:
        with self.lock:
            if ws is not None and self.authorized_client != ws:
                return None
            return self._stop_and_revoke_locked(rotate_code=True, announce=announce_rotate)

    def drain_batch_for(self, ws: Any) -> Dict[str, Any] | None:
        with self.lock:
            if self.authorized_client != ws:
                return None
            if time.monotonic() > self.capture_lease_expires_at:
                self._stop_and_revoke_locked(rotate_code=True, announce=False)
                return None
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
        if time.monotonic() > self.capture_lease_expires_at:
            self.capturing = False
            return
        now_ms = time.monotonic() * 1000
        if now_ms - self.last_move_ms < 16.0:
            return
        self.last_move_ms = now_ms
        nx, ny = self._normalize_point(x, y)
        with self.lock:
            if not self.capturing or self.authorized_client is None:
                return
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
        if time.monotonic() > self.capture_lease_expires_at:
            self.capturing = False
            return
        nx, ny = self._normalize_point(x, y)
        with self.lock:
            if not self.capturing or self.authorized_client is None:
                return
            self.cursor_events.append({
                "t": self.elapsed_ms(),
                "x": round(nx, 4),
                "y": round(ny, 4),
                "type": "click",
                "cursorStyle": "pointer",
            })

    def on_key_press(self, key: Any) -> None:
        if key in MODIFIER_MAP:
            self.active_raw_modifiers.add(key)
            return
        if not self.capturing or not self.effective_keyboard_enabled():
            return
        if time.monotonic() > self.capture_lease_expires_at:
            self.capturing = False
            return
        chord = classify_shortcut_chord(self.active_raw_modifiers, key)
        if not chord:
            return
        with self.lock:
            if not self.capturing or self.authorized_client is None or not self.effective_keyboard_enabled():
                return
            self.key_events.append({
                "t": self.elapsed_ms(),
                "keys": chord,
                "durationMs": 1300,
            })

    def on_key_release(self, key: Any) -> None:
        if key in MODIFIER_MAP:
            self.active_raw_modifiers.discard(key)


state = BridgeState()


async def handle_client(ws: Any) -> None:
    await ws.send(json.dumps({
        "type": "HELLO",
        "version": VERSION,
        "platform": platform.system(),
        "authRequired": True,
        "paired": False,
        "shortcutsCliEnabled": state.allow_shortcuts_cli,
    }))

    async def pump_batches() -> None:
        while True:
            await asyncio.sleep(0.05)
            batch = state.drain_batch_for(ws)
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
                    "platform": platform.system(),
                    "authRequired": True,
                    "paired": state.is_client_authorized(ws),
                    "shortcutsCliEnabled": state.allow_shortcuts_cli,
                }))
            elif mtype == "PAIR":
                ok, err_msg = state.authorize_client(
                    ws,
                    str(msg.get("token") or ""),
                    keyboard_opt_in=bool(msg.get("keyboardOptIn")),
                    announce_rotate=True,
                )
                if ok:
                    await ws.send(json.dumps({
                        "type": "PAIRED",
                        "version": VERSION,
                        "screenWidth": state.screen_w,
                        "screenHeight": state.screen_h,
                        "platform": platform.system(),
                        "cursorOnly": not state.effective_keyboard_enabled(),
                        "leaseExpiresInSec": int(CAPTURE_LEASE_TTL_SEC),
                    }))
                else:
                    await ws.send(json.dumps({
                        "type": "AUTH_ERROR",
                        "code": "INVALID_OR_EXPIRED_TOKEN",
                        "error": err_msg,
                    }))
            elif mtype == "START_CAPTURE":
                kbd = msg.get("keyboardOptIn") if "keyboardOptIn" in msg else None
                if not state.start(ws, keyboard_opt_in=kbd):
                    await ws.send(json.dumps({
                        "type": "AUTH_ERROR",
                        "code": "PAIRING_REQUIRED",
                        "error": "Session not paired or lease expired. Re-pair with terminal code.",
                    }))
            elif mtype == "STOP_CAPTURE":
                final_batch = state.stop(ws, announce_rotate=True)
                if final_batch is not None:
                    await ws.send(json.dumps(final_batch))
                    await ws.send(json.dumps({
                        "type": "AUTHORIZATION_REVOKED",
                        "reason": "Capture stopped; pairing rotated for next session.",
                    }))
                else:
                    await ws.send(json.dumps({
                        "type": "AUTH_ERROR",
                        "code": "PAIRING_REQUIRED",
                        "error": "Session not paired.",
                    }))
    finally:
        pump_task.cancel()
        state.revoke_client(ws, announce=True)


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
    print(f"Keyboard capture: {'OPT-IN SHORTCUT ALLOWLIST' if state.allow_shortcuts_cli else 'DISABLED (Cursor-only default)'}")
    print(f"Allowed origins: https://framely.works{' + verified local dev ports' if ALLOW_DEV_ORIGINS else ' (production only)'}")
    print(f"\n[Framely Bridge] Pairing Code: {state.pairing_code} (expires in {int(PAIRING_TTL_SEC // 60)} min)")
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
    parser.add_argument(
        "--dev",
        action="store_true",
        help="Also allow local Framely dev/preview loopback origins (localhost:4173/4174/5173).",
    )
    parser.add_argument(
        "--enable-shortcuts",
        action="store_true",
        help="Allow paired Studio sessions that opt in to record allowlisted shortcut keycaps (off by default).",
    )
    args = parser.parse_args()
    state.track_window = bool(args.window)
    state.allow_shortcuts_cli = bool(args.enable_shortcuts)
    ALLOW_DEV_ORIGINS = bool(args.dev)
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nBridge stopped cleanly.")
