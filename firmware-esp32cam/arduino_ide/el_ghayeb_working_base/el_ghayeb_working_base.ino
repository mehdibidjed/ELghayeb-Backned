/*
 * =================================================================================
 * PROJECT: EL GHAYEB (IoT & AI Classroom Attendance)
 * Firmware: Dual-server architecture (Port 80 control/telemetry, Port 81 MJPEG stream)
 * =================================================================================
 */

#include "esp_camera.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include "esp_http_server.h"
#include <Adafruit_NeoPixel.h>
#include <ESP32Servo.h>

// ==========================================
// 1. Wi-Fi Configuration
// ==========================================
const char* primary_ssid = "h";
const char* primary_pass = "Houssem@1mimi-didi";

const char* alt_ssid     = "Houssem@1mimi-didi";
const char* alt_pass     = "Houssem@1mimi-didi";

// ==========================================
// 2. AI-Thinker Camera Pinout
// ==========================================
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27

#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

// ==========================================
// 3. Servo & LED Pinout
// ==========================================
#define SERVO_PIN         14
#define WS2812_PIN        13
#define NUM_LEDS          12
#define FLASH_LED_PIN     4

#define SERVO_CENTER_DEG  90
#define SERVO_MIN_US      500
#define SERVO_MAX_US      2400

static Adafruit_NeoPixel ring(NUM_LEDS, WS2812_PIN, NEO_GRB + NEO_KHZ800);
static Servo panServo;

// Separate HTTP servers to decouple streaming from control
static httpd_handle_t camera_httpd = NULL; // Port 80: Dashboard, Telemetry & Controls
static httpd_handle_t stream_httpd = NULL; // Port 81: Dedicated High-Speed Stream

static int currentServoAngle = 0;
static bool flashState = false;
static int currentResolution = 9; // FRAMESIZE_SVGA
static unsigned long lastAnimUpdate = 0;
static uint8_t animStep = 0;
static const char* sensor_model = "OV2640 2MP";

// MJPEG streaming multipart protocol
#define PART_BOUNDARY "123456789000000000000987654321"
static const char* _STREAM_CONTENT_TYPE = "multipart/x-mixed-replace;boundary=" PART_BOUNDARY;
static const char* _STREAM_BOUNDARY = "\r\n--" PART_BOUNDARY "\r\n";
static const char* _STREAM_PART = "Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n";

// ==========================================
// 4. Internal CPU temperature readout
// ==========================================
#ifdef __cplusplus
extern "C" {
#endif
uint8_t temprature_sens_read();
#ifdef __cplusplus
}
#endif

float getCpuTemp() {
    float t = temperatureRead();
    if (isnan(t) || t <= 0.0 || t > 120.0) {
        uint8_t raw = temprature_sens_read();
        t = (raw - 32.0) / 1.8;
    }
    return t;
}

// ==========================================
// 5. Servo and LED control functions
// ==========================================
void setServoAngle(int logicalAngle) {
    currentServoAngle = logicalAngle;
    int targetDeg = SERVO_CENTER_DEG + logicalAngle;
    if (targetDeg < 15) targetDeg = 15;
    if (targetDeg > 165) targetDeg = 165;
    panServo.write(targetDeg);
}

void centerServo() {
    setServoAngle(0);
}

void updateIdleLeds() {
    unsigned long now = millis();
    if (now - lastAnimUpdate < 50) return;
    lastAnimUpdate = now;

    uint8_t g = (sin(animStep * 0.05) + 1.0) * 15 + 10;
    for (int i = 0; i < NUM_LEDS; i++) {
        ring.setPixelColor(i, ring.Color(0, g, g / 3));
    }
    ring.show();
    animStep++;
}

void countdownLeds(int seconds) {
    if (seconds <= 0) return;
    for (int s = seconds; s > 0; s--) {
        for (int i = 0; i < NUM_LEDS; i++) {
            ring.setPixelColor(i, ring.Color(255, 140, 0));
        }
        ring.show();
        delay(700);
        for (int i = 0; i < NUM_LEDS; i++) {
            ring.setPixelColor(i, ring.Color(0, 0, 0));
        }
        ring.show();
        delay(300);
    }
}

// ==========================================
// 6. URL query parser helper
// ==========================================
static int get_query_param_int(httpd_req_t *req, const char* key, int default_val) {
    size_t buf_len = httpd_req_get_url_query_len(req) + 1;
    if (buf_len > 1) {
        char* buf = (char*)malloc(buf_len);
        if (buf) {
            if (httpd_req_get_url_query_str(req, buf, buf_len) == ESP_OK) {
                char param[32];
                if (httpd_query_key_value(buf, key, param, sizeof(param)) == ESP_OK) {
                    int val = atoi(param);
                    free(buf);
                    return val;
                }
            }
            free(buf);
        }
    }
    return default_val;
}

// ==========================================
// 7. MJPEG Video Stream Handler (Port 81)
// ==========================================
static esp_err_t stream_handler(httpd_req_t *req) {
    camera_fb_t * fb = NULL;
    esp_err_t res = ESP_OK;
    size_t _jpg_buf_len = 0;
    uint8_t * _jpg_buf = NULL;
    char * part_buf[64];

    res = httpd_resp_set_type(req, _STREAM_CONTENT_TYPE);
    if (res != ESP_OK) return res;

    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

    while (true) {
        fb = esp_camera_fb_get();
        if (!fb) {
            res = ESP_FAIL;
        } else {
            _jpg_buf_len = fb->len;
            _jpg_buf = fb->buf;
        }

        if (res == ESP_OK) {
            size_t hlen = snprintf((char *)part_buf, 64, _STREAM_PART, _jpg_buf_len);
            res = httpd_resp_send_chunk(req, (const char *)part_buf, hlen);
        }
        if (res == ESP_OK) {
            res = httpd_resp_send_chunk(req, (const char *)_jpg_buf, _jpg_buf_len);
        }
        if (res == ESP_OK) {
            res = httpd_resp_send_chunk(req, _STREAM_BOUNDARY, strlen(_STREAM_BOUNDARY));
        }

        if (fb) {
            esp_camera_fb_return(fb);
            fb = NULL;
            _jpg_buf = NULL;
        } else if (res != ESP_OK) {
            break;
        }

        if (res != ESP_OK) break;

        // Yield to RTOS task scheduler
        vTaskDelay(pdMS_TO_TICKS(15));
    }
    return res;
}

// ==========================================
// 8. Control & Telemetry API Handlers (Port 80)
// ==========================================

// Endpoint: GET /telemetry
static esp_err_t telemetry_handler(httpd_req_t *req) {
    uint32_t heapTotal = ESP.getHeapSize();
    uint32_t heapFree = ESP.getFreeHeap();
    uint32_t heapUsed = heapTotal - heapFree;
    float heapPct = heapTotal > 0 ? ((float)heapUsed / (float)heapTotal) * 100.0 : 0.0;

    uint32_t psramTotal = psramFound() ? ESP.getPsramSize() : 0;
    uint32_t psramFree = psramFound() ? ESP.getFreePsram() : 0;
    uint32_t psramUsed = psramTotal - psramFree;
    float psramPct = psramTotal > 0 ? ((float)psramUsed / (float)psramTotal) * 100.0 : 0.0;

    uint32_t flashTotal = ESP.getFlashChipSize();
    uint32_t sketchUsed = ESP.getSketchSize();
    float flashPct = flashTotal > 0 ? ((float)sketchUsed / (float)flashTotal) * 100.0 : 0.0;

    float cpuTemp = getCpuTemp();
    int rssi = WiFi.RSSI();
    uint32_t uptimeSec = millis() / 1000;
    uint32_t cpuFreq = ESP.getCpuFreqMHz();

    char json[512];
    snprintf(json, sizeof(json),
        "{"
        "\"temp\":%.1f,"
        "\"heap_total\":%u,\"heap_free\":%u,\"heap_pct\":%.1f,"
        "\"psram_total\":%u,\"psram_free\":%u,\"psram_pct\":%.1f,"
        "\"flash_total\":%u,\"sketch_used\":%u,\"flash_pct\":%.1f,"
        "\"rssi\":%d,\"cpu_mhz\":%u,\"uptime\":%u,"
        "\"framesize\":%d,\"angle\":%d,\"flash\":%s,\"sensor\":\"%s\""
        "}",
        cpuTemp,
        heapTotal, heapFree, heapPct,
        psramTotal, psramFree, psramPct,
        flashTotal, sketchUsed, flashPct,
        rssi, cpuFreq, uptimeSec,
        currentResolution, currentServoAngle, flashState ? "true" : "false", sensor_model
    );

    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, json, strlen(json));
}

// Endpoint: GET /capture?pos=0
static esp_err_t capture_handler(httpd_req_t *req) {
    int pos = get_query_param_int(req, "pos", currentServoAngle);
    setServoAngle(pos);
    delay(200);

    camera_fb_t * fb = esp_camera_fb_get();
    if (!fb) {
        httpd_resp_send_500(req);
        return ESP_FAIL;
    }

    httpd_resp_set_type(req, "image/jpeg");
    httpd_resp_set_hdr(req, "Content-Disposition", "inline; filename=capture.jpg");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");

    esp_err_t res = httpd_resp_send(req, (const char *)fb->buf, fb->len);
    esp_camera_fb_return(fb);
    return res;
}

// Endpoint: GET /servo?pos=40
static esp_err_t servo_handler(httpd_req_t *req) {
    int pos = get_query_param_int(req, "pos", 0);
    setServoAngle(pos);

    char resp[64];
    snprintf(resp, sizeof(resp), "{\"status\":\"ok\",\"angle\":%d}", pos);
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, resp, strlen(resp));
}

// Endpoint: GET /flash?state=1
static esp_err_t flash_handler(httpd_req_t *req) {
    int state = get_query_param_int(req, "state", -1);
    if (state == -1) flashState = !flashState;
    else flashState = (state == 1);

    digitalWrite(FLASH_LED_PIN, flashState ? HIGH : LOW);

    char resp[64];
    snprintf(resp, sizeof(resp), "{\"status\":\"ok\",\"flash\":%s}", flashState ? "true" : "false");
    httpd_resp_set_type(req, "application/json");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, resp, strlen(resp));
}

// Endpoint: GET /resolution?val=8
static esp_err_t resolution_handler(httpd_req_t *req) {
    int val = get_query_param_int(req, "val", -1);
    sensor_t * s = esp_camera_sensor_get();
    if (s != NULL && val >= 0 && val <= 13) {
        s->set_framesize(s, (framesize_t)val);
        currentResolution = val;

        char resp[64];
        snprintf(resp, sizeof(resp), "{\"status\":\"ok\",\"framesize\":%d}", val);
        httpd_resp_set_type(req, "application/json");
        httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
        return httpd_resp_send(req, resp, strlen(resp));
    }
    httpd_resp_send_404(req);
    return ESP_FAIL;
}

// Endpoint: GET /scan
static esp_err_t scan_handler(httpd_req_t *req) {
    countdownLeds(3);

    int angles[] = {-40, 0, 40};
    for (int i = 0; i < 3; i++) {
        setServoAngle(angles[i]);
        delay(400);
    }
    centerServo();

    const char* resp = "OK: Multi-angle scan completed";
    httpd_resp_set_type(req, "text/plain; charset=utf-8");
    httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
    return httpd_resp_send(req, resp, strlen(resp));
}

// ==========================================
// 9. Web UI Dashboard
// ==========================================
static const char PROGMEM index_html[] = 
"<!DOCTYPE html><html lang='ar' dir='rtl'><head><meta charset='UTF-8'>"
"<meta name='viewport' content='width=device-width, initial-scale=1.0'>"
"<title>El Ghayeb — وحدة المراقبة والتحكم</title>"
"<style>"
":root{--bg:#090d16;--card:#131c2e;--card-border:#1f2d47;--accent:#38bdf8;--green:#10b981;--warn:#f59e0b;--danger:#ef4444;--text:#f8fafc;--muted:#94a3b8;}"
"*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif;}"
"body{background:var(--bg);color:var(--text);padding:15px;display:flex;justify-content:center;}"
".app{max-width:850px;width:100%;display:flex;flex-direction:column;gap:14px;}"
"header{background:var(--card);border:1px solid var(--card-border);padding:16px 20px;border-radius:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;}"
".logo{font-size:20px;font-weight:bold;color:var(--accent);display:flex;align-items:center;gap:8px;}"
".live-badge{background:#064e3b;color:#34d399;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:bold;display:flex;align-items:center;gap:6px;}"
".dot{width:8px;height:8px;background:#10b981;border-radius:50%;animation:pulse 1.5s infinite;}"
"@keyframes pulse{0%,100%{opacity:1;}50%{opacity:0.3;}}"
".grid-telemetry{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;}"
".metric-card{background:var(--card);border:1px solid var(--card-border);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:6px;position:relative;overflow:hidden;}"
".metric-card .title{font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:600;}"
".metric-card .val{font-size:18px;font-weight:bold;color:var(--text);}"
".bar-bg{width:100%;height:6px;background:#1e293b;border-radius:3px;overflow:hidden;margin-top:2px;}"
".bar-fill{height:100%;border-radius:3px;transition:width 0.4s ease;}"
".stream-container{background:#000;border:2px solid var(--card-border);border-radius:16px;overflow:hidden;position:relative;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 30px rgba(0,0,0,0.6);}"
".stream-container img{width:100%;height:100%;object-fit:cover;display:block;}"
".stream-overlay{position:absolute;top:10px;left:10px;background:rgba(15,23,42,0.85);backdrop-filter:blur(4px);padding:4px 10px;border-radius:8px;font-size:12px;color:var(--accent);border:1px solid var(--card-border);}"
".controls-card{background:var(--card);border:1px solid var(--card-border);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:14px;}"
".ctrl-row{display:flex;align-items:center;gap:12px;flex-wrap:wrap;}"
".ctrl-label{min-width:110px;font-size:13px;font-weight:600;color:var(--muted);}"
"select{background:#1e293b;color:var(--text);border:1px solid #334155;padding:8px 14px;border-radius:8px;font-size:14px;flex:1;cursor:pointer;outline:none;}"
"select:focus{border-color:var(--accent);}"
".btn-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;flex:1;}"
"button{background:#1e293b;color:var(--text);border:1px solid #334155;padding:10px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;transition:0.15s;}"
"button:hover{background:#334155;color:#fff;}"
"button:active{transform:scale(0.97);}"
".btn-scan{background:var(--green);border:none;color:#fff;font-weight:bold;padding:12px;}"
".btn-scan:hover{background:#059669;}"
".btn-flash{background:#d97706;border:none;color:#fff;}"
".btn-flash:hover{background:#b45309;}"
".slider-box{display:flex;align-items:center;gap:10px;flex:1;background:#0f172a;padding:8px 12px;border-radius:8px;border:1px solid #334155;}"
"input[type=range]{flex:1;accent-color:var(--accent);cursor:pointer;}"
"#angle-disp{color:var(--accent);font-weight:bold;min-width:40px;text-align:left;direction:ltr;}"
"</style></head><body>"
"<div class='app'>"
"  <header>"
"    <div class='logo'>🎓 نظام الغايب — وحدة المراقبة والتحكم</div>"
"    <div class='live-badge'><span class='dot'></span> بث مباشر نشط</div>"
"  </header>"

"  <div class='grid-telemetry'>"
"    <div class='metric-card'>"
"      <span class='title'>🌡️ حرارة المعالج</span>"
"      <span class='val' id='temp-val'>-- °C</span>"
"      <div class='bar-bg'><div id='temp-bar' class='bar-fill' style='width:0%;background:var(--green);'></div></div>"
"    </div>"
"    <div class='metric-card'>"
"      <span class='title'>🧠 استخدام الـ RAM</span>"
"      <span class='val' id='ram-val'>-- %</span>"
"      <div class='bar-bg'><div id='ram-bar' class='bar-fill' style='width:0%;background:var(--accent);'></div></div>"
"    </div>"
"    <div class='metric-card'>"
"      <span class='title'>💾 مساحة الفلاش ROM</span>"
"      <span class='val' id='rom-val'>-- MB</span>"
"      <div class='bar-bg'><div id='rom-bar' class='bar-fill' style='width:0%;background:#818cf8;'></div></div>"
"    </div>"
"    <div class='metric-card'>"
"      <span class='title'>📶 إشارة الواي فاي</span>"
"      <span class='val' id='wifi-val'>-- dBm</span>"
"      <div class='bar-bg'><div id='wifi-bar' class='bar-fill' style='width:0%;background:var(--green);'></div></div>"
"    </div>"
"    <div class='metric-card'>"
"      <span class='title'>⏱️ مدة التشغيل</span>"
"      <span class='val' id='uptime-val'>00:00:00</span>"
"      <span style='font-size:10px;color:var(--muted);' id='cpu-val'>240 MHz Dual-Core</span>"
"    </div>"
"  </div>"

"  <div class='stream-container'>"
"    <img id='video-stream' src='' alt='جاري تشغيل البث المباشر...'>"
"    <div class='stream-overlay' id='stream-info'>الحساس: OV2640 | دقة: SVGA</div>"
"  </div>"

"  <div class='controls-card'>"
"    <div class='ctrl-row'>"
"      <span class='ctrl-label'>📐 دقة الكاميرا:</span>"
"      <select id='resSelect' onchange='changeResolution(this.value)'>"
"        <option value='13'>UXGA (1600x1200) - فائق الدقة</option>"
"        <option value='12'>SXGA (1280x1024) - HD عالي الدقة</option>"
"        <option value='10'>XGA (1024x768) - متوازن عالي</option>"
"        <option value='9' selected>SVGA (800x600) - ممتاز للبث المباشر</option>"
"        <option value='8'>VGA (640x480) - سريع وعملي</option>"
"        <option value='6'>CIF (400x296) - فائق السرعة</option>"
"        <option value='5'>QVGA (320x240) - خفيف جداً</option>"
"      </select>"
"    </div>"

"    <div class='ctrl-row'>"
"      <span class='ctrl-label'>🔄 زاوية السيرفو:</span>"
"      <div class='slider-box'>"
"        <input type='range' id='servoSlider' min='-40' max='40' value='0' step='5' oninput='moveServo(this.value)'>"
"        <span id='angle-disp'>0°</span>"
"      </div>"
"      <div class='btn-row'>"
"        <button onclick='moveServo(-40)'>⬅️ يسار (-40°)</button>"
"        <button onclick='moveServo(0)'>⏺️ وسط (0°)</button>"
"        <button onclick='moveServo(40)'>➡️ يمين (+40°)</button>"
"      </div>"
"    </div>"

"    <div class='ctrl-row' style='margin-top:4px;'>"
"      <button class='btn-flash' style='flex:1;' onclick='toggleFlash()'>💡 كشاف الفلاش</button>"
"      <button style='flex:1;' onclick='captureSnap()'>📸 التقاط لقطة</button>"
"      <button class='btn-scan' style='flex:1.5;' onclick='triggerScan()'>▶ تجربة أخذ الغياب (3 زوايا)</button>"
"    </div>"
"  </div>"
"</div>"

"<script>"
"const streamImg = document.getElementById('video-stream');"
"const streamUrl = 'http://' + window.location.hostname + ':81/stream';"
"streamImg.src = streamUrl;"

"function moveServo(pos){"
"  document.getElementById('servoSlider').value = pos;"
"  document.getElementById('angle-disp').innerText = pos + '°';"
"  fetch('/servo?pos=' + pos);"
"}"
"function toggleFlash(){ fetch('/flash'); }"
"function changeResolution(val){"
"  fetch('/resolution?val=' + val).then(r=>r.json()).then(d=>{"
"    const sel = document.getElementById('resSelect');"
"    document.getElementById('stream-info').innerText = 'الحساس: OV2640 | دقة: ' + sel.options[sel.selectedIndex].text.split(' ')[0];"
"  });"
"}"
"function captureSnap(){ window.open('/capture?pos=' + document.getElementById('servoSlider').value, '_blank'); }"
"function triggerScan(){"
"  alert('انطلق أخذ الغياب: عداد تنازلي 3..2..1 مع دوران الكاميرا ومسح الزوايا الثلاث!');"
"  fetch('/scan').then(r=>r.text()).then(t=>alert(t));"
"}"

"function formatUptime(sec){"
"  const h = Math.floor(sec / 3600).toString().padStart(2, '0');"
"  const m = Math.floor((sec % 3600) / 60).toString().padStart(2, '0');"
"  const s = (sec % 60).toString().padStart(2, '0');"
"  return `${h}:${m}:${s}`;"
"}"

"function updateTelemetry(){"
"  fetch('/telemetry').then(r=>r.json()).then(d=>{"
"    document.getElementById('temp-val').innerText = d.temp.toFixed(1) + ' °C';"
"    const tBar = document.getElementById('temp-bar');"
"    const tPct = Math.min(Math.max((d.temp - 20) / 60 * 100, 5), 100);"
"    tBar.style.width = tPct + '%';"
"    tBar.style.background = d.temp > 75 ? 'var(--danger)' : (d.temp > 60 ? 'var(--warn)' : 'var(--green)');"

"    document.getElementById('ram-val').innerText = d.heap_pct.toFixed(0) + '% (' + Math.round(d.heap_free / 1024) + 'KB حرة)';"
"    document.getElementById('ram-bar').style.width = d.heap_pct + '%';"

"    const romMb = (d.sketch_used / 1048576).toFixed(2);"
"    const totMb = (d.flash_total / 1048576).toFixed(0);"
"    document.getElementById('rom-val').innerText = romMb + ' / ' + totMb + ' MB';"
"    document.getElementById('rom-bar').style.width = d.flash_pct + '%';"

"    document.getElementById('wifi-val').innerText = d.rssi + ' dBm';"
"    const wPct = Math.min(Math.max((d.rssi + 95) * 2, 5), 100);"
"    document.getElementById('wifi-bar').style.width = wPct + '%';"

"    document.getElementById('uptime-val').innerText = formatUptime(d.uptime);"
"    document.getElementById('cpu-val').innerText = d.cpu_mhz + ' MHz | ' + d.sensor;"
"  }).catch(e=>{});"
"}"
"setInterval(updateTelemetry, 1500);"
"updateTelemetry();"
"</script></body></html>";

static esp_err_t index_handler(httpd_req_t *req) {
    httpd_resp_set_type(req, "text/html; charset=utf-8");
    return httpd_resp_send(req, index_html, HTTPD_RESP_USE_STRLEN);
}

// ==========================================
// 10. Server Initialization
// ==========================================
void startCameraServers() {
    // Port 80: Control & Telemetry Server
    httpd_config_t config80 = HTTPD_DEFAULT_CONFIG();
    config80.server_port = 80;
    config80.ctrl_port = 32768;
    config80.stack_size = 8192;
    config80.max_uri_handlers = 12;

    httpd_uri_t index_uri = { .uri = "/", .method = HTTP_GET, .handler = index_handler, .user_ctx = NULL };
    httpd_uri_t capture_uri = { .uri = "/capture", .method = HTTP_GET, .handler = capture_handler, .user_ctx = NULL };
    httpd_uri_t servo_uri = { .uri = "/servo", .method = HTTP_GET, .handler = servo_handler, .user_ctx = NULL };
    httpd_uri_t flash_uri = { .uri = "/flash", .method = HTTP_GET, .handler = flash_handler, .user_ctx = NULL };
    httpd_uri_t res_uri = { .uri = "/resolution", .method = HTTP_GET, .handler = resolution_handler, .user_ctx = NULL };
    httpd_uri_t telem_uri = { .uri = "/telemetry", .method = HTTP_GET, .handler = telemetry_handler, .user_ctx = NULL };
    httpd_uri_t scan_uri = { .uri = "/scan", .method = HTTP_GET, .handler = scan_handler, .user_ctx = NULL };

    if (httpd_start(&camera_httpd, &config80) == ESP_OK) {
        httpd_register_uri_handler(camera_httpd, &index_uri);
        httpd_register_uri_handler(camera_httpd, &capture_uri);
        httpd_register_uri_handler(camera_httpd, &servo_uri);
        httpd_register_uri_handler(camera_httpd, &flash_uri);
        httpd_register_uri_handler(camera_httpd, &res_uri);
        httpd_register_uri_handler(camera_httpd, &telem_uri);
        httpd_register_uri_handler(camera_httpd, &scan_uri);
        Serial.println("[HTTP] Control server running on port 80");
    }

    // Port 81: High-Speed MJPEG Stream Server
    httpd_config_t config81 = HTTPD_DEFAULT_CONFIG();
    config81.server_port = 81;
    config81.ctrl_port = 32769;
    config81.stack_size = 8192;

    httpd_uri_t stream_uri = { .uri = "/stream", .method = HTTP_GET, .handler = stream_handler, .user_ctx = NULL };

    if (httpd_start(&stream_httpd, &config81) == ESP_OK) {
        httpd_register_uri_handler(stream_httpd, &stream_uri);
        Serial.println("[STREAM] Live video stream running on port 81");
    }
}

// ==========================================
// 11. SETUP & LOOP
// ==========================================
void setup() {
    Serial.begin(115200);
    Serial.setDebugOutput(true);

    camera_config_t config;
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = Y2_GPIO_NUM;
    config.pin_d1 = Y3_GPIO_NUM;
    config.pin_d2 = Y4_GPIO_NUM;
    config.pin_d3 = Y5_GPIO_NUM;
    config.pin_d4 = Y6_GPIO_NUM;
    config.pin_d5 = Y7_GPIO_NUM;
    config.pin_d6 = Y8_GPIO_NUM;
    config.pin_d7 = Y9_GPIO_NUM;
    config.pin_xclk = XCLK_GPIO_NUM;
    config.pin_pclk = PCLK_GPIO_NUM;
    config.pin_vsync = VSYNC_GPIO_NUM;
    config.pin_href = HREF_GPIO_NUM;
    config.pin_sscb_sda = SIOD_GPIO_NUM;
    config.pin_sscb_scl = SIOC_GPIO_NUM;
    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;

    if (psramFound()) {
        config.frame_size = FRAMESIZE_SVGA;
        config.jpeg_quality = 12;
        config.fb_count = 2;
    } else {
        config.frame_size = FRAMESIZE_VGA;
        config.jpeg_quality = 12;
        config.fb_count = 1;
    }

    esp_err_t err = esp_camera_init(&config);
    if (err == ESP_OK) {
        Serial.println("[CAMERA] Sensor initialized successfully");
        sensor_t * s = esp_camera_sensor_get();
        if (s != NULL) {
            if (s->id.PID == OV5640_PID) sensor_model = "OV5640 5MP";
            else if (s->id.PID == OV2640_PID) sensor_model = "OV2640 2MP";
        }
    }

    pinMode(FLASH_LED_PIN, OUTPUT);
    digitalWrite(FLASH_LED_PIN, LOW);
    ring.begin();
    ring.setBrightness(40);
    ring.show();

    ESP32PWM::allocateTimer(2);
    panServo.setPeriodHertz(50);
    panServo.attach(SERVO_PIN, SERVO_MIN_US, SERVO_MAX_US);
    centerServo();

    WiFi.mode(WIFI_STA);
    WiFi.begin(primary_ssid, primary_pass);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 25) {
        delay(500);
        attempts++;
    }

    if (WiFi.status() != WL_CONNECTED) {
        WiFi.begin(alt_ssid, primary_pass);
        attempts = 0;
        while (WiFi.status() != WL_CONNECTED && attempts < 20) {
            delay(500);
            attempts++;
        }
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.print("[WIFI] Connected. IP: http://");
        Serial.println(WiFi.localIP());
        MDNS.begin("elghayeb");
    } else {
        WiFi.mode(WIFI_AP);
        WiFi.softAP("ElGhayeb-AP", "12345678");
    }

    startCameraServers();
}

void loop() {
    updateIdleLeds();
    delay(20);
}
