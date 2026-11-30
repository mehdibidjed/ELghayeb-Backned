"""
Asynchronous WebSocket Client for Raspberry Pi Zero W v1.1.
Adheres to the El Ghayeb Backend Device Protocol (docs/device-protocol.md).
"""

import os
import json
import time
import asyncio
import logging
import websockets
import config
from camera_capture import CameraEngine
from servo_control import PanServo
from led_ring import LedController

logger = logging.getLogger("client")

def get_cpu_temp() -> float:
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r") as f:
            return round(int(f.read().strip()) / 1000.0, 1)
    except Exception:
        return 45.0

def get_uptime() -> int:
    try:
        with open("/proc/uptime", "r") as f:
            return int(float(f.readline().split()[0]))
    except Exception:
        return int(time.time())

def get_free_mem() -> int:
    try:
        with open("/proc/meminfo", "r") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) * 1024
    except Exception:
        return 256 * 1024 * 1024

def get_wifi_rssi() -> int:
    try:
        with open("/proc/net/wireless", "r") as f:
            lines = f.readlines()
            if len(lines) >= 3:
                # Format: wlan0: 0000   XX.  ...
                parts = lines[2].split()
                # Link quality / signal level in dBm
                level = float(parts[3].replace(".", ""))
                return int(level) if level < 0 else int(level) - 100
    except Exception:
        pass
    return -55

class ElGhayebDevice:
    def __init__(self):
        self.camera = CameraEngine()
        self.servo = PanServo()
        self.leds = LedController()
        self.running = True
        self.ws = None

    async def run(self):
        url = f"ws://{config.BACKEND_HOST}:{config.BACKEND_PORT}{config.BACKEND_PATH}?token={config.DEVICE_TOKEN}"
        logger.info("Connecting to backend at %s", url)

        backoff = 2
        while self.running:
            try:
                self.leds.set_state("connecting")
                # max_size=None permits receiving/sending frames of any size without truncation
                async with websockets.connect(url, max_size=None, ping_interval=20, ping_timeout=15) as ws:
                    self.ws = ws
                    logger.info("Successfully connected to backend WebSocket!")
                    self.leds.set_state("idle")
                    backoff = 2

                    # 1. Send Hello handshake
                    hello_msg = {
                        "type": "hello",
                        "firmware": config.FIRMWARE_VERSION,
                        "camera": config.CAMERA_NAME,
                        "resolution": f"{config.CAMERA_WIDTH}x{config.CAMERA_HEIGHT}",
                        "hostname": config.HOSTNAME,
                        "servo": True
                    }
                    await ws.send(json.dumps(hello_msg))
                    logger.info("Sent hello message: %s", hello_msg)

                    # 2. Run receiver and heartbeat pinger concurrently
                    pinger_task = asyncio.create_task(self._pinger_loop(ws))
                    try:
                        async for raw_message in ws:
                            await self._handle_message(ws, raw_message)
                    finally:
                        pinger_task.cancel()

            except (websockets.ConnectionClosed, OSError) as e:
                logger.warning("WebSocket disconnected: %s. Reconnecting in %ds...", e, backoff)
                self.leds.set_state("connecting")
                await asyncio.sleep(backoff)
                backoff = min(backoff * 1.5, 30)
            except Exception as e:
                logger.error("Unexpected error in main loop: %s", e, exc_info=True)
                self.leds.set_state("error")
                await asyncio.sleep(3)

    async def _pinger_loop(self, ws):
        """Send application heartbeat ping every 30 seconds as required."""
        while True:
            await asyncio.sleep(30)
            try:
                ping_msg = {
                    "type": "ping",
                    "rssi": get_wifi_rssi(),
                    "cpuTemp": get_cpu_temp(),
                    "uptime": get_uptime(),
                    "freeMem": get_free_mem()
                }
                await ws.send(json.dumps(ping_msg))
                logger.debug("Sent heartbeat ping: %s", ping_msg)
            except Exception as e:
                logger.debug("Heartbeat ping failed: %s", e)
                break

    async def _handle_message(self, ws, raw):
        try:
            msg = json.loads(raw)
        except Exception:
            logger.warning("Received non-JSON message: %r", raw[:100])
            return

        msg_type = msg.get("type")
        cmd = msg.get("cmd")

        if msg_type == "welcome":
            logger.info("Server Welcome acknowledged! Device ID: %s, Room: %s", msg.get("deviceId"), msg.get("roomId"))
            return

        if msg_type == "pong":
            logger.debug("Heartbeat pong received from backend")
            return

        if cmd == "capture":
            req_id = msg.get("requestId", "")
            mode = msg.get("mode", "attendance")
            shots = msg.get("shots", 1)
            pan_angles = msg.get("pan") or [0] * shots
            countdown = msg.get("countdown", 0)

            logger.info("Received capture command: requestId=%s, mode=%s, shots=%d, countdown=%ds, pan=%s",
                        req_id, mode, shots, countdown, pan_angles)

            await self._execute_capture(ws, req_id, mode, shots, pan_angles, countdown)

    async def _execute_capture(self, ws, req_id, mode, shots, pan_angles, countdown):
        # 1. Countdown on LEDs
        if countdown > 0:
            logger.info("Running %d second countdown...", countdown)
            # Run blocking animation in worker thread to not starve event loop
            await asyncio.to_thread(self.leds.countdown, countdown)

        self.leds.set_state("capturing")
        success = True

        try:
            for seq in range(shots):
                pos = pan_angles[seq] if seq < len(pan_angles) else 0
                logger.info("Capturing shot %d/%d at pan angle %d deg...", seq + 1, shots, pos)

                # Move servo to pan position
                await asyncio.to_thread(self.servo.set_angle, pos)

                # Capture JPEG directly in memory
                t0 = time.time()
                jpeg_bytes = await asyncio.to_thread(self.camera.capture_jpeg)
                capture_time = round((time.time() - t0) * 1000, 1)

                logger.info("Shot %d captured: %d bytes in %s ms", seq, len(jpeg_bytes), capture_time)

                # Send Frame header JSON
                frame_header = {
                    "type": "frame",
                    "requestId": req_id,
                    "seq": seq,
                    "position": pos
                }
                await ws.send(json.dumps(frame_header))

                # Send Binary JPEG
                await ws.send(jpeg_bytes)

                # Small delay between multi-shots
                await asyncio.sleep(0.15)

            # Send capture_done
            done_msg = {
                "type": "capture_done",
                "requestId": req_id
            }
            await ws.send(json.dumps(done_msg))
            logger.info("Capture sequence completed successfully for requestId %s", req_id)

        except Exception as e:
            logger.error("Error during capture sequence: %s", e, exc_info=True)
            success = False
            try:
                err_msg = {
                    "type": "error",
                    "requestId": req_id,
                    "message": str(e)
                }
                await ws.send(json.dumps(err_msg))
            except Exception:
                pass

        finally:
            # Re-center servo and restore idle state
            await asyncio.to_thread(self.servo.center)
            self.leds.set_state("idle" if success else "error")

    def close(self):
        self.running = False
        self.camera.close()
        self.servo.close()
        self.leds.close()
