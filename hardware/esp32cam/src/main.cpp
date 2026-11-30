#include <Arduino.h>
#include <WiFi.h>
#include "config.h"
#include "camera.h"
#include "scan.h"
#include "leds.h"
#include "ws_client.h"
#include "esp_log.h"

static const char* TAG = "MAIN";

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n\n========================================");
    Serial.println("  EL GHAYEB - IoT Camera Sensor Node    ");
    Serial.println("  AI-Thinker ESP32-CAM Firmware v1.0.0  ");
    Serial.println("========================================\n");

    // 1. Initialize LEDs & UI
    ledsInit();
    ledsSetState(LED_STATE_BOOTING);

    // 2. Initialize Servo
    scanInit();

    // 3. Initialize Camera
    if (!cameraInit()) {
        ESP_LOGE(TAG, "FATAL: Camera initialization failed! Check ribbon cable & PSRAM.");
        ledsSetState(LED_STATE_ERROR);
        while (true) {
            ledsUpdate();
            delay(100);
        }
    }

    // 4. Connect to Wi-Fi
    ledsSetState(LED_STATE_CONNECTING);
    ESP_LOGI(TAG, "Connecting to Wi-Fi: %s ...", WIFI_SSID);
    
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false); // Disable Wi-Fi modem sleep for stable low latency
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    int attempts = 0;
    while (WiFi.status() != WL_CONNECTED && attempts < 40) {
        delay(500);
        Serial.print(".");
        ledsUpdate();
        attempts++;
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println("\n");
        ESP_LOGI(TAG, "Wi-Fi Connected! IP Address: %s", WiFi.localIP().toString().c_str());
        ESP_LOGI(TAG, "Signal Strength (RSSI): %d dBm", WiFi.RSSI());
    } else {
        Serial.println("\n");
        ESP_LOGE(TAG, "Wi-Fi connection failed! Please check SSID/Password in config.h");
        ledsSetState(LED_STATE_ERROR);
    }

    // 5. Initialize WebSocket Gateway client
    wsClientInit();
}

void loop() {
    // Keep Wi-Fi connected
    if (WiFi.status() != WL_CONNECTED) {
        ledsSetState(LED_STATE_CONNECTING);
        ESP_LOGW(TAG, "Wi-Fi lost, attempting reconnection...");
        WiFi.reconnect();
        delay(1000);
        return;
    }

    // Update LED visual animations
    ledsUpdate();

    // Maintain WebSocket connection & process commands
    wsClientLoop();
}
