// NC-01 (Tùng): sketch THỬ Bước 0 trong plan NC-01, KHÔNG phải firmware chính.
// Mục đích: chứng minh TensorFlow Lite Micro chạy được trên ESP32-S3 N16R8 với core ESP32 của nhóm,
// trước khi bỏ công thu âm và train. Tự chạy hết, in PASS/FAIL ra Serial Monitor (115200).
//
// Thư viện: "Chirale_TensorFlowLite" (Library Manager, bản 2.0.0).
//   KHÔNG dùng "TensorFlowLite_ESP32" 1.0.0: biên dịch lỗi trên core 4.0.0 vì thiếu driver/i2s.h cũ.
// Model: sine_model.h là model mẫu hello_world của TensorFlow (Apache-2.0), đã lượng tử hoá int8,
//   học hàm sin(x) với x trong [0, 2π]. Dùng được để thử đúng đường int8 (scale/zero_point) như model NC-01.
#include <Arduino.h>
#include <Chirale_TensorFlowLite.h>

#include "sine_model.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"

#define ARENA_SIZE (8 * 1024)   // dư cho model sin; model NC-01 dự kiến 40 KB (plan mục 2.4)
#define N_POINTS 100            // số điểm x để so với sin(x) thật
#define MAX_ERR_OK 0.20f        // model sin rất nhỏ (3 lớp 16 nơ-ron) nên sai số cỡ 0,1 là bình thường
#define TIMING_RUNS 1000

alignas(16) static uint8_t arena[ARENA_SIZE];

static int passCount = 0, failCount = 0;

static void check(bool ok, const char* name, const String& detail) {
    Serial.printf("[%s] %s: %s\n", ok ? "PASS" : "FAIL", name, detail.c_str());
    if (ok) passCount++;
    else failCount++;
}

static float runOnce(tflite::MicroInterpreter& interp, float x) {
    TfLiteTensor* in = interp.input(0);
    TfLiteTensor* out = interp.output(0);
    // Lượng tử hoá đầu vào: q = x / scale + zero_point (đúng công thức sẽ dùng cho ảnh phổ log-mel của NC-01)
    int32_t q = lroundf(x / in->params.scale) + in->params.zero_point;
    in->data.int8[0] = (int8_t)constrain(q, -128, 127);
    if (interp.Invoke() != kTfLiteOk) return NAN;
    // Giải lượng tử đầu ra: y = (q - zero_point) · scale
    return (out->data.int8[0] - out->params.zero_point) * out->params.scale;
}

static void runTests() {
    Serial.println("\n===== NC-01 Bước 0: kiểm tra TensorFlow Lite Micro =====");

    // 1. Board: PSRAM 8 MB phải được nhận (chọn Tools -> PSRAM: OPI PSRAM)
    uint32_t psram = ESP.getPsramSize();
    check(psram >= 8 * 1024 * 1024 - 64 * 1024, "PSRAM",
          String(psram / 1024) + " KB (N16R8 phải ~8192 KB; 0 = chưa chọn OPI PSRAM)");
    check(ESP.getFlashChipSize() >= 16 * 1024 * 1024, "Flash",
          String(ESP.getFlashChipSize() / 1024 / 1024) + " MB (N16R8 phải 16 MB; chọn Tools -> Flash Size 16MB)");
    Serial.printf("       chip %s rev %d, %d MHz, core Arduino %s\n", ESP.getChipModel(), ESP.getChipRevision(),
                  ESP.getCpuFreqMHz(), ESP_ARDUINO_VERSION_STR);

    // 2. Model đọc được và cùng phiên bản schema với thư viện
    const tflite::Model* model = tflite::GetModel(g_model);
    check(model->version() == TFLITE_SCHEMA_VERSION, "Schema",
          "model " + String(model->version()) + " / thư viện " + String(TFLITE_SCHEMA_VERSION));

    // 3. Đăng ký ĐÚNG các op mà CNN của NC-01 sẽ cần (plan mục 2.3).
    //    Biên dịch được tức là thư viện có đủ các op này. Model sin chỉ dùng FULLY_CONNECTED.
    static tflite::MicroMutableOpResolver<8> resolver;
    bool opsOk = resolver.AddConv2D() == kTfLiteOk && resolver.AddMaxPool2D() == kTfLiteOk &&
                 resolver.AddMean() == kTfLiteOk && resolver.AddFullyConnected() == kTfLiteOk &&
                 resolver.AddSoftmax() == kTfLiteOk && resolver.AddReshape() == kTfLiteOk &&
                 resolver.AddQuantize() == kTfLiteOk && resolver.AddDequantize() == kTfLiteOk;
    check(opsOk, "Op CNN", "CONV_2D, MAX_POOL_2D, MEAN, FULLY_CONNECTED, SOFTMAX, RESHAPE, (DE)QUANTIZE");

    // 4. Cấp phát bộ nhớ tensor
    static tflite::MicroInterpreter interp(model, resolver, arena, ARENA_SIZE);
    bool allocOk = interp.AllocateTensors() == kTfLiteOk;
    check(allocOk, "AllocateTensors", "arena dùng " + String(interp.arena_used_bytes()) + " / " + ARENA_SIZE + " byte");
    if (!allocOk) return;

    TfLiteTensor* in = interp.input(0);
    check(in->type == kTfLiteInt8, "Kiểu đầu vào", in->type == kTfLiteInt8 ? "int8" : "KHÔNG phải int8");
    Serial.printf("       input scale=%.6f zero_point=%ld\n", in->params.scale, (long)in->params.zero_point);

    // 5. Kết quả đúng: so với sin(x) thật trên N_POINTS điểm
    float maxErr = 0, sumErr = 0;
    bool invokeOk = true;
    for (int i = 0; i < N_POINTS; i++) {
        float x = 2 * PI * i / (N_POINTS - 1);
        float y = runOnce(interp, x);
        if (isnan(y)) {
            invokeOk = false;
            break;
        }
        float err = fabsf(y - sinf(x));
        sumErr += err;
        if (err > maxErr) maxErr = err;
        if (i % 20 == 0) Serial.printf("       x=%.2f  model=%.3f  sin=%.3f\n", x, y, sinf(x));
    }
    check(invokeOk, "Invoke", invokeOk ? "chạy được" : "Invoke() báo lỗi");
    check(invokeOk && maxErr < MAX_ERR_OK, "Độ chính xác",
          "sai số lớn nhất " + String(maxErr, 3) + ", trung bình " + String(sumErr / N_POINTS, 3) + " (đạt < " +
              String(MAX_ERR_OK, 2) + ")");

    // 6. Thời gian một lần suy luận (chỉ để tham khảo; CNN NC-01 sẽ nặng hơn nhiều, đo lại ở Bước 6)
    uint32_t t0 = micros();
    for (int i = 0; i < TIMING_RUNS; i++) runOnce(interp, 1.0f);
    float us = (micros() - t0) / (float)TIMING_RUNS;
    check(us < 1000, "Thời gian", String(us, 1) + " µs / lần (model sin)");

    // 7. Bộ nhớ còn lại cho firmware chung (Wi-Fi + TLS + MQTT cần nhiều RAM trong)
    Serial.printf("       heap trong còn %u KB, PSRAM còn %u KB\n", ESP.getFreeHeap() / 1024, ESP.getFreePsram() / 1024);

    Serial.printf("===== KẾT QUẢ: %d PASS, %d FAIL -> %s =====\n", passCount, failCount,
                  failCount == 0 ? "TFLite Micro DÙNG ĐƯỢC" : "CÓ LỖI, xem dòng FAIL");
}

void setup() {
    Serial.begin(115200);
    delay(2000);   // chờ USB CDC, để không mất kết quả đầu
    runTests();
    Serial.println("Gõ r rồi Enter để chạy lại.");
}

void loop() {
    if (Serial.available() && Serial.read() == 'r') {
        passCount = failCount = 0;
        ESP.restart();   // chạy lại sạch từ đầu (interpreter là static)
    }
}
