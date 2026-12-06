// Mẫu cấu hình bí mật. Chép thành include/secrets.h rồi điền giá trị thật.
// secrets.h nằm trong .gitignore: KHÔNG commit mật khẩu Wi-Fi/MQTT.
#pragma once

// Wi-Fi KHÔNG điền ở đây: cấu hình bằng điện thoại khi ESP32 phát mạng "SmartHome-Setup-XXXX" (xem firmware/README.md).
// Mật khẩu của mạng cấu hình đó (>= 8 ký tự), để người lạ không tự vào đổi Wi-Fi
#define AP_PASS "doimatkhaunay"

// Lấy từ MQTT_URL trong backend/.env, bỏ "mqtts://" và ":8883"
#define MQTT_HOST "xxxxxxxx.s1.eu.hivemq.cloud"
#define MQTT_PORT 8883
#define MQTT_USER "ten_user"
#define MQTT_PASS "mat_khau"

// Bỏ comment để TẠM bỏ kiểm tra chứng chỉ TLS khi thử (không dùng khi demo)
// #define MQTT_TLS_INSECURE
