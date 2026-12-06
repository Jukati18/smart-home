// NC-02 (Việt): đọc radar HLK-LD2410C qua UART1 và gửi trạng thái hiện diện lên backend.
// Khung do Tùng tạo sẵn; Việt điền phần TODO.
#include "nc02_presence.h"

#include <Arduino.h>

#include "net.h"
#include "pins.h"
#include "topics.h"

void presenceSetup() {
    // TODO NC-02 (Việt): Serial1.begin(256000, SERIAL_8N1, PIN_RADAR_RX, PIN_RADAR_TX); radar.begin(Serial1)
    //   (thư viện "ld2410" của ncmreynolds)
}

void presenceLoop() {
    // TODO NC-02 (Việt): radar.read(); khi trạng thái đổi (hoặc định kỳ, thống nhất với backend) thì
    //   netPublish(TOPIC_MOTION, "{\"present\":true,\"distance\":120}")  (distance tính bằng cm, không bắt buộc)
}
