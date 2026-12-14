// NC-01 (Tùng): Nhận lệnh giọng nói offline (INMP441 + DS-CNN int8 trên chip) và điều khiển vòng LED WS2812.
// Thiết kế 2 task FreeRTOS trên core 0 (micTask ưu tiên 5, inferTask ưu tiên 2) + voiceLoop() trên core 1.
#include "nc01_voice.h"

#include <Adafruit_NeoPixel.h>
#include <Chirale_TensorFlowLite.h>
#include <freertos/stream_buffer.h>
#include <math.h>
#include <string.h>

#include "driver/i2s_std.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"

#include "nc01_features.h"
#include "nc01_model.h"
#include "net.h"
#include "pins.h"
#include "topics.h"

// Bật để xem log VAD, xác suất và thời gian suy luận trên Serial Monitor
#define NC01_DEBUG

#define MIC_SHIFT 14
#define I2S_CHUNK_SAMPLES 256
#define HOP_SAMPLES 4000          // 250 ms ở 16 kHz
#define VAD_K 2.0f
#define VAD_RMS_MIN 180.0f
#define VAD_HANGOVER_HOPS 4       // 4 x 250 ms = 1 giây
#define PROB_PAIR_AVG_MIN 0.72f
#define PROB_SINGLE_MIN 0.88f
#define REFRACTORY_MS 1500
#define TENSOR_ARENA_SIZE (36 * 1024)

struct ColorEntry {
    uint32_t rgb;
    const char* hex;
};

static const ColorEntry PALETTE[] = {
    {0xFFB46B, "#FFB46B"},  // trắng ấm
    {0xFF3B30, "#FF3B30"},  // đỏ
    {0x34C759, "#34C759"},  // xanh lá
    {0x007AFF, "#007AFF"},  // xanh dương
    {0xAF52DE, "#AF52DE"},  // tím
    {0xFFD60A, "#FFD60A"},  // vàng
};
static const int PALETTE_COUNT = sizeof(PALETTE) / sizeof(PALETTE[0]);

static Adafruit_NeoPixel ring(LED_RING_COUNT, PIN_LED_RING, NEO_GRB + NEO_KHZ800);
static SemaphoreHandle_t ringLock = nullptr;
static StreamBufferHandle_t audioStream = nullptr;
static i2s_chan_handle_t rxHandle = nullptr;

// Trạng thái đèn (được ringLock bảo vệ)
static bool ledOn = false;
static int colorIndex = 0;
static bool lightDirty = false;
static const char* lightBy = "boot";

static volatile uint32_t streamOverflowCount = 0;

alignas(16) static uint8_t tensorArena[TENSOR_ARENA_SIZE];

static void renderRingLocked() {
    if (ledOn) {
        uint32_t c = PALETTE[colorIndex].rgb;
        uint8_t r = (c >> 16) & 0xFF;
        uint8_t g = (c >> 8) & 0xFF;
        uint8_t b = c & 0xFF;
        ring.fill(ring.Color(r, g, b));
    } else {
        ring.fill(0);
    }
    ring.show();
    if (!ledOn) {
        delayMicroseconds(100);
        ring.show();
    }
}

static void flashFeedback() {
    xSemaphoreTake(ringLock, portMAX_DELAY);
    ring.fill(ring.Color(120, 120, 120));
    ring.show();
    xSemaphoreGive(ringLock);

    vTaskDelay(pdMS_TO_TICKS(80));

    xSemaphoreTake(ringLock, portMAX_DELAY);
    renderRingLocked();
    xSemaphoreGive(ringLock);
}

// cmdIdx: 0 = bat_den, 1 = tat_den, 2 = doi_mau
static void applyCommand(int cmdIdx) {
    bool changed = false;
    bool onCopy = false;
    const char* hexCopy = nullptr;

    xSemaphoreTake(ringLock, portMAX_DELAY);
    if (cmdIdx == 0) {           // bat_den
        if (!ledOn) {
            ledOn = true;
            changed = true;
        }
    } else if (cmdIdx == 1) {    // tat_den
        if (ledOn) {
            ledOn = false;
            changed = true;
        }
    } else if (cmdIdx == 2) {    // doi_mau
        colorIndex = (colorIndex + 1) % PALETTE_COUNT;
        ledOn = true;
        changed = true;
    }

    if (changed) {
        lightDirty = true;
        lightBy = "voice";
        onCopy = ledOn;
        hexCopy = PALETTE[colorIndex].hex;
        renderRingLocked();
    }
    xSemaphoreGive(ringLock);

    if (changed) {
        if (cmdIdx != 1) {  // Không chớp trắng khi tắt đèn để tránh sụt áp / kẹt màu WS2812
            flashFeedback();
        }
        Serial.printf("[NC-01] Lenh: %s -> LED %s (%s)\n",
                      NC01_LABELS[cmdIdx], onCopy ? "BAT" : "TAT", hexCopy);
    }
}

static bool initI2sMic() {
    i2s_chan_config_t chanCfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chanCfg.dma_desc_num = 8;
    chanCfg.dma_frame_num = 512;
    if (i2s_new_channel(&chanCfg, nullptr, &rxHandle) != ESP_OK) {
        return false;
    }

    i2s_std_config_t stdCfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(NC01_SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = (gpio_num_t)PIN_MIC_SCK,
            .ws = (gpio_num_t)PIN_MIC_WS,
            .dout = I2S_GPIO_UNUSED,
            .din = (gpio_num_t)PIN_MIC_SD,
            .invert_flags = {
                .mclk_inv = false,
                .bclk_inv = false,
                .ws_inv = false,
            },
        },
    };
    stdCfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;

    if (i2s_channel_init_std_mode(rxHandle, &stdCfg) != ESP_OK) {
        return false;
    }
    return (i2s_channel_enable(rxHandle) == ESP_OK);
}

static void micTask(void*) {
    int32_t rawBuf[I2S_CHUNK_SAMPLES];
    int16_t pcmBuf[I2S_CHUNK_SAMPLES];
    float prevIn = 0.0f;
    float prevOut = 0.0f;

    for (;;) {
        size_t bytesRead = 0;
        esp_err_t err = i2s_channel_read(rxHandle, rawBuf, sizeof(rawBuf), &bytesRead, portMAX_DELAY);
        if (err != ESP_OK || bytesRead == 0) {
            vTaskDelay(pdMS_TO_TICKS(100));
            continue;
        }

        int n = (int)(bytesRead / sizeof(int32_t));
        for (int i = 0; i < n; ++i) {
            int32_t s = rawBuf[i] >> MIC_SHIFT;
            if (s > 32767) s = 32767;
            if (s < -32768) s = -32768;

            // Lọc thông cao bậc 1 khử DC giống recorder.ino
            float x = (float)s;
            float y = x - prevIn + 0.995f * prevOut;
            prevIn = x;
            prevOut = y;
            if (y > 32767.0f) y = 32767.0f;
            if (y < -32768.0f) y = -32768.0f;
            pcmBuf[i] = (int16_t)lroundf(y);
        }

        size_t needBytes = (size_t)n * sizeof(int16_t);
        if (xStreamBufferSpacesAvailable(audioStream) < needBytes) {
            // Chỉ có 1 consumer (inferTask) được gọi xStreamBufferReceive; producer chỉ bỏ gói mới khi đầy.
            streamOverflowCount++;
        } else {
            xStreamBufferSend(audioStream, pcmBuf, needBytes, 0);
        }
    }
}

static void inferTask(void*) {
    if (!nc01FeaturesInit()) {
        Serial.println("[NC-01] Loi khoi tao esp-dsp");
        vTaskDelete(nullptr);
        return;
    }

    const tflite::Model* model = tflite::GetModel(nc01_model);
    if (model->version() != TFLITE_SCHEMA_VERSION) {
        Serial.println("[NC-01] Sai phien ban TFLite schema");
        vTaskDelete(nullptr);
        return;
    }

    static tflite::MicroMutableOpResolver<6> resolver;
    resolver.AddConv2D();
    resolver.AddDepthwiseConv2D();
    resolver.AddMean();
    resolver.AddFullyConnected();
    resolver.AddSoftmax();
    resolver.AddReshape();

    static tflite::MicroInterpreter interpreter(model, resolver, tensorArena, TENSOR_ARENA_SIZE);
    if (interpreter.AllocateTensors() != kTfLiteOk) {
        Serial.println("[NC-01] AllocateTensors that bai");
        vTaskDelete(nullptr);
        return;
    }

    TfLiteTensor* input = interpreter.input(0);
    TfLiteTensor* output = interpreter.output(0);
    Serial.printf("[NC-01] TFLM san sang (arena da dung: %u / %u bytes)\n",
                  (unsigned)interpreter.arena_used_bytes(), (unsigned)TENSOR_ARENA_SIZE);

    // Chỉ bật micro I2S và tạo micTask sau khi FFT + TFLM đã sẵn sàng nhận dữ liệu, tránh tràn buffer lúc boot
    if (!initI2sMic()) {
        Serial.println("[NC-01] Loi khoi tao micro I2S INMP441");
        vTaskDelete(nullptr);
        return;
    }
    xTaskCreatePinnedToCore(micTask, "nc01_mic", 4096, nullptr, 5, nullptr, 0);

    static int16_t pcmWindow[NC01_WINDOW_SAMPLES];
    static float featWindow[NC01_N_FRAMES * NC01_N_MELS];
    memset(pcmWindow, 0, sizeof(pcmWindow));

    float noiseRms = 0.0f;
    int warmupHops = 2;           // bỏ 500 ms đầu để bộ lọc DC của INMP441 ổn định
    int calibHops = 4;            // 1 giây tiếp theo đo mức ồn nền thật của phòng
    int idleHops = 0;
    int hangover = 0;
    int activeHops = 0;
    int prevCmd = -1;
    float prevProb = 0.0f;
    uint32_t refractoryUntil = 0;

    for (;;) {
        // Đọc đủ 4000 mẫu (250 ms) từ StreamBuffer
        uint8_t* dst = (uint8_t*)(pcmWindow + (NC01_WINDOW_SAMPLES - HOP_SAMPLES));
        memmove(pcmWindow, pcmWindow + HOP_SAMPLES, (NC01_WINDOW_SAMPLES - HOP_SAMPLES) * sizeof(int16_t));

        size_t got = 0;
        while (got < HOP_SAMPLES * sizeof(int16_t)) {
            size_t r = xStreamBufferReceive(audioStream, dst + got, HOP_SAMPLES * sizeof(int16_t) - got, portMAX_DELAY);
            got += r;
        }

        // Tính RMS lát 250 ms mới nhất cho VAD
        const int16_t* hopPtr = pcmWindow + (NC01_WINDOW_SAMPLES - HOP_SAMPLES);
        double sumSq = 0.0;
        for (int i = 0; i < HOP_SAMPLES; ++i) {
            double v = (double)hopPtr[i];
            sumSq += v * v;
        }
        float rms = sqrtf((float)(sumSq / HOP_SAMPLES));

        if (warmupHops > 0) {
            warmupHops--;
            continue;
        }
        if (calibHops > 0) {
            noiseRms = (noiseRms == 0.0f) ? rms : (0.5f * noiseRms + 0.5f * rms);
            calibHops--;
            continue;
        }

        bool speech = (rms > VAD_K * noiseRms) && (rms > VAD_RMS_MIN);
        if (speech) {
            hangover = VAD_HANGOVER_HOPS;
            activeHops++;
            idleHops = 0;
            // Nếu VAD mở liên tục quá 5 giây (20 lát) -> nền phòng đã ồn lên, cập nhật lại noiseRms
            if (activeHops > 20) {
                noiseRms = 0.90f * noiseRms + 0.10f * rms;
            }
        } else if (hangover > 0) {
            hangover--;
            activeHops = 0;
            idleHops = 0;
        } else {
            activeHops = 0;
            noiseRms = 0.95f * noiseRms + 0.05f * rms;
            prevCmd = -1;
            prevProb = 0.0f;
#ifdef NC01_DEBUG
            if (++idleHops >= 20) {
                idleHops = 0;
                Serial.printf("[NC-01] idle rms=%.0f noise=%.0f thr=%.0f (tran %lu)\n",
                              rms, noiseRms, fmaxf(VAD_K * noiseRms, VAD_RMS_MIN),
                              (unsigned long)streamOverflowCount);
            }
#endif
            continue;
        }

        if ((int32_t)(millis() - refractoryUntil) < 0) {
            prevCmd = -1;
            prevProb = 0.0f;
            continue;
        }

        uint32_t t0 = millis();
        nc01FeaturesComputeWindow(pcmWindow, false, featWindow);
        nc01FeaturesQuantize(
            featWindow,
            NC01_USE_CMVN != 0,
            input->params.scale,
            input->params.zero_point,
            input->data.int8
        );
        uint32_t featMs = millis() - t0;

        uint32_t t1 = millis();
        if (interpreter.Invoke() != kTfLiteOk) {
            Serial.println("[NC-01] Invoke() loi");
            vTaskDelay(pdMS_TO_TICKS(100));
            continue;
        }
        uint32_t invokeMs = millis() - t1;

        int bestIdx = 0;
        float bestProb = -1.0f;
        float probs[NC01_NUM_LABELS];
        for (int c = 0; c < NC01_NUM_LABELS; ++c) {
            float p = (output->data.int8[c] - output->params.zero_point) * output->params.scale;
            probs[c] = p;
            if (p > bestProb) {
                bestProb = p;
                bestIdx = c;
            }
        }

#ifdef NC01_DEBUG
        Serial.printf("[NC-01] vad rms=%.0f noise=%.0f -> %s %.2f [b=%.2f t=%.2f d=%.2f u=%.2f n=%.2f] (%lums+%lums, tran %lu)\n",
                      rms, noiseRms, NC01_LABELS[bestIdx], bestProb,
                      probs[0], probs[1], probs[2], probs[3], probs[4],
                      (unsigned long)featMs, (unsigned long)invokeMs, (unsigned long)streamOverflowCount);
#endif

        if (bestIdx <= 2) {  // 3 lệnh: bat_den, tat_den, doi_mau
            bool fire = (bestProb >= PROB_SINGLE_MIN) ||
                        (prevCmd == bestIdx && ((prevProb + bestProb) * 0.5f) >= PROB_PAIR_AVG_MIN);
            if (fire) {
                applyCommand(bestIdx);
                prevCmd = -1;
                prevProb = 0.0f;
                refractoryUntil = millis() + REFRACTORY_MS;
            } else {
                prevCmd = bestIdx;
                prevProb = bestProb;
            }
        } else {
            prevCmd = -1;
            prevProb = 0.0f;
        }
    }
}

void voiceSetup() {
    ringLock = xSemaphoreCreateMutex();
    ring.begin();
    ring.setBrightness(60);

    xSemaphoreTake(ringLock, portMAX_DELAY);
    ledOn = false;
    colorIndex = 0;
    lightDirty = true;
    lightBy = "boot";
    renderRingLocked();
    xSemaphoreGive(ringLock);

    audioStream = xStreamBufferCreate(NC01_WINDOW_SAMPLES * sizeof(int16_t), HOP_SAMPLES * sizeof(int16_t));
    // Khởi tạo inferTask trước (ưu tiên 2); sau khi nạp xong FFT + TFLM sẽ tự bật I2S và tạo micTask
    xTaskCreatePinnedToCore(inferTask, "nc01_infer", 8192, nullptr, 2, nullptr, 0);
    Serial.println("[NC-01] Giong noi offline + vong LED WS2812 san sang");
}

void voiceLoop() {
    if (!netConnected()) return;

    bool dirty = false;
    bool onCopy = false;
    const char* hexCopy = nullptr;
    const char* byCopy = nullptr;

    xSemaphoreTake(ringLock, portMAX_DELAY);
    if (lightDirty) {
        dirty = true;
        onCopy = ledOn;
        hexCopy = PALETTE[colorIndex].hex;
        byCopy = lightBy;
        lightDirty = false;
    }
    xSemaphoreGive(ringLock);

    if (dirty) {
        String payload = String("{\"on\":") + (onCopy ? "true" : "false") +
                         ",\"color\":\"" + hexCopy +
                         "\",\"by\":\"" + byCopy + "\"}";
        if (!netPublish(TOPIC_LIGHT_STATUS, payload, true)) {
            // Gửi lỗi thì giữ lại cờ để thử lại lần sau
            xSemaphoreTake(ringLock, portMAX_DELAY);
            lightDirty = true;
            xSemaphoreGive(ringLock);
        }
    }
}

void voiceAllOff() {
    xSemaphoreTake(ringLock, portMAX_DELAY);
    if (ledOn) {
        ledOn = false;
        lightDirty = true;
        lightBy = "all-off";
    }
    renderRingLocked();
    xSemaphoreGive(ringLock);
    Serial.println("[NC-01] tat vong LED (all-off)");
}
