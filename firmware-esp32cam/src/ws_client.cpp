#include "ws_client.h"
#include "config.h"
#include "camera.h"
#include "scan.h"
#include "leds.h"
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>
#include <vector>
#include "esp_log.h"

static const char* TAG = "WS_CLIENT";
static WebSocketsClient webSocket;
static bool isConnected = false;
static unsigned long lastPingTime = 0;
static const unsigned long PING_INTERVAL_MS = 30000; // Heartbeat ping interval (ms)

// Forward declarations
static void webSocketEvent(WStype_t type, uint8_t * payload, size_t length);
static void handleServerCommand(const String& jsonStr);
static void executeCapture(const String& requestId, const String& mode, int shots, const std::vector<int>& panAngles, int countdown);

bool wsClientIsConnected() {
    return isConnected;
}

void wsClientInit() {
    String url = String(BACKEND_PATH) + "?token=" + String(DEVICE_TOKEN);
    ESP_LOGI(TAG, "Connecting to WebSocket ws://%s:%d%s", BACKEND_HOST, BACKEND_PORT, url.c_str());

    webSocket.begin(BACKEND_HOST, BACKEND_PORT, url);
    webSocket.onEvent(webSocketEvent);
    webSocket.setReconnectInterval(3000); // Reconnect every 3s if dropped
    // Use application-level JSON ping/pong instead of aggressive raw heartbeat timeout
    // webSocket.enableHeartbeat(15000, 3000, 2);
}

void wsClientLoop() {
    webSocket.loop();

    // Send application-level JSON ping every 30 seconds
    if (isConnected) {
        unsigned long now = millis();
        if (now - lastPingTime >= PING_INTERVAL_MS) {
            lastPingTime = now;

            #if ARDUINOJSON_VERSION_MAJOR >= 7
                JsonDocument pingDoc;
            #else
                StaticJsonDocument<256> pingDoc;
            #endif

            pingDoc["type"] = "ping";
            pingDoc["rssi"] = WiFi.RSSI();
            pingDoc["heap"] = ESP.getFreeHeap();
            pingDoc["freeMem"] = ESP.getFreePsram();
            pingDoc["uptime"] = millis() / 1000;

            String pingMsg;
            serializeJson(pingDoc, pingMsg);
            webSocket.sendTXT(pingMsg);
            ESP_LOGD(TAG, "Sent ping: %s", pingMsg.c_str());
        }
    }
}

static void sendHelloMessage() {
    #if ARDUINOJSON_VERSION_MAJOR >= 7
        JsonDocument helloDoc;
    #else
        StaticJsonDocument<384> helloDoc;
    #endif

    helloDoc["type"] = "hello";
    helloDoc["firmware"] = FIRMWARE_VERSION;
    helloDoc["camera"] = cameraGetSensorName();
    helloDoc["resolution"] = cameraGetResolutionStr();
    helloDoc["hostname"] = NODE_HOSTNAME;
    helloDoc["servo"] = true;

    String helloMsg;
    serializeJson(helloDoc, helloMsg);
    webSocket.sendTXT(helloMsg);
    ESP_LOGI(TAG, "Sent hello handshake: %s", helloMsg.c_str());
}

static void webSocketEvent(WStype_t type, uint8_t * payload, size_t length) {
    switch (type) {
        case WStype_DISCONNECTED:
            isConnected = false;
            ESP_LOGW(TAG, "[WS] Disconnected!");
            ledsSetState(LED_STATE_CONNECTING);
            break;

        case WStype_CONNECTED:
            isConnected = true;
            ESP_LOGI(TAG, "[WS] Connected to backend! Url: %s", payload);
            ledsSetState(LED_STATE_IDLE);
            sendHelloMessage();
            lastPingTime = millis();
            break;

        case WStype_TEXT: {
            String msg = String((char*)payload, length);
            ESP_LOGI(TAG, "[WS] Received Text: %s", msg.c_str());
            handleServerCommand(msg);
            break;
        }

        case WStype_BIN:
            ESP_LOGD(TAG, "[WS] Received Binary of length %u (ignored)", length);
            break;

        case WStype_PONG:
            ESP_LOGD(TAG, "[WS] Heartbeat Pong received");
            break;

        case WStype_ERROR:
            ESP_LOGE(TAG, "[WS] Error occurred");
            ledsSetState(LED_STATE_ERROR);
            break;

        default:
            break;
    }
}

static void handleServerCommand(const String& jsonStr) {
    #if ARDUINOJSON_VERSION_MAJOR >= 7
        JsonDocument doc;
    #else
        StaticJsonDocument<1024> doc;
    #endif

    DeserializationError error = deserializeJson(doc, jsonStr);
    if (error) {
        ESP_LOGE(TAG, "JSON deserialization failed: %s", error.c_str());
        return;
    }

    const char* type = doc["type"];
    if (type && strcmp(type, "welcome") == 0) {
        int deviceId = doc["deviceId"] | 0;
        int roomId = doc["roomId"] | 0;
        ESP_LOGI(TAG, "Server Welcome: DeviceID=%d, RoomID=%d", deviceId, roomId);
        return;
    }

    if (type && strcmp(type, "pong") == 0) {
        ESP_LOGD(TAG, "Application pong acknowledged by server");
        return;
    }

    const char* cmd = doc["cmd"];
    if (cmd && strcmp(cmd, "capture") == 0) {
        const char* reqId = doc["requestId"] | "";
        const char* mode = doc["mode"] | "attendance";
        int shots = doc["shots"] | 1;
        int countdown = doc["countdown"] | 0;

        std::vector<int> panAngles;
        if (doc["pan"].is<JsonArray>()) {
            JsonArray arr = doc["pan"].as<JsonArray>();
            for (JsonVariant v : arr) {
                panAngles.push_back(v.as<int>());
            }
        }

        // If pan array is missing or empty, default to center (0 deg) for each shot
        while ((int)panAngles.size() < shots) {
            panAngles.push_back(0);
        }

        ESP_LOGI(TAG, "Received capture command: reqId=%s, mode=%s, shots=%d, countdown=%ds",
                 reqId, mode, shots, countdown);

        executeCapture(reqId, mode, shots, panAngles, countdown);
    }
}

static void executeCapture(const String& requestId, const String& mode, int shots, const std::vector<int>& panAngles, int countdown) {
    // 1. Run visual countdown on LED ring if requested
    if (countdown > 0) {
        ESP_LOGI(TAG, "Starting LED countdown for %d seconds...", countdown);
        ledsCountdown(countdown);
    }

    ledsSetState(LED_STATE_CAPTURING);

    // Optional fill flash if low light
    // flashLedSet(true);

    bool allSuccess = true;

    // 2. Loop shots across pan angles
    for (int seq = 0; seq < shots; seq++) {
        int angle = panAngles[seq];
        ESP_LOGI(TAG, "Shot %d/%d at pan angle %d deg", seq + 1, shots, angle);

        // Move servo to angle and let it stabilize
        scanSetAngle(angle);

        // Capture image from camera sensor
        camera_fb_t* fb = cameraCapture();
        if (!fb) {
            ESP_LOGE(TAG, "Capture failed on shot %d", seq);
            
            #if ARDUINOJSON_VERSION_MAJOR >= 7
                JsonDocument errDoc;
            #else
                StaticJsonDocument<256> errDoc;
            #endif
            errDoc["type"] = "error";
            errDoc["requestId"] = requestId;
            errDoc["message"] = "Camera hardware capture failure";
            
            String errStr;
            serializeJson(errDoc, errStr);
            webSocket.sendTXT(errStr);
            allSuccess = false;
            break;
        }

        ESP_LOGI(TAG, "Captured JPEG: %u bytes (%dx%d)", fb->len, fb->width, fb->height);

        // Send Frame Header JSON
        #if ARDUINOJSON_VERSION_MAJOR >= 7
            JsonDocument frameDoc;
        #else
            StaticJsonDocument<256> frameDoc;
        #endif
        frameDoc["type"] = "frame";
        frameDoc["requestId"] = requestId;
        frameDoc["seq"] = seq;
        frameDoc["position"] = angle;

        String frameHeader;
        serializeJson(frameDoc, frameHeader);
        webSocket.sendTXT(frameHeader);

        // Immediately send binary JPEG
        webSocket.sendBIN(fb->buf, fb->len);

        cameraRelease(fb);

        // Small delay between shots
        delay(150);
    }

    // flashLedSet(false);

    // 3. Send capture_done
    if (allSuccess) {
        #if ARDUINOJSON_VERSION_MAJOR >= 7
            JsonDocument doneDoc;
        #else
            StaticJsonDocument<256> doneDoc;
        #endif
        doneDoc["type"] = "capture_done";
        doneDoc["requestId"] = requestId;

        String doneStr;
        serializeJson(doneDoc, doneStr);
        webSocket.sendTXT(doneStr);
        ESP_LOGI(TAG, "Capture cycle finished successfully for requestId: %s", requestId.c_str());
    }

    // 4. Return servo to center position (0 deg)
    scanCenter();

    // 5. Restore idle LED state
    ledsSetState(LED_STATE_IDLE);
}
