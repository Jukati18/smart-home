// NC-01 (Tùng): Trích xuất đặc trưng log-mel 49x40 trên ESP32-S3 bằng esp-dsp, khớp với Python features.py.
#pragma once
#include <stdint.h>
#include "nc01_features_tables.h"

// Khởi tạo bảng sin/cos cho FFT 512 điểm (gọi 1 lần trong setup / inferTask).
bool nc01FeaturesInit();

// Tính 1 khung log-mel (40 dải) từ 480 mẫu int16.
void nc01FeaturesComputeFrame(const int16_t* pcm480, float* outMel40);

// Tính toàn bộ 49x40 khung log-mel từ cửa sổ 16000 mẫu int16 (dùng cho parity_test).
void nc01FeaturesComputeWindow(const int16_t* pcm16000, bool useCmvn, float* out49x40);

// Lượng tử hoá ma trận 49x40 float sang int8 (tuỳ chọn trừ trung bình cả cửa sổ nếu useCmvn=true).
void nc01FeaturesQuantize(
    const float* in49x40,
    bool useCmvn,
    float scale,
    int32_t zeroPoint,
    int8_t* outInt8
);
