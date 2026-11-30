"""
Servo control for SG90 sweeping camera on Raspberry Pi Zero.
Supports -40 (Left), 0 (Center), +40 (Right) logical angles.
Turns off PWM pulse after moving to eliminate servo jitter/heat.
"""

import time
import logging
import config

logger = logging.getLogger("servo")

class PanServo:
    def __init__(self):
        self.servo = None
        self.available = False
        self._init_servo()

    def _init_servo(self):
        if not config.ENABLE_HARDWARE:
            logger.info("Hardware disabled in config. Servo running in mock mode.")
            return

        try:
            from gpiozero import AngularServo
            self.servo = AngularServo(
                config.SERVO_PIN,
                min_angle=-90,
                max_angle=90,
                min_pulse_width=config.SERVO_MIN_PULSE_WIDTH,
                max_pulse_width=config.SERVO_MAX_PULSE_WIDTH
            )
            self.available = True
            logger.info("SG90 Servo initialized on BCM GPIO %d", config.SERVO_PIN)
            self.center()
        except Exception as e:
            logger.warning("Could not initialize gpiozero AngularServo (%s). Mock mode active.", e)

    def set_angle(self, logical_angle: int):
        """Move servo to specified angle (-40..+40) and wait to settle."""
        # Clamp between -60 and +60 for safety
        target = max(-60, min(60, logical_angle))
        logger.info("Moving servo to %d degrees...", target)

        if self.available and self.servo:
            try:
                self.servo.angle = target
                time.sleep(config.SERVO_SETTLE_DELAY)
                # Detach PWM to stop SG90 buzzing/jittering
                self.servo.detach()
            except Exception as e:
                logger.error("Error setting servo angle: %s", e)
        else:
            time.sleep(0.1)

    def center(self):
        """Center the servo at 0 degrees."""
        self.set_angle(0)

    def close(self):
        if self.available and self.servo:
            try:
                self.center()
                self.servo.close()
            except Exception:
                pass
