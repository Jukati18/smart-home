// Chương trình duy nhất nạp lên ESP32-S3 của nhóm (mở file này bằng Arduino IDE). Khung: Tùng.
// Mỗi người chỉ thêm/sửa dòng gọi module của mình; logic nằm trong file riêng của từng mã chức năng.
// Quy tắc: không dùng delay() dài trong loop(), hẹn giờ bằng millis() (xem AGENTS.md mục 6.7).
#include <Arduino.h>

#include "cb01_env.h"
#include "cb02_fan.h"
#include "cb03_curtain.h"
#include "net.h"
#include "nc01_voice.h"
#include "nc02_presence.h"

void setup() {
    Serial.begin(115200);
    Serial.println("\n[MAIN] SmartHome nhóm 9 khởi động");

    // Đưa thiết bị về trạng thái an toàn TRƯỚC khi nối mạng (relay tắt, LED tắt)
    fanSetup();        // CB-02 Tùng
    voiceSetup();      // NC-01 Tùng
    curtainSetup();    // CB-03 K' Vớn
    envSetup();        // CB-01 Việt
    presenceSetup();   // NC-02 Việt

    netSetup();        // khung chung: Wi-Fi + MQTT
}

void loop() {
    netLoop();
    envLoop();
    presenceLoop();
    fanLoop();
    curtainLoop();
    // NC-01 chạy trong FreeRTOS task riêng (nc01_voice.cpp), không gọi ở đây
}
