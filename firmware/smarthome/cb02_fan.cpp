// CB-02 (Tùng): bật/tắt quạt mini 5V qua relay. Lệnh từ backend (web, chatbot) qua smarthome/cmd/fan.
// Khởi động luôn TẮT: backend không gửi lại lệnh cũ (không retained), nên sau khi reset quạt tắt cho an toàn.
#include "cb02_fan.h"

#include "pins.h"
#include "topics.h"

static bool fanOn = false;

static void applyFan(bool on) {
    fanOn = on;
    bool level = FAN_RELAY_ACTIVE_LOW ? !on : on;
    digitalWrite(PIN_FAN_RELAY, level ? HIGH : LOW);
    Serial.printf("[CB-02] quạt %s\n", on ? "BẬT" : "TẮT");
}

void fanSetup() {
    pinMode(PIN_FAN_RELAY, OUTPUT);
    applyFan(false);
}

void fanLoop() {}

bool fanOnMessage(const String& topic, const String& payload) {
    if (topic != TOPIC_FAN) return false;
    if (payload == "on") applyFan(true);
    else if (payload == "off") applyFan(false);
    else Serial.printf("[CB-02] bỏ qua payload lạ: %s\n", payload.c_str());
    return true;
}

void fanAllOff() {
    applyFan(false);
}
