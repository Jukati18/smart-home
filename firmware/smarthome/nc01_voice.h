// NC-01 (Tùng): giọng nói offline (INMP441 + model trên chip) điều khiển vòng LED WS2812
#pragma once
#include <Arduino.h>

void voiceSetup();   // khởi tạo LED và tạo FreeRTOS task nghe lệnh
void voiceLoop();    // publish trạng thái đèn lên MQTT từ loop() khi có mạng
void voiceAllOff();  // tắt vòng LED (lệnh all-off)
