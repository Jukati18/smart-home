// CB-03 (K' Vớn): điều khiển rèm theo lệnh smarthome/cmd/curtain và báo trạng thái retained.
// Khung do Tùng tạo sẵn; K' Vớn chép firmware rèm đã có (AccelStepper non-blocking, lưu NVS) vào đây.
// Giao thức phải khớp backend/src/features/CB-03_rem và backend/tools/fake-curtain.js:
//   lệnh:      {"cmdId","percent":0..100} | {"cmdId","action":"jog","steps"} | {"cmdId","action":"set_zero"}
//   trạng thái: TOPIC_CURTAIN_STATUS, retained {"percent","moving","needsCalibration","cmdId"}
#include "cb03_curtain.h"

#include "net.h"
#include "pins.h"
#include "topics.h"

void curtainSetup() {
    // TODO CB-03 (K' Vớn): khởi tạo AccelStepper với PIN_STEPPER_IN1..IN4, đọc vị trí đã lưu trong NVS
}

void curtainLoop() {
    // TODO CB-03 (K' Vớn): stepper.run(); khi chạy xong thì publish trạng thái (retained)
}

bool curtainOnMessage(const String& topic, const String& payload) {
    if (topic != TOPIC_CURTAIN) return false;
    // TODO CB-03 (K' Vớn): parse JSON (ArduinoJson), chống trùng cmdId, xử lý percent / jog / set_zero
    Serial.printf("[CB-03] nhận lệnh (chưa xử lý): %s\n", payload.c_str());
    return true;
}

void curtainAllOff() {
    // TODO CB-03 (K' Vớn): đóng rèm về 0% (bỏ qua nếu needsCalibration hoặc đã ở 0%), giống fake-curtain.js
}
