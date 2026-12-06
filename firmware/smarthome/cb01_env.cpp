// CB-01 (Việt): đọc DHT22 và gửi nhiệt độ, độ ẩm lên backend.
// Khung do Tùng tạo sẵn; Việt điền phần TODO.
#include "cb01_env.h"

#include <Arduino.h>

#include "net.h"
#include "pins.h"
#include "topics.h"

static const unsigned long INTERVAL_MS = 5000;   // DHT22 đọc tối đa 1 lần / 2 giây; nhóm chọn 5 giây
static unsigned long lastRead = 0;

void envSetup() {
    // TODO CB-01 (Việt): khởi tạo DHT22 ở PIN_DHT (thư viện "DHT sensor library", DHT dht(PIN_DHT, DHT22))
}

void envLoop() {
    if (millis() - lastRead < INTERVAL_MS) return;
    lastRead = millis();
    // TODO CB-01 (Việt): đọc nhiệt độ, độ ẩm; bỏ qua nếu isnan();
    //   gửi netPublish(TOPIC_ENV, "{\"temperature\":28.5,\"humidity\":65.2}") (dùng ArduinoJson)
}
