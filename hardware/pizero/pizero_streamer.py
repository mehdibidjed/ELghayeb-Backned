"""
Unified El Ghayeb Pi Zero Node:
1. High-Performance Live Stream Server (HTTP MJPEG on Port 8080 @ 720p/1080p 30 FPS)
2. Robust Camera Manager with Live Placeholder & Auto-Detection on CSI Reconnect
3. Asynchronous WebSocket Device Client connecting to PC Backend (Port 3000)
"""

import io
import time
import json
import logging
import threading
import asyncio
from urllib.parse import urlparse, parse_qs
from http import server
import socketserver
import websockets
from PIL import Image, ImageDraw, ImageFont
from servo_control import PanServo

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] (%(name)s) %(message)s"
)
logger = logging.getLogger("pizero_node")

BACKEND_HOST = "HOHO.local"
BACKEND_PORT = 3000
BACKEND_PATH = "/ws/device"
DEVICE_TOKEN = "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR"
STREAM_PORT = 8080
STREAM_WIDTH = 1280
STREAM_HEIGHT = 720
STREAM_FPS = 30

camera_active = False
camera_error_msg = "Checking camera hardware..."
servo = None

HTML_PAGE = """<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>El Ghayeb - البث المباشر Raspberry Pi Zero</title>
<style>
  body {
    margin: 0;
    padding: 24px;
    background: #0f172a;
    color: #f8fafc;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .card {
    background: #1e293b;
    border-radius: 14px;
    padding: 24px;
    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
    max-width: 960px;
    width: 100%;
    text-align: center;
    border: 1px solid #334155;
  }
  h1 { margin-top: 0; color: #38bdf8; font-size: 22px; }
  .badge {
    display: inline-block;
    padding: 6px 14px;
    border-radius: 9999px;
    font-size: 13px;
    font-weight: 600;
    background: #059669;
    color: #ffffff;
    margin-bottom: 16px;
  }
  .badge-warn {
    background: #d97706;
  }
  .video-box {
    border-radius: 10px;
    overflow: hidden;
    background: #000;
    box-shadow: 0 4px 6px -1px rgba(0,0,0,0.4);
    margin: 0 auto;
    max-width: 900px;
  }
  img {
    width: 100%;
    height: auto;
    display: block;
  }
  .info-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
    margin-top: 20px;
  }
  .info-item {
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 8px;
    padding: 12px;
  }
  .info-label { color: #94a3b8; font-size: 12px; margin-bottom: 4px; }
  .info-val { color: #38bdf8; font-weight: 700; font-size: 15px; }
  .servo-panel {
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 10px;
    padding: 16px;
    margin-top: 20px;
  }
  .servo-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
    flex-wrap: wrap;
    gap: 8px;
  }
  .angle-pill {
    background: #0284c7;
    color: #fff;
    padding: 4px 14px;
    border-radius: 9999px;
    font-weight: 700;
    font-size: 15px;
    direction: ltr;
  }
  .servo-btns {
    display: flex;
    justify-content: center;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .servo-btn {
    background: #1e293b;
    color: #f8fafc;
    border: 1px solid #475569;
    border-radius: 8px;
    padding: 8px 16px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }
  .servo-btn:hover { background: #334155; border-color: #38bdf8; }
  .servo-slider {
    width: 100%;
    max-width: 420px;
    accent-color: #38bdf8;
    cursor: pointer;
  }
</style>
</head>
<body>
  <div class="card">
    <span class="badge" id="camBadge">● LIVE HD FEED</span>
    <h1>El Ghayeb - البث المباشر الميداني (Raspberry Pi Zero W)</h1>
    <div class="video-box">
      <img src="/stream.mjpg" alt="Live Camera Feed">
    </div>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">الدقة الحالية</div>
        <div class="info-val">1280x720 HD</div>
      </div>
      <div class="info-item">
        <div class="info-label">معدل الإطارات</div>
        <div class="info-val">30 FPS (Hardware MJPEG)</div>
      </div>
      <div class="info-item">
        <div class="info-label">الربط مع السيرفر</div>
        <div class="info-val" id="backendStatus">متصل بالباك إند ✓</div>
      </div>
    </div>

    <div class="servo-panel">
      <div class="servo-header">
        <span style="font-weight: 700; color: #f8fafc;">🎛️ التحكم في زاوية السيرفو (SG90)</span>
        <span class="angle-pill">الزاوية: <span id="angleVal">0</span>°</span>
      </div>
      <div class="servo-btns">
        <button class="servo-btn" onclick="moveServo(-40)">⬅️ يسار (-40°)</button>
        <button class="servo-btn" onclick="moveServo(-20)">↖️ -20°</button>
        <button class="servo-btn" onclick="moveServo(0)">⬆️ وسط (0°)</button>
        <button class="servo-btn" onclick="moveServo(20)">↗️ +20°</button>
        <button class="servo-btn" onclick="moveServo(40)">➡️ يمين (+40°)</button>
        <button class="servo-btn" id="loopBtn" onclick="toggleLoop()" style="border-color:#10b981;color:#34d399;">🔄 حلقة مغلقة (-40° ↔ +40°)</button>
      </div>
      <input id="angleSlider" class="servo-slider" type="range" min="-60" max="60" value="0" onchange="moveServo(this.value)" oninput="document.getElementById('angleVal').textContent=this.value">
    </div>
  </div>
  <script>
    let loopActive = false;
    function updateAngleUI(a, loop) {
      document.getElementById('angleVal').textContent = a;
      document.getElementById('angleSlider').value = a;
      if (typeof loop === 'boolean') {
        loopActive = loop;
        const btn = document.getElementById('loopBtn');
        if (loopActive) {
          btn.textContent = '⏹️ إيقاف الحلقة';
          btn.style.background = '#7f1d1d';
          btn.style.borderColor = '#ef4444';
          btn.style.color = '#fca5a5';
        } else {
          btn.textContent = '🔄 حلقة مغلقة (-40° ↔ +40°)';
          btn.style.background = '#1e293b';
          btn.style.borderColor = '#10b981';
          btn.style.color = '#34d399';
        }
      }
    }
    async function moveServo(angle) {
      updateAngleUI(angle, false);
      try {
        await fetch('/servo/loop?active=0');
        const res = await fetch('/servo?angle=' + encodeURIComponent(angle));
        const data = await res.json();
        if (typeof data.angle === 'number') updateAngleUI(data.angle);
      } catch (e) {}
    }
    async function toggleLoop() {
      try {
        const res = await fetch('/servo/loop?active=' + (loopActive ? '0' : '1'));
        const data = await res.json();
        updateAngleUI(data.angle ?? 0, Boolean(data.loop));
      } catch (e) {}
    }
    setInterval(async () => {
      try {
        const res = await fetch('/servo/status');
        const data = await res.json();
        if (typeof data.angle === 'number') updateAngleUI(data.angle, data.loop);
      } catch (e) {}
    }, 800);
  </script>
</body>
</html>
"""

class StreamingOutput(io.BufferedIOBase):
    def __init__(self):
        self.frame = None
        self.condition = threading.Condition()

    def write(self, buf):
        with self.condition:
            self.frame = buf
            self.condition.notify_all()

stream_output = StreamingOutput()

def generate_placeholder_frame(text="Waiting for camera..."):
    img = Image.new("RGB", (STREAM_WIDTH, STREAM_HEIGHT), color=(15, 23, 42))
    draw = ImageDraw.Draw(img)
    
    # Draw border
    draw.rectangle([10, 10, STREAM_WIDTH - 10, STREAM_HEIGHT - 10], outline=(56, 189, 248), width=3)
    
    # Text
    title = "EL GHAYEB - RASPBERRY PI ZERO W"
    status_text = f"CAMERA STATUS: {text}"
    instr1 = "If camera does not show, verify the CSI Ribbon Cable is firmly inserted."
    instr2 = f"Pi Zero IP: 10.212.33.166:8080 | Time: {time.strftime('%H:%M:%S')}"
    
    draw.text((60, 100), title, fill=(56, 189, 248))
    draw.text((60, 180), status_text, fill=(239, 68, 68) if "error" in text.lower() or "not" in text.lower() or "detect" in text.lower() else (52, 211, 153))
    draw.text((60, 260), instr1, fill=(203, 213, 225))
    draw.text((60, 320), instr2, fill=(148, 163, 184))
    
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    return buf.getvalue()

# Pre-seed with initial frame
stream_output.write(generate_placeholder_frame("Starting system..."))

class StreamingHandler(server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass  # Suppress per-frame HTTP logs

    def do_GET(self):
        if self.path in ["/", "/index.html"]:
            content = HTML_PAGE.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        elif self.path.startswith("/servo"):
            parsed = urlparse(self.path)
            if parsed.path == "/servo/status":
                angle = servo.current_angle if servo else 0
                loop_on = servo.loop_active if servo else False
                body = json.dumps({"angle": angle, "loop": loop_on}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif parsed.path == "/servo/loop":
                qs = parse_qs(parsed.query)
                active = qs.get("active", ["1"])[0] in ("1", "true", "on")
                if servo:
                    if active:
                        servo.start_sweep_loop(-40, 40)
                    else:
                        servo.stop_sweep_loop()
                    angle = servo.current_angle
                    loop_on = servo.loop_active
                else:
                    angle = 0
                    loop_on = False
                body = json.dumps({"angle": angle, "loop": loop_on}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            elif parsed.path == "/servo":
                qs = parse_qs(parsed.query)
                try:
                    angle = int(qs.get("angle", ["0"])[0])
                except ValueError:
                    angle = 0
                if servo:
                    servo.stop_sweep_loop()
                    threading.Thread(target=servo.set_angle, args=(angle,), daemon=True).start()
                    shown_angle = max(-60, min(60, angle))
                else:
                    shown_angle = 0
                body = json.dumps({"angle": shown_angle, "loop": False}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_error(404)
                self.end_headers()

        elif self.path == "/stream.mjpg":
            self.send_response(200)
            self.send_header("Age", "0")
            self.send_header("Cache-Control", "no-cache, private")
            self.send_header("Pragma", "no-cache")
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=FRAME")
            self.end_headers()
            try:
                while True:
                    with stream_output.condition:
                        stream_output.condition.wait(timeout=1.0)
                        frame = stream_output.frame
                    if frame:
                        self.wfile.write(b"--FRAME\r\n")
                        self.send_header("Content-Type", "image/jpeg")
                        self.send_header("Content-Length", str(len(frame)))
                        self.end_headers()
                        self.wfile.write(frame)
                        self.wfile.write(b"\r\n")
            except Exception:
                pass
        else:
            self.send_error(404)
            self.end_headers()

class StreamingServer(socketserver.ThreadingMixIn, server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True

def start_http_server():
    try:
        httpd = StreamingServer(("0.0.0.0", STREAM_PORT), StreamingHandler)
        logger.info("Live HTTP MJPEG Stream Server running on http://0.0.0.0:%d", STREAM_PORT)
        httpd.serve_forever()
    except Exception as e:
        logger.error("HTTP server error: %s", e)

def camera_worker_loop():
    global camera_active, camera_error_msg
    from picamera2 import Picamera2
    from picamera2.encoders import MJPEGEncoder
    from picamera2.outputs import FileOutput

    while True:
        if not camera_active:
            try:
                logger.info("Probing for Raspberry Pi Camera...")
                picam2 = Picamera2()
                video_config = picam2.create_video_configuration(
                    main={"size": (STREAM_WIDTH, STREAM_HEIGHT), "format": "XRGB8888"},
                    controls={"FrameRate": STREAM_FPS}
                )
                picam2.configure(video_config)
                picam2.start_recording(MJPEGEncoder(), FileOutput(stream_output))
                camera_active = True
                camera_error_msg = "Camera Active (Hardware MJPEG 720p 30FPS)"
                logger.info("Picamera2 hardware MJPEG recording STARTED successfully!")
            except Exception as e:
                camera_active = False
                camera_error_msg = f"Camera not detected: {e}"
                # Generate updated placeholder frame
                stream_output.write(generate_placeholder_frame("Camera not detected on CSI port. Check ribbon cable!"))
                time.sleep(4)
        else:
            time.sleep(1)

async def run_device_client():
    url = f"ws://{BACKEND_HOST}:{BACKEND_PORT}{BACKEND_PATH}?token={DEVICE_TOKEN}"
    logger.info("Connecting to El Ghayeb Backend WebSocket at %s", url)

    backoff = 2
    while True:
        try:
            async with websockets.connect(url, max_size=None, ping_interval=20, ping_timeout=15) as ws:
                logger.info("CONNECTED to Backend WebSocket successfully!")
                backoff = 2

                # 1. Handshake
                hello = {
                    "type": "hello",
                    "firmware": "1.0.0-pizero",
                    "camera": "Pi Camera v1.3 (OV5647 5MP)",
                    "resolution": f"{STREAM_WIDTH}x{STREAM_HEIGHT}",
                    "fps": STREAM_FPS,
                    "streamUrl": f"http://10.212.33.166:{STREAM_PORT}/stream.mjpg"
                }
                await ws.send(json.dumps(hello))

                # 2. Main loop
                async for message in ws:
                    if isinstance(message, str):
                        try:
                            msg = json.loads(message)
                            await handle_server_command(ws, msg)
                        except Exception as e:
                            logger.error("Error processing command: %s", e)
        except Exception as e:
            logger.warning("Backend connection lost (%s). Retrying in %ds...", e, backoff)
            await asyncio.sleep(backoff)
            backoff = min(backoff * 1.5, 30)

async def handle_server_command(ws, msg):
    cmd = msg.get("cmd")
    req_id = msg.get("requestId")

    if cmd == "ping":
        await ws.send(json.dumps({"type": "pong", "time": time.time()}))

    elif cmd == "capture":
        shots = msg.get("shots", 1)
        pan = msg.get("pan") or [0] * shots
        logger.info("Received capture command: requestId=%s, shots=%d", req_id, shots)

        for seq in range(shots):
            pos = pan[seq] if seq < len(pan) else 0
            if servo and (shots > 1 or pos != 0):
                await asyncio.to_thread(servo.set_angle, pos)
            with stream_output.condition:
                frame = stream_output.frame

            if frame:
                await ws.send(json.dumps({
                    "type": "frame",
                    "requestId": req_id,
                    "seq": seq,
                    "position": pos
                }))
                await ws.send(frame)
                logger.info("Sent frame %d/%d (%d bytes)", seq + 1, shots, len(frame))
            await asyncio.sleep(0.15)

        if servo and shots > 1:
            await asyncio.to_thread(servo.center)

        await ws.send(json.dumps({
            "type": "capture_done",
            "requestId": req_id
        }))
        logger.info("Capture sequence finished for %s", req_id)

def main():
    global servo
    print("=" * 60)
    print("  EL GHAYEB - High Performance Pi Zero Node (Stream + Client)")
    print("=" * 60)

    # 0. Initialize SG90 Pan Servo
    servo = PanServo()

    # 1. Start HTTP Stream Server immediately in background thread
    http_thread = threading.Thread(target=start_http_server, daemon=True)
    http_thread.start()
    logger.info("Stream HTTP Server started on port %d", STREAM_PORT)

    # 2. Start Camera Worker Loop in background thread
    cam_thread = threading.Thread(target=camera_worker_loop, daemon=True)
    cam_thread.start()

    # 3. Run WebSocket Client on main asyncio loop
    try:
        asyncio.run(run_device_client())
    except KeyboardInterrupt:
        logger.info("Stopping node...")

if __name__ == "__main__":
    main()
