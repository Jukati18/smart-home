// Khung chung (Tùng): Wi-Fi + MQTT. LWT "offline" retained trên smarthome/status/device để NC-06 biết ESP32 mất kết nối.
// Wi-Fi cấu hình bằng điện thoại qua WiFiManager (không ghi cứng trong code):
//   - chưa lưu Wi-Fi, hoặc mất Wi-Fi quá WIFI_FAIL_MS -> phát mạng "SmartHome-Setup-XXXX" (mật khẩu AP_PASS),
//     điện thoại vào mạng đó, trang 192.168.4.1 hiện ra để chọn Wi-Fi;
//   - giữ nút BOOT 3 giây khi đang chạy -> xoá Wi-Fi đã lưu rồi khởi động lại để cấu hình lại.
// Chế độ KHÔNG chặn: trong lúc chờ cấu hình, loop() và các module vẫn chạy bình thường.
#include "net.h"

#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WiFiManager.h>

#include "ca_cert.h"
#include "pins.h"
#include "router.h"
#include "secrets.h"
#include "topics.h"

#ifndef AP_PASS
#error "Thiếu AP_PASS trong secrets.h (mật khẩu mạng cấu hình Wi-Fi, >= 8 ký tự). Xem secrets.example.h"
#endif
static_assert(sizeof(AP_PASS) - 1 >= 8, "AP_PASS phải có ít nhất 8 ký tự (yêu cầu của WPA2)");

static const unsigned long RETRY_MS = 5000;           // thử nối lại Wi-Fi/MQTT mỗi 5 giây
static const unsigned long WIFI_FAIL_MS = 90000;      // mất Wi-Fi quá 90 giây mới mở trang cấu hình
static const unsigned int PORTAL_TIMEOUT_S = 180;     // trang cấu hình mở tối đa 3 phút rồi thử lại Wi-Fi đã lưu
static const unsigned long RESET_HOLD_MS = 3000;      // giữ nút BOOT 3 giây để xoá Wi-Fi

static WiFiManager wm;
static WiFiClientSecure tlsClient;
static PubSubClient mqtt(tlsClient);
static unsigned long lastWifiTry = 0;
static unsigned long lastMqttTry = 0;
static unsigned long wifiLostAt = 0;    // 0 = đang có Wi-Fi
static unsigned long buttonDownAt = 0;  // 0 = nút đang nhả
static bool portalActive = false;
static String clientId;
static String apName;

static void startPortal(const char* reason) {
    Serial.printf("[NET] %s -> mở trang cấu hình: vào Wi-Fi \"%s\" rồi mở 192.168.4.1\n", reason, apName.c_str());
    wm.startConfigPortal(apName.c_str(), AP_PASS);   // không chặn: trả về ngay, xử lý trong wm.process()
    portalActive = true;
}

static void beginSavedWifi() {
    Serial.printf("[NET] đang nối Wi-Fi đã lưu \"%s\"\n", wm.getWiFiSSID().c_str());
    WiFi.begin();   // không truyền tên/mật khẩu: dùng Wi-Fi đã lưu trong chip
    wifiLostAt = millis();
}

// Giữ nút BOOT >= 3 giây: xoá Wi-Fi đã lưu rồi khởi động lại (lần khởi động sau sẽ mở trang cấu hình)
static void checkResetButton(unsigned long now) {
    if (digitalRead(PIN_CONFIG_BUTTON) != LOW) {
        buttonDownAt = 0;
        return;
    }
    if (buttonDownAt == 0) buttonDownAt = now;
    if (now - buttonDownAt < RESET_HOLD_MS) return;
    Serial.println("[NET] giữ nút BOOT 3 giây: xoá Wi-Fi đã lưu, khởi động lại");
    wm.resetSettings();
    ESP.restart();
}

// Trả true nếu đang có Wi-Fi
static bool handleWifi(unsigned long now) {
    if (portalActive) {
        if (wm.process()) {   // người dùng đã lưu Wi-Fi và nối được
            portalActive = false;
            Serial.printf("[NET] đã nối Wi-Fi \"%s\"\n", WiFi.SSID().c_str());
        } else if (!wm.getConfigPortalActive()) {   // hết PORTAL_TIMEOUT_S mà không ai cấu hình
            portalActive = false;
            if (wm.getWiFiIsSaved()) beginSavedWifi();
            else startPortal("chưa có Wi-Fi đã lưu");
        }
    }
    if (WiFi.status() == WL_CONNECTED) {
        wifiLostAt = 0;
        return true;
    }
    if (portalActive) return false;
    if (wifiLostAt == 0) wifiLostAt = now;
    if (now - wifiLostAt >= WIFI_FAIL_MS) {
        startPortal("mất Wi-Fi quá 90 giây");
    } else if (now - lastWifiTry >= RETRY_MS) {
        lastWifiTry = now;
        WiFi.reconnect();
    }
    return false;
}

static void connectMqtt() {
    Serial.printf("[NET] kết nối MQTT %s:%d ...\n", MQTT_HOST, MQTT_PORT);
    // connect(clientId, user, pass, willTopic, willQos, willRetain, willMessage)
    if (!mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, TOPIC_DEVICE_STATUS, 1, true, "offline")) {
        Serial.printf("[NET] MQTT lỗi, state=%d, thử lại sau %lus\n", mqtt.state(), RETRY_MS / 1000);
        return;
    }
    Serial.println("[NET] MQTT đã kết nối");
    mqtt.publish(TOPIC_DEVICE_STATUS, "online", true);
    mqtt.subscribe(TOPIC_FAN);
    mqtt.subscribe(TOPIC_CURTAIN);
    mqtt.subscribe(TOPIC_ALL_OFF);
}

static void onMqttMessage(char* topic, byte* payload, unsigned int length) {
    String text;
    text.reserve(length);
    for (unsigned int i = 0; i < length; i++) text += (char)payload[i];
    routeMessage(String(topic), text);
}

void netSetup() {
    pinMode(PIN_CONFIG_BUTTON, INPUT_PULLUP);
    apName = "SmartHome-Setup-" + String((uint32_t)ESP.getEfuseMac() & 0xFFFF, HEX);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    wm.setConfigPortalBlocking(false);
    wm.setConfigPortalTimeout(PORTAL_TIMEOUT_S);
    wm.setConnectTimeout(20);   // sau khi lưu trên trang cấu hình, chờ tối đa 20 giây để nối
    if (wm.getWiFiIsSaved()) beginSavedWifi();
    else startPortal("chưa có Wi-Fi đã lưu");

#ifdef MQTT_TLS_INSECURE
    tlsClient.setInsecure();   // CHỈ để thử, không kiểm tra chứng chỉ broker
    Serial.println("[NET] CẢNH BÁO: đang bỏ qua kiểm tra chứng chỉ TLS");
#else
    tlsClient.setCACert(MQTT_CA_CERT);
#endif
    clientId = "smarthome-esp32-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setCallback(onMqttMessage);
    mqtt.setBufferSize(512);
    mqtt.setKeepAlive(30);
}

void netLoop() {
    unsigned long now = millis();
    checkResetButton(now);
    if (!handleWifi(now)) return;
    if (!mqtt.connected()) {
        if (now - lastMqttTry >= RETRY_MS) {
            lastMqttTry = now;
            connectMqtt();
        }
        return;
    }
    mqtt.loop();
}

bool netConnected() {
    return mqtt.connected();
}

bool netPublish(const char* topic, const String& payload, bool retained) {
    if (!mqtt.connected()) return false;
    return mqtt.publish(topic, payload.c_str(), retained);
}
