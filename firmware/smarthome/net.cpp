// Khung chung (Tùng): Wi-Fi + MQTT. LWT "offline" retained trên smarthome/status/device để NC-06 biết ESP32 mất kết nối.
#include "net.h"

#include <PubSubClient.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>

#include "ca_cert.h"
#include "router.h"
#include "secrets.h"
#include "topics.h"

static const unsigned long RETRY_MS = 5000;   // thử nối lại Wi-Fi/MQTT mỗi 5 giây

static WiFiClientSecure tlsClient;
static PubSubClient mqtt(tlsClient);
static unsigned long lastWifiTry = 0;
static unsigned long lastMqttTry = 0;
static String clientId;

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
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    Serial.printf("[NET] đang nối Wi-Fi \"%s\"\n", WIFI_SSID);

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
    if (WiFi.status() != WL_CONNECTED) {
        if (now - lastWifiTry >= RETRY_MS) {
            lastWifiTry = now;
            Serial.println("[NET] chưa có Wi-Fi, đang chờ...");
            WiFi.reconnect();
        }
        return;
    }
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
