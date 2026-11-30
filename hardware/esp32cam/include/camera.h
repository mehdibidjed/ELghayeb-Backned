#pragma once

#include "esp_camera.h"

// Initialize camera hardware and sensor settings
bool cameraInit();

// Capture a JPEG frame (returns pointer to camera_fb_t, caller must call cameraRelease)
camera_fb_t* cameraCapture();

// Free captured frame buffer
void cameraRelease(camera_fb_t* fb);

// Get detected sensor name ("OV5640" or "OV2640" or "UNKNOWN")
const char* cameraGetSensorName();

// Get configured resolution string (e.g., "2592x1944" or "1600x1200")
const char* cameraGetResolutionStr();
