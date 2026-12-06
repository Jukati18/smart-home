// Khung chung (Tùng): Wi-Fi + MQTT qua TLS tới HiveMQ Cloud, tự nối lại, không chặn loop()
#pragma once
#include <Arduino.h>

void netSetup();
void netLoop();
bool netConnected();
// Mọi module gửi tin qua hàm này, không tự giữ client MQTT
bool netPublish(const char* topic, const String& payload, bool retained = false);
