"""
Camera Capture Interface for Raspberry Pi Zero W v1.1 + Camera Module v1.3 (OV5647).
Captures JPEG images directly into memory buffers (zero SD card wear).
Supports picamera2, rpicam-still / libcamera-still, and legacy picamera.
"""

import io
import logging
import subprocess
import config

logger = logging.getLogger("camera")

class CameraEngine:
    def __init__(self):
        self.backend_type = None
        self.cam_obj = None
        self._init_camera()

    def _init_camera(self):
        # 1. Try picamera2 (Modern official standard for Raspberry Pi OS)
        try:
            from picamera2 import Picamera2
            self.cam_obj = Picamera2()
            cam_config = self.cam_obj.create_still_configuration(
                main={"size": (config.CAMERA_WIDTH, config.CAMERA_HEIGHT), "format": "RGB888"}
            )
            self.cam_obj.configure(cam_config)
            self.cam_obj.start()
            self.backend_type = "picamera2"
            logger.info("Camera initialized using Picamera2 (OV5647 %dx%d)", config.CAMERA_WIDTH, config.CAMERA_HEIGHT)
            return
        except Exception as e:
            logger.debug("Picamera2 not available: %s", e)

        # 2. Try rpicam-still / libcamera-still (Bookworm/Bullseye CLI streaming to RAM)
        for cmd in ["rpicam-still", "libcamera-still"]:
            try:
                res = subprocess.run([cmd, "--version"], capture_output=True, timeout=2)
                if res.returncode == 0:
                    self.backend_type = cmd
                    logger.info("Camera initialized using %s binary directly to RAM buffer", cmd)
                    return
            except Exception:
                pass

        # 3. Try legacy picamera (Legacy Raspberry Pi OS Bullseye/Buster with legacy camera enabled)
        try:
            import picamera
            self.cam_obj = picamera.PiCamera()
            self.cam_obj.resolution = (config.CAMERA_WIDTH, config.CAMERA_HEIGHT)
            self.cam_obj.framerate = 15
            self.backend_type = "legacy_picamera"
            logger.info("Camera initialized using legacy PiCamera (OV5647 %dx%d)", config.CAMERA_WIDTH, config.CAMERA_HEIGHT)
            return
        except Exception as e:
            logger.debug("Legacy picamera not available: %s", e)

        # 4. Fallback mock generator (for local development/testing without camera hardware)
        self.backend_type = "mock"
        logger.warning("No camera hardware driver detected. Running in MOCK camera mode.")

    def capture_jpeg(self) -> bytes:
        """Capture one single still frame as JPEG bytes in memory."""
        if self.backend_type == "picamera2":
            buf = io.BytesIO()
            self.cam_obj.capture_file(buf, format="jpeg")
            return buf.getvalue()

        elif self.backend_type in ["rpicam-still", "libcamera-still"]:
            # Capture directly to stdout (-o -) without saving to disk
            cmd = [
                self.backend_type,
                "-t", "300",          # 300ms auto-exposure settle
                "--width", str(config.CAMERA_WIDTH),
                "--height", str(config.CAMERA_HEIGHT),
                "-q", str(config.CAMERA_JPEG_QUALITY),
                "-n",                 # No preview window
                "-o", "-"             # Output directly to stdout
            ]
            result = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
            if result.returncode != 0:
                raise RuntimeError(f"{self.backend_type} failed: {result.stderr.decode('utf-8', errors='ignore')}")
            return result.stdout

        elif self.backend_type == "legacy_picamera":
            stream = io.BytesIO()
            self.cam_obj.capture(stream, format="jpeg", quality=config.CAMERA_JPEG_QUALITY)
            return stream.getvalue()

        else:
            # Generate a minimal valid JPEG image for simulation
            # 1x1 black JPEG fallback
            return (
                b'\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x01\x00`\x00`\x00\x00'
                b'\xff\xdb\x00C\x00\x08\x06\x06\x07\x06\x05\x08\x07\x07\x07\t\t'
                b'\x08\n\x0c\x14\r\x0c\x0b\x0b\x0c\x19\x12\x13\x0f\x14\x1d\x1a'
                b'\x1f\x1e\x1d\x1a\x1c\x1c $.\' ",#\x1c\x1c(7),01444\x1f\'9=82<.342\xff\xc0'
                b'\x00\x0b\x08\x00\x01\x00\x01\x01\x01\x11\x00\xff\xc4\x00\x1f\x00'
                b'\x00\x01\x05\x01\x01\x01\x01\x01\x01\x00\x00\x00\x00\x00\x00\x00'
                b'\x00\x01\x02\x03\x04\x05\x06\x07\x08\t\n\x0b\xff\xda\x00\x08\x01'
                b'\x01\x00\x00?\x00\xbf\x00\xff\xd9'
            )

    def close(self):
        if self.backend_type == "picamera2" and self.cam_obj:
            try:
                self.cam_obj.stop()
            except Exception:
                pass
        elif self.backend_type == "legacy_picamera" and self.cam_obj:
            try:
                self.cam_obj.close()
            except Exception:
                pass
