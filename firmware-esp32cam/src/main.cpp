#include <Arduino.h>
#include <WiFi.h>
#include "config.h"
#include "camera.h"
#include "scan.h"
#include "leds.h"
#include "web_server.h"
#include "esp_log.h"

static const char* TAG = "MAIN";

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n\n========================================");
    Serial.println("  EL GHAYEB - Binary WebSocket Streamer ");
    Serial.println("  AI-Thinker ESP32-CAM (High FPS)       ");
    Serial.println("========================================\n");

    // 1. Initialize LEDs & UI
    ledsInit();
    ledsSetState(LED_STATE_BOOTING);

    // 2. Center Servo (Camera faces straight ahead at 90 deg)
    scanInit();
    scanCenter();

    // 3. Initialize Camera (Optimized for High FPS)
    if (!cameraInit()) {
        ESP_LOGE(TAG, "FATAL: Camera initialization failed! Check ribbon cable & PSRAM.");
        ledsSetState(LED_STATE_ERROR);
        while (true) {
            ledsUpdate();
            delay(100);
        }
    }

    // 4. Configure Wi-Fi
    ledsSetState(LED_STATE_CONNECTING);
    Serial.printf("[WIFI] Connecting to Station SSID: '%s' ...\n", WIFI_SSID);

    WiFi.disconnect(true);
    delay(100);

    WiFi.mode(WIFI_AP_STA);
    WiFi.setSleep(false);
    WiFi.setAutoReconnect(true);
    WiFi.persistent(true);

    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    unsigned long startAttempt = millis();
    bool connected = false;
    while (millis() - startAttempt < 20000) {
        if (WiFi.status() == WL_CONNECTED) {
            connected = true;
            break;
        }
        delay(350);
        Serial.print(".");
    }
    Serial.println();

    if (connected) {
        Serial.println("========================================");
        Serial.printf("  [STA] CONNECTED to '%s'!\n", WIFI_SSID);
        Serial.printf("  [STA] Station IP:    http://%s\n", WiFi.localIP().toString().c_str());
        Serial.printf("  [STA] Stream WS:     ws://%s:82/\n", WiFi.localIP().toString().c_str());
        Serial.println("========================================");
    } else {
        Serial.println("========================================");
        Serial.printf("  [STA] Connection to '%s' timed out (will retry in loop)\n", WIFI_SSID);
        Serial.println("========================================");
    }

    // Also broadcast fallback SoftAP so device is always accessible directly
    bool ap_started = WiFi.softAP(AP_SSID, AP_PASSWORD);
    IPAddress apIP = WiFi.softAPIP();
    Serial.println("----------------------------------------");
    Serial.printf("  [AP] SoftAP Status: %s\n", ap_started ? "BROADCASTING" : "FAILED");
    Serial.printf("  [AP] SSID:          %s\n", AP_SSID);
    Serial.printf("  [AP] Password:      %s\n", AP_PASSWORD);
    Serial.printf("  [AP] Direct URL:    http://%s\n", apIP.toString().c_str());
    Serial.printf("  [AP] Stream WS:     ws://%s:82/\n", apIP.toString().c_str());
    Serial.println("========================================\n");

    ledsSetState(LED_STATE_IDLE);

    // 5. Initialize Web UI (Port 80) & Binary WebSocket Stream (Port 82)
    webServerInit();
}

void loop() {
    // Check and auto-reconnect Wi-Fi Station if lost
    static unsigned long lastWifiCheck = 0;
    unsigned long now = millis();
    if (now - lastWifiCheck >= 5000) {
        lastWifiCheck = now;
        if (WiFi.status() != WL_CONNECTED) {
            Serial.println("[WIFI] Reconnecting to station...");
            WiFi.reconnect();
        }
    }

    // High-Speed Binary WebSocket Streaming
    webServerLoop();

    // Visual LED state animation
    ledsUpdate();

    // Small yield for background network processing
    delay(2);
}
