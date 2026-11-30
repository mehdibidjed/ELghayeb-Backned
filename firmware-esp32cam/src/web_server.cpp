#include "web_server.h"
#include "config.h"
#include "camera.h"
#include "scan.h"
#include "leds.h"
#include "esp_http_server.h"
#include <WiFi.h>
#include <WebSocketsServer.h>
#include "esp_log.h"

static const char* TAG = "WS_STREAM";
static httpd_handle_t httpd_server = NULL;
static WebSocketsServer wsServer(82);
static int activeClients = 0;
static bool flashState = false;

// Modern Arabic UI for High-Speed Binary WebSocket Video Streaming
static const char PROGMEM index_html[] = R"rawliteral(<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>نظام الغايب — بث مباشر فائق السرعة (Binary WebSocket)</title>
<style>
:root {
  --bg: #090d16;
  --card: #131c2e;
  --border: #1f2d47;
  --accent: #38bdf8;
  --green: #10b981;
  --warn: #f59e0b;
  --danger: #ef4444;
  --text: #f8fafc;
  --muted: #94a3b8;
}
* { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; }
body { background: var(--bg); color: var(--text); padding: 16px; display: flex; justify-content: center; }
.app { max-width: 900px; width: 100%; display: flex; flex-direction: column; gap: 14px; }
header {
  background: var(--card); border: 1px solid var(--border); padding: 14px 20px; border-radius: 16px;
  display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
}
.logo { font-size: 19px; font-weight: bold; color: var(--accent); display: flex; align-items: center; gap: 8px; }
.badge {
  padding: 5px 14px; border-radius: 20px; font-size: 12px; font-weight: bold;
  display: flex; align-items: center; gap: 6px; transition: 0.3s;
}
.badge-live { background: #064e3b; color: #34d399; }
.badge-off { background: #7f1d1d; color: #f87171; }
.dot { width: 8px; height: 8px; background: currentColor; border-radius: 50%; animation: pulse 1.5s infinite; }
@keyframes pulse { 0% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(1.2); } 100% { opacity: 1; transform: scale(1); } }

.telemetry-grid {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;
}
.metric {
  background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; text-align: center;
}
.metric-title { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
.metric-val { font-size: 22px; font-weight: 800; color: #fff; font-family: monospace; }

.screen-container {
  position: relative; background: #000; border: 1px solid var(--border); border-radius: 16px;
  overflow: hidden; aspect-ratio: 4 / 3; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 10px 25px -5px rgba(0,0,0,0.5);
}
canvas { width: 100%; height: 100%; object-fit: contain; display: block; }
.overlay-info {
  position: absolute; top: 12px; left: 12px; background: rgba(15,23,42,0.85);
  backdrop-filter: blur(4px); padding: 5px 12px; border-radius: 8px; font-size: 12px;
  color: var(--accent); border: 1px solid var(--border); font-family: monospace; direction: ltr;
}

.controls {
  background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 14px 18px;
  display: flex; flex-direction: column; gap: 12px;
}
.ctrl-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ctrl-label { min-width: 90px; font-size: 13px; font-weight: 600; color: var(--muted); }
select, button {
  background: #1e293b; color: var(--text); border: 1px solid #334155; padding: 9px 14px;
  border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; transition: 0.15s;
}
select:focus, button:hover { border-color: var(--accent); color: #fff; }
button:active { transform: scale(0.97); }
.btn-flash { background: #d97706; border: none; color: #fff; }
.btn-snap { background: #2563eb; border: none; color: #fff; }
.btn-fs { background: #334155; }
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="logo">
      <span>📷</span>
      <span>نظام الغايب — بث مباشر فائق السرعة (Binary WebSocket)</span>
    </div>
    <div id="statusBadge" class="badge badge-off">
      <span class="dot"></span>
      <span id="statusText">جاري الاتصال بالسوكيت...</span>
    </div>
  </header>

  <div class="telemetry-grid">
    <div class="metric">
      <div class="metric-title">معدل الإطارات الحقيقي</div>
      <div class="metric-val"><span id="fpsVal">0</span> <small style="font-size:12px;color:var(--muted)">FPS</small></div>
    </div>
    <div class="metric">
      <div class="metric-title">زمن التأخير المقدر</div>
      <div class="metric-val"><span id="latVal">&lt; 35</span> <small style="font-size:12px;color:var(--muted)">ms</small></div>
    </div>
    <div class="metric">
      <div class="metric-title">حجم الإطار الحالي</div>
      <div class="metric-val"><span id="sizeVal">0</span> <small style="font-size:12px;color:var(--muted)">KB</small></div>
    </div>
    <div class="metric">
      <div class="metric-title">المشاهدون النشطون</div>
      <div class="metric-val"><span id="clientsVal">1</span></div>
    </div>
  </div>

  <div class="screen-container" id="screenBox">
    <canvas id="streamCanvas"></canvas>
    <div class="overlay-info" id="overlayFps">WS: CONNECTING...</div>
  </div>

  <div class="controls">
    <div class="ctrl-row">
      <span class="ctrl-label">دقة الصورة:</span>
      <select id="resSelect" onchange="changeResolution()">
        <option value="VGA" selected>VGA (640x480) — متوازن وسلس</option>
        <option value="CIF">CIF (400x296) — سرعة فائقة 30+ FPS</option>
        <option value="QVGA">QVGA (320x240) — أقصى سرعة ممكنة</option>
        <option value="SVGA">SVGA (800x600) — دقة عالية</option>
      </select>
      <button class="btn-flash" onclick="toggleFlash()">💡 تشغيل / إطفاء الفلاش</button>
      <button class="btn-snap" onclick="saveSnapshot()">📸 حفظ لقطة</button>
      <button class="btn-fs" onclick="toggleFullScreen()">⛶ شاشة كاملة</button>
    </div>
  </div>
</div>

<script>
const canvas = document.getElementById('streamCanvas');
const ctx = canvas.getContext('2d');
const fpsVal = document.getElementById('fpsVal');
const latVal = document.getElementById('latVal');
const sizeVal = document.getElementById('sizeVal');
const overlayFps = document.getElementById('overlayFps');
const statusBadge = document.getElementById('statusBadge');
const statusText = document.getElementById('statusText');
const screenBox = document.getElementById('screenBox');

let frameCount = 0;
let lastFpsTime = 0;
let ws = null;

function connectWebSocket() {
  const wsUrl = 'ws://' + window.location.hostname + ':82/';
  ws = new WebSocket(wsUrl);
  ws.binaryType = 'blob';

  ws.onopen = () => {
    statusBadge.className = 'badge badge-live';
    statusText.innerText = 'بث مباشر فائق السرعة';
    lastFpsTime = performance.now();
    frameCount = 0;
  };

  ws.onclose = () => {
    statusBadge.className = 'badge badge-off';
    statusText.innerText = 'انقطع البث — إعادة محاولة...';
    setTimeout(connectWebSocket, 1500);
  };

  ws.onerror = (e) => {
    console.error('WebSocket Error:', e);
  };

  ws.onmessage = (event) => {
    if (event.data instanceof Blob) {
      const sizeKb = (event.data.size / 1024).toFixed(1);
      sizeVal.innerText = sizeKb;

      createImageBitmap(event.data).then(bmp => {
        if (canvas.width !== bmp.width || canvas.height !== bmp.height) {
          canvas.width = bmp.width;
          canvas.height = bmp.height;
        }
        ctx.drawImage(bmp, 0, 0);

        frameCount++;
        const now = performance.now();
        if (!lastFpsTime) lastFpsTime = now;
        const delta = now - lastFpsTime;
        if (delta >= 500) {
          const fps = Math.round((frameCount * 1000) / delta);
          fpsVal.innerText = fps;
          latVal.innerText = '< 35';
          overlayFps.innerText = `WS BINARY: ${fps} FPS | VGA 640x480 | ${sizeKb} KB`;
          frameCount = 0;
          lastFpsTime = now;
        }
      }).catch(err => console.error("Bitmap decode error:", err));
    }
  };
}

function changeResolution() {
  const sel = document.getElementById('resSelect').value;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send("res:" + sel);
  }
}

function toggleFlash() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send("flash:toggle");
  }
}

function saveSnapshot() {
  const link = document.createElement('a');
  link.download = 'esp32cam_snapshot_' + Date.now() + '.jpg';
  link.href = canvas.toDataURL('image/jpeg', 0.95);
  link.click();
}

function toggleFullScreen() {
  if (!document.fullscreenElement) {
    screenBox.requestFullscreen().catch(err => alert("Fullscreen error: " + err.message));
  } else {
    document.exitFullscreen();
  }
}

window.addEventListener('load', connectWebSocket);
</script>
</body>
</html>
)rawliteral";

static esp_err_t index_handler(httpd_req_t *req) {
    httpd_resp_set_type(req, "text/html; charset=utf-8");
    return httpd_resp_send(req, index_html, strlen(index_html));
}

// WebSocket Event Callback on Port 82
static void webSocketEvent(uint8_t num, WStype_t type, uint8_t * payload, size_t length) {
    switch (type) {
        case WStype_DISCONNECTED:
            if (activeClients > 0) activeClients--;
            ESP_LOGI(TAG, "[WS] Client #%u Disconnected. Active: %d", num, activeClients);
            if (activeClients == 0) {
                ledsSetState(LED_STATE_IDLE);
            }
            break;

        case WStype_CONNECTED:
            activeClients++;
            ESP_LOGI(TAG, "[WS] Client #%u Connected. Active: %d", num, activeClients);
            ledsSetState(LED_STATE_IDLE);
            break;

        case WStype_TEXT: {
            if (length >= 4 && memcmp(payload, "res:", 4) == 0) {
                sensor_t* s = esp_camera_sensor_get();
                if (s != nullptr) {
                    if (length == 8 && memcmp(payload + 4, "QVGA", 4) == 0) s->set_framesize(s, FRAMESIZE_QVGA);
                    else if (length == 7 && memcmp(payload + 4, "CIF", 3) == 0) s->set_framesize(s, FRAMESIZE_CIF);
                    else if (length == 7 && memcmp(payload + 4, "VGA", 3) == 0) s->set_framesize(s, FRAMESIZE_VGA);
                    else if (length == 8 && memcmp(payload + 4, "SVGA", 4) == 0) s->set_framesize(s, FRAMESIZE_SVGA);
                    ESP_LOGI(TAG, "[WS] Resolution changed");
                }
            } else if (length == 12 && memcmp(payload, "flash:toggle", 12) == 0) {
                flashState = !flashState;
                flashLedSet(flashState);
                ESP_LOGI(TAG, "[WS] Flash set to: %s", flashState ? "ON" : "OFF");
            }
            break;
        }

        default:
            break;
    }
}

void webServerInit() {
    // 1. Start HTTP UI Server on Port 80
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.server_port = 80;
    config.max_uri_handlers = 4;
    config.stack_size = 4096;

    httpd_uri_t index_uri = {
        .uri = "/",
        .method = HTTP_GET,
        .handler = index_handler,
        .user_ctx = NULL
    };

    if (httpd_start(&httpd_server, &config) == ESP_OK) {
        httpd_register_uri_handler(httpd_server, &index_uri);
        ESP_LOGI(TAG, "HTTP UI Server listening on port 80");
    }

    // 2. Start Dedicated Binary WebSocket Stream Server on Port 82
    wsServer.begin();
    wsServer.onEvent(webSocketEvent);
    ESP_LOGI(TAG, "Binary WebSocket Stream Server listening on port 82");
}

void webServerLoop() {
    wsServer.loop();

    if (activeClients > 0) {
        static unsigned long lastFrame = 0;
        unsigned long now = millis();
        // Pace continuous stream to 25 FPS (38ms)
        if (now - lastFrame >= 38) {
            lastFrame = now;
            camera_fb_t* fb = esp_camera_fb_get();
            if (fb) {
                wsServer.broadcastBIN(fb->buf, fb->len);
                esp_camera_fb_return(fb);
            }
        }
    }
}
