#include "camera.h"
#include "config.h"
#include "esp_log.h"

static const char* TAG = "CAMERA";
static const char* sensor_name = "UNKNOWN";
static const char* resolution_str = "1600x1200";

bool cameraInit() {
    camera_config_t config;
    config.ledc_channel = LEDC_CHANNEL_0;
    config.ledc_timer = LEDC_TIMER_0;
    config.pin_d0 = Y2_GPIO_NUM;
    config.pin_d1 = Y3_GPIO_NUM;
    config.pin_d2 = Y4_GPIO_NUM;
    config.pin_d3 = Y5_GPIO_NUM;
    config.pin_d4 = Y6_GPIO_NUM;
    config.pin_d5 = Y7_GPIO_NUM;
    config.pin_d6 = Y8_GPIO_NUM;
    config.pin_d7 = Y9_GPIO_NUM;
    config.pin_xclk = XCLK_GPIO_NUM;
    config.pin_pclk = PCLK_GPIO_NUM;
    config.pin_vsync = VSYNC_GPIO_NUM;
    config.pin_href = HREF_GPIO_NUM;
    config.pin_sccb_sda = SIOD_GPIO_NUM;
    config.pin_sccb_scl = SIOC_GPIO_NUM;
    config.pin_pwdn = PWDN_GPIO_NUM;
    config.pin_reset = RESET_GPIO_NUM;
    config.xclk_freq_hz = 20000000;
    config.pixel_format = PIXFORMAT_JPEG;
    config.grab_mode = CAMERA_GRAB_LATEST;

    if (psramFound()) {
        ESP_LOGI(TAG, "PSRAM found! Configuring High Resolution.");
        config.frame_size = FRAMESIZE_UXGA; // 1600x1200 by default (or QSXGA for OV5640)
        config.jpeg_quality = 10;           // 0-63 lower means higher quality
        config.fb_count = 2;
        config.fb_location = CAMERA_FB_IN_PSRAM;
    } else {
        ESP_LOGW(TAG, "No PSRAM found. Lowering resolution to SVGA.");
        config.frame_size = FRAMESIZE_SVGA;
        config.jpeg_quality = 12;
        config.fb_count = 1;
        config.fb_location = CAMERA_FB_IN_DRAM;
    }

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Camera init failed with error 0x%x", err);
        return false;
    }

    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
        if (s->id.PID == OV5640_PID) {
            sensor_name = "OV5640";
            // If OV5640 5MP is plugged and PSRAM is available, set QSXGA (2592x1944)
            if (psramFound()) {
                s->set_framesize(s, FRAMESIZE_QSXGA);
                resolution_str = "2592x1944";
            } else {
                resolution_str = "1600x1200";
            }
        } else if (s->id.PID == OV2640_PID) {
            sensor_name = "OV2640";
            s->set_framesize(s, FRAMESIZE_UXGA);
            resolution_str = "1600x1200";
        }

        // Camera tuning for classroom lighting
        s->set_brightness(s, 1);     // -2 to 2
        s->set_contrast(s, 0);       // -2 to 2
        s->set_saturation(s, 0);     // -2 to 2
        s->set_whitebal(s, 1);       // 0 = disable , 1 = enable
        s->set_awb_gain(s, 1);       // 0 = disable , 1 = enable
        s->set_wb_mode(s, 0);        // 0 to 4 - 0: Auto
    }

    ESP_LOGI(TAG, "Camera initialized: %s (%s)", sensor_name, resolution_str);
    return true;
}

camera_fb_t* cameraCapture() {
    // Discard any stale buffer in pipeline
    camera_fb_t* fb = esp_camera_fb_get();
    if (fb) {
        esp_camera_fb_return(fb);
    }
    // Capture fresh frame
    fb = esp_camera_fb_get();
    if (!fb) {
        ESP_LOGE(TAG, "Camera capture failed");
        return nullptr;
    }
    return fb;
}

void cameraRelease(camera_fb_t* fb) {
    if (fb) {
        esp_camera_fb_return(fb);
    }
}

const char* cameraGetSensorName() {
    return sensor_name;
}

const char* cameraGetResolutionStr() {
    return resolution_str;
}
