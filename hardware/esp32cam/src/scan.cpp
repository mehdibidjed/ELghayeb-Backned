#include "scan.h"
#include "config.h"
#include <ESP32Servo.h>
#include "esp_log.h"

static const char* TAG = "SERVO_SCAN";
static Servo panServo;
static int currentLogicalAngle = 0;

void scanInit() {
    ESP32PWM::allocateTimer(2); // LEDC timer 2
    panServo.setPeriodHertz(50); // standard 50hz servo
    panServo.attach(SERVO_PIN, SERVO_MIN_US, SERVO_MAX_US);
    
    // Initial position to center
    scanCenter();
    ESP_LOGI(TAG, "Servo initialized on GPIO %d, centered at %d deg", SERVO_PIN, SERVO_CENTER_DEG);
}

void scanSetAngle(int logicalAngle) {
    currentLogicalAngle = logicalAngle;
    
    // Convert logical angle (e.g. -40..+40) to servo physical degrees (50..130)
    int targetDeg = SERVO_CENTER_DEG + logicalAngle;
    
    // Safety clamp
    if (targetDeg < 15) targetDeg = 15;
    if (targetDeg > 165) targetDeg = 165;
    
    panServo.write(targetDeg);
    ESP_LOGI(TAG, "Moving servo to logical: %d deg (physical: %d deg)", logicalAngle, targetDeg);
    
    // Allow mechanical settling time so image is not blurred by movement
    delay(350);
}

void scanCenter() {
    scanSetAngle(0);
}
