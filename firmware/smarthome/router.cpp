// Khung chung (Tùng): nhận mọi tin MQTT rồi gọi đúng hàm xử lý của từng module.
// smarthome/cmd/all-off: MỌI thiết bị tự tắt phần của mình (quạt, LED, rèm).
#include "router.h"

#include "cb02_fan.h"
#include "cb03_curtain.h"
#include "nc01_voice.h"
#include "topics.h"

void routeMessage(const String& topic, const String& payload) {
    if (topic == TOPIC_ALL_OFF) {
        if (payload != "off") {
            Serial.printf("[ROUTER] bỏ qua all-off payload lạ: %s\n", payload.c_str());
            return;
        }
        Serial.println("[ROUTER] all-off: tắt tất cả thiết bị");
        fanAllOff();      // CB-02 Tùng
        voiceAllOff();    // NC-01 Tùng: tắt vòng LED
        curtainAllOff();  // CB-03 K' Vớn
        return;
    }
    if (fanOnMessage(topic, payload)) return;
    if (curtainOnMessage(topic, payload)) return;
    Serial.printf("[ROUTER] không module nào nhận topic %s\n", topic.c_str());
}
