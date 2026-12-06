// TẤT CẢ chân GPIO của ESP32-S3 ở một chỗ, để không ai dùng trùng chân. Khung: Tùng
// Đổi chân thì sửa ở đây và báo cả nhóm. Đây là đề xuất, phải khớp với dây nối thật.
// Không dùng: GPIO 0, 3, 45, 46 (strapping), 19, 20 (USB), 26-32 (flash/PSRAM),
//             33-37 (PSRAM octal trên bản N8R8/N16R8), 48 hoặc 38 (LED RGB trên board DevKitC-1).
#pragma once

// Khung chung: nút BOOT có sẵn trên board. Giữ 3 giây khi đang chạy = xoá Wi-Fi đã lưu.
// GPIO 0 là chân strapping, chỉ quan trọng lúc bật nguồn; sau khi chạy dùng làm nút bấm được. Không nối gì thêm.
#define PIN_CONFIG_BUTTON 0

// CB-01 (Việt): DHT22
#define PIN_DHT 4

// NC-02 (Việt): radar HLK-LD2410C qua UART1 (256000 baud)
#define PIN_RADAR_RX 18   // nối chân TX của radar
#define PIN_RADAR_TX 17   // nối chân RX của radar

// CB-02 (Tùng): relay quạt
#define PIN_FAN_RELAY 5
#define FAN_RELAY_ACTIVE_LOW false   // true nếu module relay bật khi chân ở mức LOW

// CB-03 (K' Vớn): stepper 28BYJ-48 qua ULN2003 (IN1..IN4)
#define PIN_STEPPER_IN1 6
#define PIN_STEPPER_IN2 7
#define PIN_STEPPER_IN3 8
#define PIN_STEPPER_IN4 9

// NC-01 (Tùng): mic INMP441 (I2S) + vòng LED WS2812
#define PIN_MIC_SCK 12
#define PIN_MIC_WS 11
#define PIN_MIC_SD 10
#define PIN_LED_RING 15
#define LED_RING_COUNT 12            // số LED trên vòng, đổi theo vòng thật
