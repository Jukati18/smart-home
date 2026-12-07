// NC-01 (Tùng): công cụ THU ÂM dữ liệu train (Bước 2 trong plan NC-01), KHÔNG phải firmware chính.
// Thu bằng chính mic INMP441 để dữ liệu train khớp với mic lúc chạy thật. Laptop điều khiển bằng
// firmware/tools/nc01_train/record.py, không cần gõ tay.
//
// Nạp: Arduino IDE, board "ESP32S3 Dev Module", core 4.0.0. Nên cắm vào cổng USB gốc (cổng ghi "USB") và chọn
// Tools -> USB CDC On Boot: Enabled; khi đó baud không có ý nghĩa và truyền rất nhanh. Cổng UART/COM thì 921600 baud.
//
// Giao thức Serial (laptop -> ESP32 là 1 ký tự; ESP32 -> laptop là khung nhị phân, số nguyên little-endian):
//   'p'  -> 1 dòng chữ: "READY nc01-recorder v1 sr=16000 shift=14 clip_ms=2000"
//   'r'  -> thu CLIP_MS rồi gửi: "SND1" + uint32 số mẫu + int16[số mẫu] + uint32 tổng các byte dữ liệu
//   'c'  -> gửi liên tục các khối: "BLK1" + uint16 số mẫu + int16[số mẫu] + uint32 tổng các byte, tới khi nhận 's'
//   's'  -> dừng chế độ liên tục
// Vòng LED: đỏ = đang thu (người đứng xa 2 m cũng thấy), chớp xanh lá = xong, xanh dương mờ = đang gửi liên tục.
#include <Arduino.h>
#include <Adafruit_NeoPixel.h>

#include "driver/i2s_std.h"

// Chân: phải khớp firmware/smarthome/pins.h
#define PIN_MIC_SCK 12
#define PIN_MIC_WS 11
#define PIN_MIC_SD 10
#define PIN_LED_RING 15
#define LED_RING_COUNT 12

#define SAMPLE_RATE 16000
#define CLIP_MS 2000                                // thu 2 s; dataset.py cắt cửa sổ 1 s và dịch ±250 ms trong khoảng này
#define CLIP_SAMPLES (SAMPLE_RATE * CLIP_MS / 1000)
#define CHUNK 512
// Chuyển mẫu PHẢI giống hệt mic_test.ino và firmware chính (plan mục 2.1): dịch 14 bit, kẹp int16, lọc DC bậc 1
#define MIC_SHIFT 14
#define DC_ALPHA 0.995f

enum Mode { IDLE, RECORDING, STREAMING };

static i2s_chan_handle_t rx;
static Adafruit_NeoPixel ring(LED_RING_COUNT, PIN_LED_RING, NEO_GRB + NEO_KHZ800);
static int32_t raw[CHUNK];
static int16_t chunk[CHUNK];
static int16_t* clip;                               // 64 KB, cấp trong PSRAM (board N16R8)
static int clipLen = 0;
static Mode mode = IDLE;
static float dcPrev = 0, outPrev = 0;

static void micSetup() {
    i2s_chan_config_t chanCfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chanCfg.dma_desc_num = 8;                       // 8 x 512 mẫu = 256 ms đệm khi Serial đang bận gửi
    chanCfg.dma_frame_num = CHUNK;
    ESP_ERROR_CHECK(i2s_new_channel(&chanCfg, nullptr, &rx));

    i2s_std_config_t stdCfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = (gpio_num_t)PIN_MIC_SCK,
            .ws = (gpio_num_t)PIN_MIC_WS,
            .dout = I2S_GPIO_UNUSED,
            .din = (gpio_num_t)PIN_MIC_SD,
            .invert_flags = { .mclk_inv = false, .bclk_inv = false, .ws_inv = false },
        },
    };
    stdCfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;   // S3: macro mono mặc định là BOTH, phải gán lại LEFT
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx, &stdCfg));
    ESP_ERROR_CHECK(i2s_channel_enable(rx));
}

// Đọc một khối từ mic và chuyển sang int16 đã lọc DC. Trả số mẫu (0 nếu lỗi).
// Luôn được gọi trong loop(), kể cả lúc rảnh, để bộ lọc DC "ấm" sẵn và DMA không chứa âm thanh cũ.
static int readChunk() {
    size_t bytes = 0;
    if (i2s_channel_read(rx, raw, sizeof(raw), &bytes, 1000) != ESP_OK || bytes == 0) return 0;
    int n = bytes / sizeof(int32_t);
    for (int i = 0; i < n; i++) {
        int32_t s = constrain(raw[i] >> MIC_SHIFT, -32768, 32767);
        float y = (float)s - dcPrev + DC_ALPHA * outPrev;   // chặn thành phần một chiều (~13 Hz trở xuống)
        dcPrev = (float)s;
        outPrev = y;
        chunk[i] = (int16_t)constrain(lroundf(y), -32768, 32767);
    }
    return n;
}

static uint32_t byteSum(const int16_t* data, int n) {
    const uint8_t* b = (const uint8_t*)data;
    uint32_t sum = 0;
    for (int i = 0; i < n * 2; i++) sum += b[i];
    return sum;
}

static void sendClip() {
    uint32_t n = clipLen;
    uint32_t sum = byteSum(clip, clipLen);
    Serial.write((const uint8_t*)"SND1", 4);
    Serial.write((const uint8_t*)&n, 4);
    Serial.write((const uint8_t*)clip, n * 2);
    Serial.write((const uint8_t*)&sum, 4);
    Serial.flush();
}

static void sendBlock(int n) {
    uint16_t n16 = n;
    uint32_t sum = byteSum(chunk, n);
    Serial.write((const uint8_t*)"BLK1", 4);
    Serial.write((const uint8_t*)&n16, 2);
    Serial.write((const uint8_t*)chunk, n * 2);
    Serial.write((const uint8_t*)&sum, 4);
}

static void setRing(uint8_t r, uint8_t g, uint8_t b) {
    ring.fill(ring.Color(r, g, b));
    ring.show();
}

static void handleCommand(char c) {
    if (c == 'p') {
        Serial.printf("READY nc01-recorder v1 sr=%d shift=%d clip_ms=%d\n", SAMPLE_RATE, MIC_SHIFT, CLIP_MS);
    } else if (c == 'r' && mode == IDLE) {
        clipLen = 0;
        mode = RECORDING;
        setRing(255, 0, 0);
    } else if (c == 'c' && mode == IDLE) {
        mode = STREAMING;
        setRing(0, 0, 40);
    } else if (c == 's' && mode == STREAMING) {
        mode = IDLE;
        setRing(0, 0, 0);
    }
}

void setup() {
    Serial.setTxBufferSize(16384);   // gửi 64 KB mỗi mẫu, bộ đệm lớn đỡ bị nghẽn
    Serial.begin(921600);            // chỉ có tác dụng với cổng UART/COM; cổng USB gốc bỏ qua baud
    ring.begin();
    ring.setBrightness(40);
    setRing(0, 0, 0);

    clip = (int16_t*)ps_malloc(CLIP_SAMPLES * sizeof(int16_t));
    if (!clip) clip = (int16_t*)malloc(CLIP_SAMPLES * sizeof(int16_t));   // board không có PSRAM vẫn chạy được
    micSetup();

    // Chớp xanh lá 2 lần: sẵn sàng (không in chữ để khỏi lẫn vào dữ liệu nhị phân; record.py hỏi bằng 'p')
    for (int i = 0; i < 2; i++) {
        setRing(0, 60, 0);
        delay(150);
        setRing(0, 0, 0);
        delay(150);
    }
}

void loop() {
    while (Serial.available()) handleCommand((char)Serial.read());

    int n = readChunk();
    if (n == 0) {
        delay(10);   // lỗi đọc I2S: nhường CPU, không quay vòng liên tục (plan mục 2.7)
        return;
    }

    if (mode == RECORDING) {
        int take = min(n, CLIP_SAMPLES - clipLen);
        memcpy(clip + clipLen, chunk, take * sizeof(int16_t));
        clipLen += take;
        if (clipLen >= CLIP_SAMPLES) {
            setRing(0, 0, 0);
            sendClip();
            mode = IDLE;
            setRing(0, 80, 0);   // chớp xanh lá: xong
            delay(120);
            setRing(0, 0, 0);
        }
    } else if (mode == STREAMING) {
        sendBlock(n);
    }
}
