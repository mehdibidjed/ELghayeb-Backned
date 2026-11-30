#include "camera.h"
#include "config.h"
#include "esp_log.h"

static const char* TAG = "CAMERA";
static const char* sensor_name = "OV2640 2MP";
static const char* resolution_str = "640x480";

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
    config.xclk_freq_hz = 20000000; // Standard 20MHz XCLK
    config.pixel_format = PIXFORMAT_JPEG;
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 14; // Sweet spot for 25 FPS at VGA 640x480
    config.fb_count = 2;
    config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;

    if (psramFound()) {
        config.fb_location = CAMERA_FB_IN_PSRAM;
        ESP_LOGI(TAG, "PSRAM found! Using 2 frame buffers in PSRAM.");
    } else {
        config.fb_location = CAMERA_FB_IN_DRAM;
        config.fb_count = 1;
        config.frame_size = FRAMESIZE_QVGA;
        ESP_LOGW(TAG, "No PSRAM found. Using 1 buffer in DRAM.");
    }

    esp_err_t err = esp_camera_init(&config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Camera init failed with error 0x%x", err);
        return false;
    }

    sensor_t* s = esp_camera_sensor_get();
    if (s != nullptr) {
        if (s->id.PID == OV5640_PID) {
            sensor_name = "OV5640 5MP";
        } else {
            sensor_name = "OV2640 2MP";
        }
        s->set_framesize(s, FRAMESIZE_VGA);
        resolution_str = "640x480";
        s->set_quality(s, 14);
        s->set_gainceiling(s, GAINCEILING_8X); // Avoid slow shutter drop
        s->set_brightness(s, 1);
        s->set_contrast(s, 0);
        s->set_saturation(s, 0);
        s->set_whitebal(s, 1);
        s->set_awb_gain(s, 1);
        s->set_wb_mode(s, 0);
        // NO dangerous s->set_reg clock hacks to keep DMA rock solid!
    }

    ESP_LOGI(TAG, "Camera initialized: %s (%s)", sensor_name, resolution_str);
    return true;
}

camera_fb_t* cameraCapture() {
    camera_fb_t* fb = esp_camera_fb_get();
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
