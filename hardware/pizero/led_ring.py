"""
WS2812 NeoPixel Ring (12 LEDs) & Flash LED Controller for Raspberry Pi Zero.
Provides visual state indicators (Booting, Connecting, Idle, 3-2-1 Countdown, Flash, Error).
"""

import time
import math
import logging
import threading
import config

logger = logging.getLogger("leds")

class LedController:
    def __init__(self):
        self.strip = None
        self.flash_led = None
        self.available = False
        self.state = "booting"
        self._stop_event = threading.Event()
        self._thread = None
        self._init_hardware()
        self.start_animation_thread()

    def _init_hardware(self):
        if not config.ENABLE_HARDWARE:
            logger.info("Hardware disabled in config. LEDs running in mock mode.")
            return

        # 1. Flash LED (GPIO 4)
        try:
            from gpiozero import LED
            self.flash_led = LED(config.FLASH_PIN)
            self.flash_led.off()
        except Exception as e:
            logger.debug("Flash LED not available: %s", e)

        # 2. WS2812 Ring (12 LEDs)
        try:
            from rpi_ws281x import PixelStrip, Color
            self.strip = PixelStrip(
                config.WS2812_COUNT,
                config.WS2812_PIN,
                800000,
                10,
                False,
                config.WS2812_BRIGHTNESS,
                0
            )
            self.strip.begin()
            self.available = True
            logger.info("WS2812 Ring (12 LEDs) initialized on GPIO %d", config.WS2812_PIN)
        except Exception as e:
            logger.warning("rpi_ws281x not available (%s). WS2812 running in mock mode.", e)

    def set_color_all(self, r: int, g: int, b: int):
        if self.available and self.strip:
            from rpi_ws281x import Color
            c = Color(r, g, b)
            for i in range(config.WS2812_COUNT):
                self.strip.setPixelColor(i, c)
            self.strip.show()

    def clear(self):
        self.set_color_all(0, 0, 0)

    def set_state(self, state: str):
        self.state = state
        logger.debug("LED State changed to: %s", state)

    def set_flash(self, on: bool):
        if self.flash_led:
            try:
                if on:
                    self.flash_led.on()
                else:
                    self.flash_led.off()
            except Exception:
                pass

    def countdown(self, seconds: int):
        """Block and animate 3..2..1 countdown on the 12-LED ring."""
        if seconds <= 0:
            return

        logger.info("Starting visual countdown: %d seconds...", seconds)
        for s in range(seconds, 0, -1):
            leds_to_light = max(1, (s * config.WS2812_COUNT) // seconds)
            # 1 second duration for each step
            for _ in range(20):
                if self.available and self.strip:
                    from rpi_ws281x import Color
                    # Color transitions: Cyan/Blue (3) -> Orange (2) -> White (1)
                    if s == 1:
                        c = Color(255, 255, 255)
                    elif s == 2:
                        c = Color(255, 120, 0)
                    else:
                        c = Color(0, 150, 255)

                    for i in range(config.WS2812_COUNT):
                        self.strip.setPixelColor(i, c if i < leds_to_light else 0)
                    self.strip.show()
                time.sleep(0.05)

        # Flash white on 0
        self.set_color_all(255, 255, 255)
        time.sleep(0.1)
        self.clear()

    def start_animation_thread(self):
        self._thread = threading.Thread(target=self._animation_loop, daemon=True)
        self._thread.start()

    def _animation_loop(self):
        step = 0
        while not self._stop_event.is_set():
            if not self.available or not self.strip:
                time.sleep(0.1)
                continue

            from rpi_ws281x import Color

            if self.state == "booting":
                # Orange breathing
                val = int((math.sin(step * 0.1) + 1.0) * 30 + 10)
                self.set_color_all(val * 2, val, 0)
                step += 1
                time.sleep(0.05)

            elif self.state == "connecting":
                # Blue spinning dot
                pos = step % config.WS2812_COUNT
                for i in range(config.WS2812_COUNT):
                    if i == pos:
                        self.strip.setPixelColor(i, Color(0, 80, 255))
                    elif i == (pos - 1) % config.WS2812_COUNT:
                        self.strip.setPixelColor(i, Color(0, 20, 100))
                    else:
                        self.strip.setPixelColor(i, 0)
                self.strip.show()
                step += 1
                time.sleep(0.08)

            elif self.state == "idle":
                # Gentle green breathing
                green = int((math.sin(step * 0.05) + 1.0) * 15 + 10)
                self.set_color_all(0, green, green // 3)
                step += 1
                time.sleep(0.05)

            elif self.state == "capturing":
                # Solid white ring
                self.set_color_all(220, 220, 220)
                time.sleep(0.1)

            elif self.state == "error":
                # Red blinking
                blink = (step // 6) % 2 == 0
                if blink:
                    self.set_color_all(200, 0, 0)
                else:
                    self.clear()
                step += 1
                time.sleep(0.05)
            else:
                time.sleep(0.1)

    def close(self):
        self._stop_event.set()
        if self._thread:
            self._thread.join(timeout=1)
        self.clear()
        self.set_flash(False)
