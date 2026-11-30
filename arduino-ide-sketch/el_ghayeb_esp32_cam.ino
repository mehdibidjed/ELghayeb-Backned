#include "esp_camera.h"
#include <WiFi.h>
#include <ArduinoWebsockets.h>
#include <ArduinoJson.h>
#include <ESP32Servo.h>
#include <Adafruit_NeoPixel.h>

/*
 * =================================================================================
 * Project: El Ghayeb - Classroom Vision & Attendance Node
 * Target: AI-Thinker ESP32-CAM (OV2640), SG90 Servo, WS2812 NeoPixel Ring
 * Description: WebSocket client for capturing multi-angle classroom frames
 * =================================================================================
 */

// ============================= 1. Network & Server Configuration =============================
const char* WIFI_SSID     = "h";
const char* WIFI_PASSWORD = "Houssem@1mimi-didi";

// Central Backend Server
const char* WS_HOST       = "10.126.242.224";
const uint16_t WS_PORT    = 3000;

// Device authentication token
const char* DEVICE_TOKEN  = "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR";

// ============================= 2. Pinout Definitions =============================
#define SERVO_PIN        14   // SG90 Servo PWM signal
#define WS2812_PIN       13   // WS2812 NeoPixel data pin
#define NUM_LEDS         12   // Number of LEDs in ring
#define FLASH_LED_PIN     4   // Onboard flash LED

// AI-Thinker ESP32-CAM Pinout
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

// ============================= 3. Objects & Globals =============================
using namespace websockets;
WebsocketsClient ws;
Servo panServo;
Adafruit_NeoPixel ring(NUM_LEDS, WS2812_PIN, NEO_GRB + NEO_KHZ800);

unsigned long lastPingTime = 0;
const unsigned long PING_INTERVAL_MS = 30000;
bool isCapturing = false;

// ============================= 4. Peripheral Control =============================
void setRingColor(uint8_t r, uint8_t g, uint8_t b) {
  for (int i = 0; i < NUM_LEDS; i++) {
    ring.setPixelColor(i, ring.Color(r, g, b));
  }
  ring.show();
}

void runCountdown(int seconds) {
  Serial.printf("[LEDS] Starting countdown: %d sec\n", seconds);
  for (int s = seconds; s > 0; s--) {
    setRingColor(0, 80, 255); // Blue pulse
    delay(700);
    setRingColor(0, 0, 0);
    delay(300);
  }
}

void moveServoTo(int relativeAngle) {
  int targetAngle = 90 + relativeAngle;
  if (targetAngle < 20) targetAngle = 20;
  if (targetAngle > 160) targetAngle = 160;
  
  Serial.printf("[SERVO] Moving to angle: %d deg (physical: %d deg)\n", relativeAngle, targetAngle);
  panServo.write(targetAngle);
  delay(350);
}

// ============================= 5. Camera Initialization =============================
bool setupCamera() {
  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0       = Y2_GPIO_NUM;
  config.pin_d1       = Y3_GPIO_NUM;
  config.pin_d2       = Y4_GPIO_NUM;
  config.pin_d3       = Y5_GPIO_NUM;
  config.pin_d4       = Y6_GPIO_NUM;
  config.pin_d5       = Y7_GPIO_NUM;
  config.pin_d6       = Y8_GPIO_NUM;
  config.pin_d7       = Y9_GPIO_NUM;
  config.pin_xclk     = XCLK_GPIO_NUM;
  config.pin_pclk     = PCLK_GPIO_NUM;
  config.pin_vsync    = VSYNC_GPIO_NUM;
  config.pin_href     = HREF_GPIO_NUM;
  config.pin_siod     = SIOD_GPIO_NUM;
  config.pin_sioc     = SIOC_GPIO_NUM;
  config.pin_pwdn     = PWDN_GPIO_NUM;
  config.pin_reset    = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;

  if (psramFound()) {
    config.frame_size   = FRAMESIZE_UXGA; // 1600x1200
    config.jpeg_quality = 10;
    config.fb_count     = 2;
  } else {
    config.frame_size   = FRAMESIZE_SVGA;
    config.jpeg_quality = 12;
    config.fb_count     = 1;
  }

  esp_err_t err = esp_camera_init(&config);
  return (err == ESP_OK);
}

// ============================= 6. Capture Command Handler =============================
void executeCapture(JsonDocument& doc) {
  isCapturing = true;
  const char* requestId = doc["requestId"] | "";
  const char* mode      = doc["mode"] | "attendance";
  int shots             = doc["shots"] | 1;
  int countdown         = doc["countdown"] | 0;
  JsonArray panAngles   = doc["pan"].as<JsonArray>();

  Serial.printf("[CAPTURE] Executing command: Mode=%s, Shots=%d\n", mode, shots);

  if (countdown > 0) {
    runCountdown(countdown);
  }

  setRingColor(200, 200, 200);

  for (int seq = 0; seq < shots; seq++) {
    int angle = 0;
    if (!panAngles.isNull() && seq < panAngles.size()) {
      angle = panAngles[seq];
    }

    moveServoTo(angle);

    camera_fb_t* fb = esp_camera_fb_get();
    if (!fb) {
      Serial.println("[ERROR] Frame capture failed!");
      JsonDocument errDoc;
      errDoc["type"] = "error";
      errDoc["requestId"] = requestId;
      errDoc["message"] = "Camera capture failed";
      String errStr;
      serializeJson(errDoc, errStr);
      ws.send(errStr);
      continue;
    }

    // Header
    JsonDocument frameDoc;
    frameDoc["type"]      = "frame";
    frameDoc["requestId"] = requestId;
    frameDoc["seq"]       = seq;
    frameDoc["position"]  = angle;
    frameDoc["size"]      = fb->len;
    String headerStr;
    serializeJson(frameDoc, headerStr);
    ws.send(headerStr);

    // Binary Image
    ws.sendBinary((const char*)fb->buf, fb->len);
    Serial.printf("[FRAME] Sent frame %d/%d (size: %u bytes)\n", seq + 1, shots, fb->len);

    esp_camera_fb_return(fb);
    delay(150);
  }

  JsonDocument doneDoc;
  doneDoc["type"]      = "capture_done";
  doneDoc["requestId"] = requestId;
  String doneStr;
  serializeJson(doneDoc, doneStr);
  ws.send(doneStr);

  moveServoTo(0);
  setRingColor(0, 0, 0);
  isCapturing = false;
  Serial.println("[CAPTURE] Task completed.");
}

// ============================= 7. WebSocket Handlers =============================
void onMessageCallback(WebsocketsMessage message) {
  if (message.isText()) {
    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, message.data());
    if (error) return;

    const char* type = doc["type"] | "";
    const char* cmd  = doc["cmd"] | "";

    if (strcmp(type, "welcome") == 0) {
      Serial.printf("[WS] Registered successfully: DeviceId=%d\n", doc["deviceId"].as<int>());
      setRingColor(0, 150, 0);
      delay(600);
      setRingColor(0, 0, 0);
    } 
    else if (strcmp(cmd, "capture") == 0) {
      executeCapture(doc);
    }
  }
}

void connectToBackend() {
  String url = String("ws://") + WS_HOST + ":" + WS_PORT + "/ws/device?token=" + DEVICE_TOKEN;
  Serial.print("[WS] Connecting to: ");
  Serial.println(url);

  ws.onMessage(onMessageCallback);
  bool ok = ws.connect(url);

  if (ok) {
    Serial.println("[WS] Connected to server successfully!");
    JsonDocument hello;
    hello["type"]       = "hello";
    hello["firmware"]   = "1.0.0";
    hello["camera"]     = "ESP32-CAM";
    hello["resolution"] = "1600x1200";
    hello["hostname"]   = "esp32-s12";
    hello["servo"]      = true;
    String out;
    serializeJson(hello, out);
    ws.send(out);
  } else {
    Serial.println("[WS] Connection to server failed.");
  }
}

// ============================= 8. Setup & Loop =============================
void setup() {
  Serial.begin(115200);
  delay(1000);
  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);

  ring.begin();
  ring.setBrightness(60);
  setRingColor(255, 120, 0);

  panServo.setPeriodHertz(50);
  panServo.attach(SERVO_PIN, 500, 2400);
  moveServoTo(0);

  if (!setupCamera()) {
    Serial.println("[FATAL] Camera initialization failed!");
    setRingColor(255, 0, 0);
    while (true) delay(1000);
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("[WIFI] Connecting");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\n[WIFI] Connected! IP: %s\n", WiFi.localIP().toString().c_str());

  connectToBackend();
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    if (ws.available()) {
      ws.poll();

      if (!isCapturing && (millis() - lastPingTime > PING_INTERVAL_MS)) {
        lastPingTime = millis();
        JsonDocument pingDoc;
        pingDoc["type"]    = "ping";
        pingDoc["rssi"]    = WiFi.RSSI();
        pingDoc["freeMem"] = esp_get_free_heap_size();
        pingDoc["uptime"]  = millis() / 1000;
        String pingStr;
        serializeJson(pingDoc, pingStr);
        ws.send(pingStr);
      }
    } else {
      delay(3000);
      connectToBackend();
    }
  } else {
    WiFi.reconnect();
    delay(2000);
  }
}
