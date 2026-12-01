#!/usr/bin/env python3
"""
El Ghayeb — laptop webcam simulator for the Raspberry Pi Zero camera node.

Speaks the same WebSocket protocol as hardware/pizero (backend/docs/device-protocol.md),
but captures from the laptop webcam. The backend sees an ordinary camera node.

    python laptop_camera.py                        # defaults: ws://localhost:3000, seed token
    python laptop_camera.py --server ws://192.168.1.10:3000 --token dev_xxx --camera 1
    python laptop_camera.py --no-preview           # no window (headless)

The servo has no hardware equivalent here: each "pan" position is shown in the preview
and logged, and all shots come from the same webcam view (or use --simulate-pan).
"""

import argparse
import asyncio
import json
import logging
import os
import platform
import threading
import time

import cv2
import websockets

DEFAULT_TOKEN = "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR"  # printed by `npm run db:seed`
PING_INTERVAL_S = 30
SERVO_SETTLE_S = 0.4

log = logging.getLogger("laptop-cam")


# --------------------------------------------------------------------------- camera
class Webcam:
    """Reads frames continuously in a thread so a capture always gets a fresh image."""

    def __init__(self, index: int, width: int, height: int):
        self.cap = cv2.VideoCapture(index)
        if not self.cap.isOpened():
            raise SystemExit(f"Cannot open webcam #{index}. Try --camera 1.")
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
        self.width = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.height = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        self._frame = None
        self._lock = threading.Lock()
        self._running = True
        threading.Thread(target=self._loop, daemon=True).start()
        # Wait for the first frame.
        for _ in range(100):
            if self.latest() is not None:
                break
            time.sleep(0.05)
        else:
            raise SystemExit("Webcam opened but sends no frames.")

    def _loop(self):
        while self._running:
            ok, frame = self.cap.read()
            if ok:
                with self._lock:
                    self._frame = frame
            else:
                time.sleep(0.02)

    def latest(self):
        with self._lock:
            return None if self._frame is None else self._frame.copy()

    def jpeg(self, quality: int, crop: str | None = None) -> bytes:
        frame = self.latest()
        if crop:  # fake pan: left / centre / right two-thirds of the image
            w = frame.shape[1]
            span = (w * 2) // 3
            start = {"left": 0, "center": (w - span) // 2, "right": w - span}[crop]
            frame = frame[:, start : start + span]
        ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if not ok:
            raise RuntimeError("JPEG encoding failed")
        return buf.tobytes()

    def close(self):
        self._running = False
        self.cap.release()


# --------------------------------------------------------------------------- overlay
class Overlay:
    """What the preview window shows on top of the video (stands in for the LED ring)."""

    def __init__(self):
        self.status = "connecting..."
        self.big_text = ""
        self.flash_until = 0.0
        self.lock = threading.Lock()

    def set(self, status=None, big_text=None):
        with self.lock:
            if status is not None:
                self.status = status
            if big_text is not None:
                self.big_text = big_text

    def flash(self):
        with self.lock:
            self.flash_until = time.time() + 0.15

    def draw(self, frame):
        with self.lock:
            status, big, flash = self.status, self.big_text, time.time() < self.flash_until
        h, w = frame.shape[:2]
        if flash:
            frame[:] = 255
        cv2.rectangle(frame, (0, 0), (w, 36), (0, 0, 0), -1)
        cv2.putText(frame, f"El Ghayeb sim | {status}", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
        if big:
            scale = min(w, h) / 120
            (tw, th), _ = cv2.getTextSize(big, cv2.FONT_HERSHEY_SIMPLEX, scale, 8)
            cv2.putText(frame, big, ((w - tw) // 2, (h + th) // 2), cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 200, 255), 8)
        return frame


# --------------------------------------------------------------------------- device client
class SimDevice:
    def __init__(self, args, cam: Webcam, overlay: Overlay):
        self.args = args
        self.cam = cam
        self.overlay = overlay
        self.started = time.time()
        self.stop = asyncio.Event()

    @property
    def url(self) -> str:
        return f"{self.args.server.rstrip('/')}/ws/device?token={self.args.token}"

    async def run(self):
        retry = 1
        while not self.stop.is_set():
            try:
                async with websockets.connect(self.url, max_size=None) as ws:
                    retry = 1
                    log.info("connected to %s", self.args.server)
                    self.overlay.set(status="connected")
                    await self._session(ws)
            except (OSError, websockets.exceptions.WebSocketException) as e:
                msg = str(e)
                if "401" in msg:
                    msg += " (bad token: run `npm run db:seed` and use the token it prints)"
                log.warning("connection lost: %s — retrying in %ss", msg, retry)
                self.overlay.set(status=f"offline, retry in {retry}s")
            if self.stop.is_set():
                break
            try:
                await asyncio.wait_for(self.stop.wait(), timeout=retry)
            except asyncio.TimeoutError:
                pass
            retry = min(retry * 2, 30)

    async def _session(self, ws):
        await ws.send(json.dumps({
            "type": "hello",
            "firmware": "laptop-sim-1.0",
            "camera": "Laptop webcam (simulated Pi Camera)",
            "resolution": f"{self.cam.width}x{self.cam.height}",
            "hostname": platform.node() or "laptop",
            "servo": False,
        }))
        pinger = asyncio.create_task(self._pinger(ws))
        try:
            async for raw in ws:
                if isinstance(raw, bytes):
                    continue
                msg = json.loads(raw)
                if msg.get("type") == "welcome":
                    log.info("welcome: device #%s, room %s", msg.get("deviceId"), msg.get("roomId"))
                    self.overlay.set(status=f"online - device #{msg.get('deviceId')}")
                elif msg.get("cmd") == "capture":
                    await self._capture(ws, msg)
        finally:
            pinger.cancel()

    async def _pinger(self, ws):
        while True:
            await ws.send(json.dumps({
                "type": "ping",
                "rssi": -50,
                "cpuTemp": 45.0,
                "uptime": int(time.time() - self.started),
            }))
            await asyncio.sleep(PING_INTERVAL_S)

    async def _capture(self, ws, msg):
        rid = msg["requestId"]
        shots = int(msg.get("shots", 1))
        pan = msg.get("pan") or [None] * shots
        countdown = int(msg.get("countdown") or 0)
        log.info("capture %s x%d pan=%s countdown=%ss", msg.get("mode"), shots, msg.get("pan"), countdown)
        try:
            for s in range(countdown, 0, -1):  # LED ring 3·2·1
                self.overlay.set(big_text=str(s))
                await asyncio.sleep(1)
            self.overlay.set(big_text="")
            for seq in range(shots):
                pos = pan[seq] if seq < len(pan) else None
                crop = None
                if pos is not None:
                    self.overlay.set(status=f"servo -> {pos} deg")
                    await asyncio.sleep(SERVO_SETTLE_S)
                    if self.args.simulate_pan:
                        crop = "left" if pos < 0 else "right" if pos > 0 else "center"
                jpeg = await asyncio.to_thread(self.cam.jpeg, self.args.quality, crop)
                self.overlay.flash()
                await ws.send(json.dumps({"type": "frame", "requestId": rid, "seq": seq, "position": pos, "size": len(jpeg)}))
                await ws.send(jpeg)
                log.info("  frame %d/%d sent (%d KB, pos=%s)", seq + 1, shots, len(jpeg) // 1024, pos)
            await ws.send(json.dumps({"type": "capture_done", "requestId": rid}))
        except websockets.exceptions.ConnectionClosed:
            raise
        except Exception as e:  # tell the backend instead of letting it time out
            log.exception("capture failed")
            await ws.send(json.dumps({"type": "error", "requestId": rid, "message": str(e)}))
        finally:
            self.overlay.set(status="online - idle", big_text="")


# --------------------------------------------------------------------------- main
def parse_args():
    p = argparse.ArgumentParser(description="Simulate the El Ghayeb Pi Zero node with a laptop webcam.")
    p.add_argument("--server", default=os.getenv("SERVER_URL", "ws://localhost:3000"), help="backend WebSocket base URL")
    p.add_argument("--token", default=os.getenv("DEVICE_TOKEN", DEFAULT_TOKEN), help="device token from the seed")
    p.add_argument("--camera", type=int, default=int(os.getenv("CAMERA_INDEX", "0")), help="webcam index (0, 1, ...)")
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--quality", type=int, default=85, help="JPEG quality")
    p.add_argument("--simulate-pan", action="store_true", help="crop left/centre/right for pan -40/0/+40")
    p.add_argument("--no-preview", action="store_true", help="don't open a preview window")
    return p.parse_args()


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
    args = parse_args()
    cam = Webcam(args.camera, args.width, args.height)
    log.info("webcam #%d at %dx%d", args.camera, cam.width, cam.height)
    overlay = Overlay()

    # The network client runs in a background thread; the preview window stays in the
    # main thread (OpenCV GUI calls must run there on some platforms).
    loop = asyncio.new_event_loop()
    device = None

    def net_thread():
        nonlocal device
        asyncio.set_event_loop(loop)
        device = SimDevice(args, cam, overlay)
        loop.run_until_complete(device.run())

    t = threading.Thread(target=net_thread, daemon=True)
    t.start()

    try:
        if args.no_preview:
            while t.is_alive():
                t.join(0.5)
        else:
            log.info("preview open — press q in the window to quit")
            while True:
                frame = cam.latest()
                if frame is not None:
                    cv2.imshow("El Ghayeb - laptop camera node", overlay.draw(frame))
                if cv2.waitKey(30) & 0xFF == ord("q"):
                    break
    except KeyboardInterrupt:
        pass
    finally:
        if device is not None:
            loop.call_soon_threadsafe(device.stop.set)
        cam.close()
        cv2.destroyAllWindows()
        log.info("stopped")


if __name__ == "__main__":
    main()
