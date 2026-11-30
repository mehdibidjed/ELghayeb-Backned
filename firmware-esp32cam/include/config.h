#pragma once

#include <Arduino.h>

// ==========================================
// 1. NETWORK & ACCESS POINT CONFIGURATION
// ==========================================
// ESP32 broadcasts its own Wi-Fi Access Point so you connect directly to it
#define AP_SSID           "ESP32-CAM"
#define AP_PASSWORD       "12345678"

// Station fallback credentials (if needed)
#define WIFI_SSID         "hh"
#define WIFI_PASSWORD     "hhhhhhh1"

// Backend server host
#define BACKEND_HOST      "10.146.176.224"
#define BACKEND_PORT      3000
#define BACKEND_PATH      "/ws/device"

// Device authentication token
#define DEVICE_TOKEN      "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR"

// Node Identification
#define NODE_HOSTNAME     "esp32cam-s12"
#define FIRMWARE_VERSION  "1.0.0"

// ==========================================
// 2. HARDWARE PIN DEFINITIONS
// ==========================================
// Servo SG90
#define SERVO_PIN         14    // GPIO 14 (PWM LEDC canal 2)

// WS2812 NeoPixel Ring (12 LEDs)
#define WS2812_PIN        13    // GPIO 13 (Carte SD non utilisée)
#define NUM_LEDS          12    // 12 LEDs Ring

// Onboard Flash LED
#define FLASH_LED_PIN     4     // GPIO 4 (LED flash blanche d'appoint)

// ==========================================
// 3. SERVO ANGLES & CALIBRATION
// ==========================================
// Logical angles from backend: -40 (Left), 0 (Center), +40 (Right)
// Physical servo mapping (90 is center)
#define SERVO_CENTER_DEG  90
#define SERVO_MIN_US      500   // SG90 pulse width min (microseconds)
#define SERVO_MAX_US      2400  // SG90 pulse width max (microseconds)

// ==========================================
// 4. CAMERA HARDWARE PINOUT (AI-THINKER MODEL)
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
