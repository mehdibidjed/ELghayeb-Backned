#include "leds.h"
#include "config.h"
#include <Adafruit_NeoPixel.h>

static Adafruit_NeoPixel ring(NUM_LEDS, WS2812_PIN, NEO_GRB + NEO_KHZ800);
static LedState currentState = LED_STATE_BOOTING;
static unsigned long lastAnimUpdate = 0;
static uint8_t animStep = 0;

void ledsInit() {
    pinMode(FLASH_LED_PIN, OUTPUT);
    digitalWrite(FLASH_LED_PIN, LOW); // Flash LED OFF

    ring.begin();
    ring.setBrightness(40); // 0-255, keep current low on 5V rail
    ring.show();
}

void flashLedSet(bool on) {
    digitalWrite(FLASH_LED_PIN, on ? HIGH : LOW);
}

void ledsSetState(LedState state) {
    currentState = state;
    animStep = 0;
}

void ledsUpdate() {
    unsigned long now = millis();
    if (now - lastAnimUpdate < 50) return; // 20 FPS animation
    lastAnimUpdate = now;

    switch (currentState) {
        case LED_STATE_BOOTING: {
            // Orange breathing
            uint8_t brightness = (sin(animStep * 0.1) + 1.0) * 30 + 10;
            for (int i = 0; i < NUM_LEDS; i++) {
                ring.setPixelColor(i, ring.Color(brightness * 2, brightness, 0));
            }
            ring.show();
            animStep++;
            break;
        }

        case LED_STATE_CONNECTING: {
            // Blue spinning dot
            ring.clear();
            ring.setPixelColor(animStep % NUM_LEDS, ring.Color(0, 50, 255));
            ring.setPixelColor((animStep + NUM_LEDS - 1) % NUM_LEDS, ring.Color(0, 15, 80));
            ring.show();
            animStep++;
            break;
        }

        case LED_STATE_IDLE: {
            // Subtle green breathing indicator
            uint8_t greenVal = (sin(animStep * 0.05) + 1.0) * 15 + 10;
            for (int i = 0; i < NUM_LEDS; i++) {
                ring.setPixelColor(i, ring.Color(0, greenVal, (greenVal / 3)));
            }
            ring.show();
            animStep++;
            break;
        }

        case LED_STATE_CAPTURING: {
            // Solid bright white ring for photography fill-light
            for (int i = 0; i < NUM_LEDS; i++) {
                ring.setPixelColor(i, ring.Color(200, 200, 200));
            }
            ring.show();
            break;
        }

        case LED_STATE_ERROR: {
            // Red blink
            bool on = (animStep / 6) % 2;
            for (int i = 0; i < NUM_LEDS; i++) {
                ring.setPixelColor(i, on ? ring.Color(200, 0, 0) : 0);
            }
            ring.show();
            animStep++;
            break;
        }
    }
}

void ledsCountdown(int seconds) {
    if (seconds <= 0) return;

    for (int s = seconds; s > 0; s--) {
        // Light up LEDs corresponding to the remaining time fraction
        int ledsToLight = (s * NUM_LEDS) / seconds;
        if (ledsToLight < 1) ledsToLight = 1;

        for (int ms = 0; ms < 1000; ms += 50) {
            ring.clear();
            for (int i = 0; i < ledsToLight; i++) {
                // Color shifts from Yellow/Orange to White at the end
                if (s == 1) {
                    ring.setPixelColor(i, ring.Color(255, 255, 255)); // White on final count
                } else if (s == 2) {
                    ring.setPixelColor(i, ring.Color(255, 120, 0));   // Orange
                } else {
                    ring.setPixelColor(i, ring.Color(0, 150, 255));   // Cyan/Blue
                }
            }
            ring.show();
            delay(50);
        }
    }

    // Flash all white on '0'
    for (int i = 0; i < NUM_LEDS; i++) {
        ring.setPixelColor(i, ring.Color(255, 255, 255));
    }
    ring.show();
    delay(100);
    ring.clear();
    ring.show();
}
