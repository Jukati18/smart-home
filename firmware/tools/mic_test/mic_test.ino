// NC-01 (Tùng): sketch THỬ phần cứng (Bước 1 trong plan NC-01), KHÔNG phải firmware chính.
// Kiểm tra mic INMP441 (I2S, driver i2s_std của core 3.x trở lên) và vòng LED WS2812 trước khi viết code nhận lệnh.
// Cách dùng: mở file này bằng Arduino IDE, board "ESP32S3 Dev Module", nạp, rồi mở Serial Plotter (115200).
// Lệnh gõ trong Serial Monitor:  l = chạy lại thử LED,  m = đo mức âm 5 giây (ghi số vào checklist),  p = bật/tắt in đồ thị.
#include <Arduino.h>
#include <Adafruit_NeoPixel.h>

#include "driver/i2s_std.h"

// Chân: phải khớp firmware/smarthome/pins.h (không include được file ngoài thư mục sketch trong Arduino IDE)
#define PIN_MIC_SCK 12
#define PIN_MIC_WS 11
#define PIN_MIC_SD 10
#define PIN_LED_RING 15
#define LED_RING_COUNT 12

#define SAMPLE_RATE 16000
#define SLICE_SAMPLES 4000   // 250 ms, đúng độ dài một lát trong plan (VAD + suy luận)
// INMP441 gửi 24 bit nằm ở phần cao của khung 32 bit. Dịch 14 bit = giữ 18 bit cao rồi kẹp về int16,
// tức có thêm khoảng 4 lần (≈ +12 dB) độ lợi vì mic này khá nhỏ tiếng.
// Firmware chính và công cụ thu âm phải dùng ĐÚNG số này, nếu không dữ liệu train lệch âm lượng.
#define MIC_SHIFT 14
#define VAD_K 3.0f           // giống plan: có tiếng khi rms > K · mức ồn nền (≈ +10 dB)

static i2s_chan_handle_t rx;
static Adafruit_NeoPixel ring(LED_RING_COUNT, PIN_LED_RING, NEO_GRB + NEO_KHZ800);

static int32_t raw[512];
static bool plotOn = true;

// Thống kê cho lệnh "m"
static bool measuring = false;
static uint32_t measureEnd = 0;
static float measureSum = 0, measureMax = 0;
static int measureCount = 0;

static void micSetup() {
    i2s_chan_config_t chanCfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chanCfg.dma_desc_num = 4;
    chanCfg.dma_frame_num = 512;
    ESP_ERROR_CHECK(i2s_new_channel(&chanCfg, nullptr, &rx));   // chỉ RX: không có loa

    i2s_std_config_t stdCfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,   // INMP441 không cần MCLK
            .bclk = (gpio_num_t)PIN_MIC_SCK,
            .ws = (gpio_num_t)PIN_MIC_WS,
            .dout = I2S_GPIO_UNUSED,
            .din = (gpio_num_t)PIN_MIC_SD,
            .invert_flags = { .mclk_inv = false, .bclk_inv = false, .ws_inv = false },
        },
    };
    stdCfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;   // chân L/R của INMP441 nối GND -> kênh trái
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx, &stdCfg));
    ESP_ERROR_CHECK(i2s_channel_enable(rx));
}

static void ledTest() {
    // Bảng màu giống plan (mục Hành vi LED): trắng ấm, đỏ, xanh lá, xanh dương, tím, vàng
    const uint32_t palette[] = {
        ring.Color(255, 180, 107), ring.Color(255, 0, 0), ring.Color(0, 255, 0),
        ring.Color(0, 0, 255), ring.Color(160, 0, 255), ring.Color(255, 200, 0),
    };
    Serial.println("[TEST] LED: chạy 6 màu, mỗi màu 0,6 s. Nếu màu sai/nhấp nháy -> xem mục mức logic 3,3 V trong plan");
    for (uint32_t c : palette) {
        ring.fill(c);
        ring.show();
        delay(600);   // chỉ là sketch thử, chặn vài giây không sao
    }
    // Từng LED một: phát hiện LED chết hoặc sai LED_RING_COUNT
    ring.clear();
    for (int i = 0; i < LED_RING_COUNT; i++) {
        ring.setPixelColor(i, ring.Color(0, 80, 0));
        ring.show();
        delay(80);
    }
    delay(300);
    ring.clear();
    ring.show();
    Serial.println("[TEST] LED: xong (tất cả LED phải lần lượt sáng xanh rồi tắt)");
}

static void handleSerial() {
    while (Serial.available()) {
        char c = Serial.read();
        if (c == 'l') ledTest();
        if (c == 'p') plotOn = !plotOn;
        if (c == 'm') {
            measuring = true;
            measureEnd = millis() + 5000;
            measureSum = measureMax = 0;
            measureCount = 0;
            Serial.println("[TEST] đo mức âm trong 5 giây...");
        }
    }
}

void setup() {
    Serial.begin(115200);
    delay(1500);   // chờ USB CDC để không mất dòng đầu
    Serial.println("\n[TEST] NC-01 mic_test: INMP441 + WS2812");

    ring.begin();
    ring.setBrightness(60);   // giống firmware chính, dòng tiêu thụ ≤ khoảng 170 mA
    ring.clear();
    ring.show();

    micSetup();
    ledTest();
    Serial.println("[TEST] mở Serial Plotter. Gõ l (LED), m (đo 5 s), p (bật/tắt đồ thị)");
}

void loop() {
    handleSerial();

    // Đọc đủ một lát 250 ms, tính RMS và đỉnh sau khi bỏ thành phần DC
    static float dcPrev = 0, outPrev = 0;   // bộ lọc thông cao bậc 1 (giống firmware chính)
    static float noise = 0;                  // mức ồn nền, cập nhật giống VAD trong plan
    double sumSq = 0;
    int32_t peak = 0;
    int got = 0;
    bool allSame = true;
    int32_t first = 0;

    while (got < SLICE_SAMPLES) {
        size_t bytes = 0;
        size_t want = min((size_t)(SLICE_SAMPLES - got), sizeof(raw) / sizeof(raw[0])) * sizeof(int32_t);
        if (i2s_channel_read(rx, raw, want, &bytes, 1000) != ESP_OK || bytes == 0) {
            Serial.println("[TEST] LỖI: không đọc được I2S trong 1 s -> kiểm tra dây SCK/WS");
            return;
        }
        int n = bytes / sizeof(int32_t);
        for (int i = 0; i < n; i++) {
            if (got == 0 && i == 0) first = raw[0];
            if (raw[i] != first) allSame = false;

            int32_t s = raw[i] >> MIC_SHIFT;
            s = constrain(s, -32768, 32767);
            // y[n] = x[n] - x[n-1] + 0,995·y[n-1]: chặn tần số ~13 Hz trở xuống (DC của mic)
            float y = (float)s - dcPrev + 0.995f * outPrev;
            dcPrev = (float)s;
            outPrev = y;

            sumSq += (double)y * y;
            int32_t a = abs((int32_t)y);
            if (a > peak) peak = a;
        }
        got += n;
    }

    if (allSame) {
        Serial.printf("[TEST] CẢNH BÁO: mic trả toàn giá trị %ld -> kiểm tra dây SD, nguồn 3V3, chân L/R nối GND\n",
                      (long)first);
        return;
    }

    float rms = sqrt(sumSq / SLICE_SAMPLES);
    if (noise == 0) noise = rms;                                // lát đầu tiên làm mức nền ban đầu
    bool voice = rms > VAD_K * noise;
    if (!voice) noise = 0.95f * noise + 0.05f * rms;            // chỉ học mức nền khi im lặng

    if (plotOn) {
        // Định dạng "tên:giá trị" để Serial Plotter vẽ thành các đường riêng
        Serial.printf("rms:%.0f noise:%.0f nguong:%.0f peak:%ld voice:%d\n",
                      rms, noise, VAD_K * noise, (long)peak, voice ? (int)(VAD_K * noise) : 0);
    }

    if (measuring) {
        measureSum += rms;
        measureCount++;
        if (rms > measureMax) measureMax = rms;
        if ((int32_t)(millis() - measureEnd) >= 0) {
            measuring = false;
            Serial.printf("[TEST] KẾT QUẢ 5 s: rms trung bình %.0f, rms lớn nhất %.0f, mức nền %.0f (%d lát)\n",
                          measureSum / measureCount, measureMax, noise, measureCount);
        }
    }
}
