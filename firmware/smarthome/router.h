// Khung chung (Tùng): chuyển tin MQTT tới đúng module
#pragma once
#include <Arduino.h>

void routeMessage(const String& topic, const String& payload);
