#include <Arduino.h>
#include <WiFi.h>
#include "esp_camera.h"
#include <WebServer.h>
#include <Adafruit_NeoPixel.h>
#include <ESP32Servo.h>

/*
 * =================================================================================
 * Project: El Ghayeb - Standalone AP Verification Node
 * Target: AI-Thinker ESP32-CAM (OV2640 / OV5640)
 * Description: Standalone SoftAP HTTP server for hardware diagnostics
 * =================================================================================
 */

// SoftAP Credentials
const char* AP_SSID = "ElGhayeb-Camera";
const char* AP_PASS = "12345678";

// Pinout Definitions
#define SERVO_PIN         14    // SG90 Servo PWM signal
#define WS2812_PIN        13    // WS2812 NeoPixel data pin
#define NUM_LEDS          12
#define FLASH_LED_PIN     4     // Onboard Flash LED

// Servo Calibration
#define SERVO_CENTER_DEG  90
#define SERVO_MIN_US      500
#define SERVO_MAX_US      2400

// AI-Thinker Camera Pinout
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

enum LedState {
    LED_BOOTING,
    LED_IDLE,
    LED_CAPTURING,
    LED_ERROR
};

static Adafruit_NeoPixel ring(NUM_LEDS, WS2812_PIN, NEO_GRB + NEO_KHZ800);
static Servo panServo;
static WebServer server(80);

static LedState currentLedState = LED_BOOTING;
static unsigned long lastAnimUpdate = 0;
static uint8_t animStep = 0;
static const char* sensor_name = "UNKNOWN";

void setLedState(LedState st) {
    currentLedState = st;
    animStep = 0;
}

void updateLeds() {
    unsigned long now = millis();
    if (now - lastAnimUpdate < 50) return;
    lastAnimUpdate = now;

    switch (currentLedState) {
        case LED_BOOTING: {
            uint8_t b = (sin(animStep * 0.1) + 1.0) * 30 + 10;
            for (int i = 0; i < NUM_LEDS; i++) ring.setPixelColor(i, ring.Color(b * 2, b, 0));
            ring.show();
            animStep++;
            break;
        }
        case LED_IDLE: {
            uint8_t g = (sin(animStep * 0.05) + 1.0) * 15 + 10;
            for (int i = 0; i < NUM_LEDS; i++) ring.setPixelColor(i, ring.Color(0, g, g / 3));
            ring.show();
            animStep++;
            break;
        }
        case LED_CAPTURING: {
            for (int i = 0; i < NUM_LEDS; i++) ring.setPixelColor(i, ring.Color(220, 220, 220));
            ring.show();
            break;
        }
        case LED_ERROR: {
            bool on = (animStep / 6) % 2;
            for (int i = 0; i < NUM_LEDS; i++) ring.setPixelColor(i, on ? ring.Color(200, 0, 0) : 0);
            ring.show();
            animStep++;
            break;
        }
    }
}

void countdownLeds(int seconds) {
    if (seconds <= 0) return;
    for (int s = seconds; s > 0; s--) {
        int ledsToLight = (s * NUM_LEDS) / seconds;
        if (ledsToLight < 1) ledsToLight = 1;
        for (int ms = 0; ms < 1000; ms += 50) {
            ring.clear();
            for (int i = 0; i < ledsToLight; i++) {
                if (s == 1) ring.setPixelColor(i, ring.Color(255, 255, 255));
                else if (s == 2) ring.setPixelColor(i, ring.Color(255, 120, 0));
                else ring.setPixelColor(i, ring.Color(0, 150, 255));
            }
            ring.show();
            delay(50);
        }
    }
    for (int i = 0; i < NUM_LEDS; i++) ring.setPixelColor(i, ring.Color(255, 255, 255));
    ring.show();
    delay(100);
    ring.clear();
    ring.show();
}

void setServoAngle(int logicalAngle) {
    int targetDeg = SERVO_CENTER_DEG + logicalAngle;
    if (targetDeg < 15) targetDeg = 15;
    if (targetDeg > 165) targetDeg = 165;
    panServo.write(targetDeg);
    delay(350);
}

bool initCamera() {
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
    config.pin_sccb_sda = SIOD_GPIO_NUM;
    config.pin_sccb_scl = SIOC_GPIO_NUM;
    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;
    config.grab_mode = CAMERA_GRAB_LATEST;

    if (psramFound()) {
        config.frame_size = FRAMESIZE_UXGA; // 1600x1200
        config.jpeg_quality = 10;
        config.fb_count = 2;
        config.fb_location = CAMERA_FB_IN_PSRAM;
    } else {
        config.frame_size = FRAMESIZE_SVGA;
        config.jpeg_quality = 12;
        config.fb_count = 1;
        config.fb_location = CAMERA_FB_IN_DRAM;
    }

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) return false;

    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
        if (s->id.PID == OV5640_PID) sensor_name = "OV5640 5MP";
        else if (s->id.PID == OV2640_PID) sensor_name = "OV2640 2MP";
        s->set_brightness(s, 1);
        s->set_contrast(s, 0);
        s->set_whitebal(s, 1);
    }
    return true;
}

camera_fb_t* capturePhoto() {
    camera_fb_t* fb = esp_camera_fb_get();
    if (fb) esp_camera_fb_return(fb);
    return esp_camera_fb_get();
}

void handleRoot() {
    String html = "<!DOCTYPE html><html lang='en'><head><meta charset='UTF-8'>";
    html += "<meta name='viewport' content='width=device-width, initial-scale=1.0'>";
    html += "<title>El Ghayeb - Diagnostic Portal</title>";
    html += "<style>body{font-family:sans-serif;background:#0f172a;color:#f8fafc;text-align:center;padding:20px;}";
    html += ".card{background:#1e293b;border-radius:12px;padding:20px;max-width:450px;margin:auto;}";
    html += "button{background:#10b981;color:white;border:none;padding:12px 24px;border-radius:8px;font-size:16px;cursor:pointer;margin:8px;}";
    html += "img{max-width:100%;border-radius:8px;margin-top:15px;border:1px solid #334155;}";
    html += "</style></head><body><div class='card'>";
    html += "<h2>El Ghayeb - Camera Node</h2>";
    html += "<p style='color:#38bdf8;'>Status: Ready</p>";
    html += "<p>Sensor: " + String(sensor_name) + "</p>";
    html += "<button onclick='takeShot(-40)'>Pan Left (-40&deg;)</button>";
    html += "<button onclick='takeShot(0)'>Pan Center (0&deg;)</button>";
    html += "<button onclick='takeShot(40)'>Pan Right (+40&deg;)</button>";
    html += "<br><button style='background:#3b82f6;' onclick='fullRollCall()'>Execute Scan Cycle</button>";
    html += "<br><img id='photo' src='/capture?pos=0' alt='Camera Preview'>";
    html += "<script>";
    html += "function takeShot(pos){document.getElementById('photo').src='/capture?pos='+pos+'&t='+Date.now();}";
    html += "function fullRollCall(){fetch('/scan').then(r=>r.text()).then(t=>{alert(t);takeShot(0);});}";
    html += "</script></div></body></html>";
    server.send(200, "text/html", html);
}

void handleCapture() {
    int pos = 0;
    if (server.hasArg("pos")) {
        pos = server.arg("pos").toInt();
    }
    setServoAngle(pos);

    camera_fb_t* fb = capturePhoto();
    if (!fb) {
        server.send(500, "text/plain", "Camera Capture Failed");
        return;
    }

    server.sendHeader("Access-Control-Allow-Origin", "*");
    server.setContentLength(fb->len);
    server.send(200, "image/jpeg", "");
    WiFiClient client = server.client();
    client.write(fb->buf, fb->len);
    esp_camera_fb_return(fb);
}

void handleScan() {
    countdownLeds(3);
    setLedState(LED_CAPTURING);

    int angles[] = {-40, 0, 40};
    for (int i = 0; i < 3; i++) {
        setServoAngle(angles[i]);
        camera_fb_t* fb = capturePhoto();
        if (fb) esp_camera_fb_return(fb);
        delay(150);
    }

    setServoAngle(0);
    setLedState(LED_IDLE);
    server.send(200, "text/plain", "OK: Multi-angle capture complete");
}

void handleStatus() {
    String json = "{\"status\":\"online\",\"camera\":\"" + String(sensor_name) + "\",\"ip\":\"192.168.4.1\",\"ssid\":\"" + String(AP_SSID) + "\"}";
    server.sendHeader("Access-Control-Allow-Origin", "*");
    server.send(200, "application/json", json);
}

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n[SYSTEM] El Ghayeb Camera Node Initializing");

    pinMode(FLASH_LED_PIN, OUTPUT);
    digitalWrite(FLASH_LED_PIN, LOW);
    ring.begin();
    ring.setBrightness(40);
    ring.show();
    setLedState(LED_BOOTING);

    ESP32PWM::allocateTimer(2);
    panServo.setPeriodHertz(50);
    panServo.attach(SERVO_PIN, SERVO_MIN_US, SERVO_MAX_US);
    setServoAngle(0);

    if (!initCamera()) {
        Serial.println("[ERROR] Camera initialization failed. Verify hardware connection and PSRAM.");
        setLedState(LED_ERROR);
        while (true) { updateLeds(); delay(100); }
    }
    Serial.printf("[CAMERA] Initialized sensor: %s\n", sensor_name);

    WiFi.mode(WIFI_AP);
    bool apSuccess = WiFi.softAP(AP_SSID, AP_PASS);
    if (apSuccess) {
        Serial.println("[WIFI] Access Point initialized");
        Serial.printf("[WIFI] SSID: %s\n", AP_SSID);
        Serial.printf("[WIFI] IP Address: http://%s\n", WiFi.softAPIP().toString().c_str());
        setLedState(LED_IDLE);
    } else {
        Serial.println("[ERROR] Failed to start SoftAP");
        setLedState(LED_ERROR);
    }

    server.on("/", handleRoot);
    server.on("/capture", handleCapture);
    server.on("/scan", handleScan);
    server.on("/status", handleStatus);
    server.begin();
    Serial.println("[HTTP] Web server listening on port 80");
}

void loop() {
    updateLeds();
    server.handleClient();
}
