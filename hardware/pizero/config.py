"""
Configuration for El Ghayeb - Raspberry Pi Zero W v1.1 + Camera v1.3 (OV5647)
"""
import os

BACKEND_HOST = os.getenv("BACKEND_HOST", "10.146.176.224")
BACKEND_PORT = int(os.getenv("BACKEND_PORT", "3000"))
BACKEND_PATH = os.getenv("BACKEND_PATH", "/ws/device")
DEVICE_TOKEN = os.getenv("DEVICE_TOKEN", "dev_xYLR6AgUbWg3zINJqu0iVWOlE_Wa0vbR")
HOSTNAME = os.getenv("DEVICE_HOSTNAME", "pi-zero-s12")
FIRMWARE_VERSION = "1.0.0-pizero"
CAMERA_NAME = "Pi Camera v1.3 (OV5647 5MP)"

CAMERA_WIDTH = int(os.getenv("CAMERA_WIDTH", "1920"))
CAMERA_HEIGHT = int(os.getenv("CAMERA_HEIGHT", "1080"))
CAMERA_JPEG_QUALITY = int(os.getenv("CAMERA_JPEG_QUALITY", "85"))

SERVO_PIN = int(os.getenv("SERVO_PIN", "14"))
SERVO_MIN_PULSE_WIDTH = 0.0005
SERVO_MAX_PULSE_WIDTH = 0.0024
SERVO_SETTLE_DELAY = 0.4

WS2812_PIN = int(os.getenv("WS2812_PIN", "18"))
WS2812_COUNT = 12
WS2812_BRIGHTNESS = 64
FLASH_PIN = int(os.getenv("FLASH_PIN", "4"))
ENABLE_HARDWARE = os.getenv("ENABLE_HARDWARE", "true").lower() == "true"
