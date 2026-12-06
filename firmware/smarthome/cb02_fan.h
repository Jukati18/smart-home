// CB-02 (Tùng): relay quạt. Nghe smarthome/cmd/fan, payload "on" | "off"
#pragma once
#include <Arduino.h>

void fanSetup();
void fanLoop();
bool fanOnMessage(const String& topic, const String& payload);  // true nếu tin thuộc CB-02
void fanAllOff();
