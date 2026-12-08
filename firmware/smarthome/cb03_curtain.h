// CB-03 (K' Vớn): rèm cuộn, stepper 28BYJ-48 + ULN2003
#pragma once
#include <Arduino.h>

void curtainSetup();
void curtainLoop();
bool curtainOnMessage(const String& topic, const String& payload);  // true nếu tin thuộc CB-03
void curtainAllOff();   // all-off: đóng rèm về 0%
bool curtainIsMoving(); // trạng thái motor đang chạy (để NC-01 tạm dừng suy luận nếu cần)
