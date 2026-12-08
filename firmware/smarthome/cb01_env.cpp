// CB-01 (Việt): đọc DHT22 và gửi nhiệt độ, độ ẩm lên backend mỗi 5 giây.
// Payload gửi lên smarthome/sensor/env: {"temperature": 28.5, "humidity": 65.2}
#include "cb01_env.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <DHT.h>

#include "net.h"
#include "pins.h"
#include "topics.h"

static const unsigned long INTERVAL_MS = 5000;   // DHT22 đọc tối đa 1 lần / 2 giây; nhóm chọn 5 giây
static DHT dht(PIN_DHT, DHT22);
static unsigned long lastRead = 0;

void envSetup() {
    dht.begin();
    Serial.printf("[CB-01] DHT22 sẵn sàng tại GPIO %d\n", PIN_DHT);
}

void envLoop() {
    unsigned long now = millis();
    if (now - lastRead < INTERVAL_MS) return;
    lastRead = now;

    if (!netConnected()) return;

    float temperature = dht.readTemperature();
    float humidity = dht.readHumidity();
    if (isnan(temperature) || isnan(humidity)) {
        Serial.println("[CB-01] đọc DHT22 lỗi (NaN), bỏ qua lượt này");
        return;
    }

    JsonDocument doc;
    doc["temperature"] = roundf(temperature * 10.0f) / 10.0f;
    doc["humidity"] = roundf(humidity * 10.0f) / 10.0f;

    String out;
    serializeJson(doc, out);
    if (netPublish(TOPIC_ENV, out)) {
        Serial.printf("[CB-01] env -> %s\n", out.c_str());
    }
}
