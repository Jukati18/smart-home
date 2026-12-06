// Mẫu cấu hình bí mật. Chép thành include/secrets.h rồi điền giá trị thật.
// secrets.h nằm trong .gitignore: KHÔNG commit mật khẩu Wi-Fi/MQTT.
#pragma once

#define WIFI_SSID "ten_wifi"
#define WIFI_PASS "mat_khau_wifi"

// Lấy từ MQTT_URL trong backend/.env, bỏ "mqtts://" và ":8883"
#define MQTT_HOST "xxxxxxxx.s1.eu.hivemq.cloud"
#define MQTT_PORT 8883
#define MQTT_USER "ten_user"
#define MQTT_PASS "mat_khau"

// Bỏ comment để TẠM bỏ kiểm tra chứng chỉ TLS khi thử (không dùng khi demo)
// #define MQTT_TLS_INSECURE
