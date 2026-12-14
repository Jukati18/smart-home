// Tên topic MQTT, chép ĐÚNG backend/src/config.js. Đổi topic phải sửa cả hai nơi và báo cả nhóm.
#pragma once

#define TOPIC_ENV "smarthome/sensor/env"                // CB-01: ESP32 -> backend {"temperature","humidity"}
#define TOPIC_MOTION "smarthome/sensor/motion"          // NC-02: ESP32 -> backend {"present","distance"}
#define TOPIC_FAN "smarthome/cmd/fan"                   // CB-02: backend -> ESP32 "on" | "off"
#define TOPIC_CURTAIN "smarthome/cmd/curtain"           // CB-03: backend -> ESP32 {"cmdId","percent"} | {"cmdId","action":"jog","steps"} | {"cmdId","action":"set_zero"}
#define TOPIC_CURTAIN_STATUS "smarthome/status/curtain" // CB-03: ESP32 -> backend, retained {"percent","moving","needsCalibration","cmdId"}
#define TOPIC_DEVICE_STATUS "smarthome/status/device"   // NC-06: LWT, retained "online" | "offline"
#define TOPIC_LIGHT_STATUS "smarthome/status/light"     // NC-01: ESP32 -> backend, retained {"on","color","by"}
#define TOPIC_ALL_OFF "smarthome/cmd/all-off"           // NC-02: backend -> ESP32 "off": tắt quạt, LED, đóng rèm
