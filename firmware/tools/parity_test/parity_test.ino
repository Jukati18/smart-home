// NC-01 (Tùng): Sketch kiểm tra khớp đặc trưng log-mel giữa Python và ESP32-S3 (Bước 4).
// Nạp lên ESP32-S3 và mở Serial Monitor (115200) để so sánh kết quả với PARITY_REF_x từ Python.
#include <Arduino.h>
#include <math.h>

#include "../../smarthome/nc01_features.h"
#include "../../smarthome/nc01_features.cpp"
#include "nc01_parity_samples.h"

void setup() {
    Serial.begin(115200);
    delay(1000);
    Serial.println("\n===== NC-01 Bước 4: kiểm tra khớp đặc trưng C <-> Python =====");

    if (!nc01FeaturesInit()) {
        Serial.println("[FAIL] Khong khoi tao duoc dsps_fft2r_init_fc32");
        return;
    }

    static float feat[NC01_N_FRAMES * NC01_N_MELS];
    const int16_t* pcms[3] = { PARITY_PCM_0, PARITY_PCM_1, PARITY_PCM_2 };
    const float* refs[3] = { PARITY_REF_0, PARITY_REF_1, PARITY_REF_2 };

    for (int s = 0; s < PARITY_NUM_SAMPLES; ++s) {
        uint32_t t0 = micros();
        nc01FeaturesComputeWindow(pcms[s], false, feat);
        uint32_t dtMs = (micros() - t0) / 1000;

        float maxErr = 0.0f;
        for (int i = 0; i < NC01_N_FRAMES * NC01_N_MELS; ++i) {
            float err = fabsf(feat[i] - refs[s][i]);
            if (err > maxErr) maxErr = err;
        }
        bool ok = (maxErr < 1e-3f);
        Serial.printf("[%s] Sample %d: max_abs_err=%.6f, time=%lu ms\n",
                      ok ? "PASS" : "FAIL", s, maxErr, (unsigned long)dtMs);
    }
}

void loop() {
    delay(1000);
}
