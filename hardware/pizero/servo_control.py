"""
Servo control for SG90 sweeping camera on Raspberry Pi Zero.
Supports -40 (Left), 0 (Center), +40 (Right) logical angles.
Turns off PWM pulse after moving to eliminate servo jitter/heat.
"""

import time
import logging
import threading
import config

logger = logging.getLogger("servo")

class PanServo:
    def __init__(self):
        self.servo = None
        self.available = False
        self.current_angle = 0
        self._target_angle = 0
        self._lock = threading.Lock()
        self.loop_active = False
        self._loop_thread = None
        self._init_servo()

    def _init_servo(self):
        if not config.ENABLE_HARDWARE:
            logger.info("Hardware disabled in config. Servo running in mock mode.")
            return

        try:
            from gpiozero import AngularServo
            pin_factory = None
            try:
                from gpiozero.pins.pigpio import PiGPIOFactory
                pin_factory = PiGPIOFactory()
                logger.info("Using PiGPIO hardware-timed PWM for smooth servo motion.")
            except Exception:
                pin_factory = None

            self.servo = AngularServo(
                config.SERVO_PIN,
                min_angle=-90,
                max_angle=90,
                min_pulse_width=config.SERVO_MIN_PULSE_WIDTH,
                max_pulse_width=config.SERVO_MAX_PULSE_WIDTH,
                pin_factory=pin_factory
            )
            self.available = True
            logger.info("SG90 Servo initialized on BCM GPIO %d", config.SERVO_PIN)
            self.servo.angle = 0
            time.sleep(0.3)
            self.servo.detach()
        except Exception as e:
            logger.warning("Could not initialize gpiozero AngularServo (%s). Mock mode active.", e)

    def set_angle(self, logical_angle: int, step_delay: float = 0.035):
        """Move servo smoothly and slowly to specified angle (-60..+60), safely handling concurrent requests."""
        target = max(-60, min(60, int(logical_angle)))
        self._target_angle = target

        with self._lock:
            logger.info("Moving servo smoothly from %d to %d degrees...", self.current_angle, target)
            if self.available and self.servo:
                try:
                    while self.current_angle != self._target_angle:
                        desired = self._target_angle
                        step = 1 if desired > self.current_angle else -1
                        self.current_angle += step
                        self.servo.angle = self.current_angle
                        time.sleep(step_delay)
                    time.sleep(config.SERVO_SETTLE_DELAY)
                    # Only detach if no newer target arrived while settling
                    if self.current_angle == self._target_angle:
                        self.servo.detach()
                except Exception as e:
                    logger.error("Error setting servo angle: %s", e)
            else:
                self.current_angle = self._target_angle
                time.sleep(0.1)

    def start_sweep_loop(self, min_angle: int = -40, max_angle: int = 40, step_delay: float = 0.04):
        """Start continuous smooth back-and-forth sweep loop between min_angle and max_angle."""
        if self.loop_active:
            return
        self.loop_active = True

        def _sweep():
            logger.info("Starting continuous servo sweep loop (%d° <-> %d°)", min_angle, max_angle)
            direction = 1
            while self.loop_active:
                target = max_angle if direction > 0 else min_angle
                self._target_angle = target
                with self._lock:
                    if self.available and self.servo:
                        try:
                            while self.loop_active and self.current_angle != target:
                                step = 1 if target > self.current_angle else -1
                                self.current_angle += step
                                self.servo.angle = self.current_angle
                                time.sleep(step_delay)
                        except Exception as e:
                            logger.error("Error in sweep loop: %s", e)
                    else:
                        while self.loop_active and self.current_angle != target:
                            step = 1 if target > self.current_angle else -1
                            self.current_angle += step
                            time.sleep(step_delay)
                direction *= -1
                if self.loop_active:
                    time.sleep(0.3)
            if self.available and self.servo:
                try:
                    self.servo.detach()
                except Exception:
                    pass
            logger.info("Stopped continuous servo sweep loop.")

        self._loop_thread = threading.Thread(target=_sweep, daemon=True)
        self._loop_thread.start()

    def stop_sweep_loop(self):
        """Stop continuous sweep loop."""
        self.loop_active = False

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
