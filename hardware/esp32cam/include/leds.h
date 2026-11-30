#pragma once

#include <Arduino.h>

enum LedState {
    LED_STATE_BOOTING,      // Orange pulsing
    LED_STATE_CONNECTING,   // Yellow spinning
    LED_STATE_IDLE,         // Soft Green breathing
    LED_STATE_CAPTURING,    // Bright White / Flashing
    LED_STATE_ERROR         // Red blinking
};

void ledsInit();
void ledsSetState(LedState state);
void ledsUpdate(); // Call periodically in loop()

// Blocking or timed countdown (e.g., 3.. 2.. 1..)
void ledsCountdown(int seconds);

// Flash LED control (GPIO 4)
void flashLedSet(bool on);
