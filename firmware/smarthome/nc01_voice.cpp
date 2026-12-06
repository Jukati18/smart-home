// NC-01 (Tùng): nhận lệnh giọng nói NGAY TRÊN CHIP (không qua backend), điều khiển vòng LED WS2812.
// Thu âm + chạy model mất hàng trăm ms nên chạy trong FreeRTOS task riêng, không làm rớt MQTT ở loop().
#include "nc01_voice.h"

#include <Adafruit_NeoPixel.h>

#include "pins.h"

static Adafruit_NeoPixel ring(LED_RING_COUNT, PIN_LED_RING, NEO_GRB + NEO_KHZ800);
static SemaphoreHandle_t ringLock;   // LED được gọi từ cả task giọng nói và router (all-off)

static void setRing(uint32_t color) {
    xSemaphoreTake(ringLock, portMAX_DELAY);
    ring.fill(color);
    ring.show();
    xSemaphoreGive(ringLock);
}

static void voiceTask(void*) {
    for (;;) {
        // TODO NC-01 (Tùng): đọc I2S từ INMP441 (PIN_MIC_SCK/WS/SD), chạy model Edge Impulse (thư viện đặt trong lib/),
        //   độ tin cậy > 0.8 thì: "bật đèn" -> setRing(màu), "tắt đèn" -> setRing(0), "đổi màu" -> màu kế tiếp;
        //   chờ ~1 giây giữa 2 lệnh để không kích hoạt lặp.
        vTaskDelay(pdMS_TO_TICKS(100));
    }
}

void voiceSetup() {
    ringLock = xSemaphoreCreateMutex();
    ring.begin();
    ring.setBrightness(60);
    setRing(0);   // khởi động tắt LED
    xTaskCreatePinnedToCore(voiceTask, "nc01_voice", 8192, nullptr, 1, nullptr, 1);
    Serial.println("[NC-01] vòng LED sẵn sàng (chưa có model giọng nói)");
}

void voiceAllOff() {
    setRing(0);
    Serial.println("[NC-01] tắt vòng LED");
}
