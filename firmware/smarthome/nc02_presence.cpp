// NC-02 (Việt): đọc radar HLK-LD2410C qua UART1 (256000 baud) và gửi trạng thái hiện diện lên backend.
// Payload gửi lên smarthome/sensor/motion: {"present": true, "distance": 120}
#include "nc02_presence.h"

#include <Arduino.h>
#include <ArduinoJson.h>
#include <ld2410.h>

#include "net.h"
#include "pins.h"
#include "topics.h"

static const unsigned long PUBLISH_INTERVAL_MS = 5000;
static ld2410 radar;
static unsigned long lastPublish = 0;
static int lastSentPresent = -1;   // -1 = chưa gửi lần nào

void presenceSetup() {
    Serial1.begin(256000, SERIAL_8N1, PIN_RADAR_RX, PIN_RADAR_TX);
    if (radar.begin(Serial1)) {
        Serial.printf("[NC-02] radar LD2410C sẵn sàng (RX=%d, TX=%d)\n", PIN_RADAR_RX, PIN_RADAR_TX);
    } else {
        Serial.println("[NC-02] chưa thấy phản hồi từ radar LD2410C (kiểm tra dây TX/RX đấu chéo và nguồn 5V)");
    }
}

void presenceLoop() {
    radar.read();
    if (!radar.isConnected() || !netConnected()) return;

    bool present = radar.presenceDetected();
    unsigned long now = millis();
    bool stateChanged = (lastSentPresent != (present ? 1 : 0));
    if (!stateChanged && (now - lastPublish < PUBLISH_INTERVAL_MS)) return;

    int distance = 0;
    if (radar.movingTargetDetected()) {
        distance = radar.movingTargetDistance();
    } else if (radar.stationaryTargetDetected()) {
        distance = radar.stationaryTargetDistance();
    }

    JsonDocument doc;
    doc["present"] = present;
    doc["distance"] = distance;

    String out;
    serializeJson(doc, out);
    if (netPublish(TOPIC_MOTION, out)) {
        lastPublish = now;
        lastSentPresent = present ? 1 : 0;
        Serial.printf("[NC-02] motion -> %s\n", out.c_str());
    }
}
