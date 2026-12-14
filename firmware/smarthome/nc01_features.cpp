// NC-01 (Tùng): Trích xuất đặc trưng log-mel 49x40 trên ESP32-S3 bằng esp-dsp.
#include "nc01_features.h"

#include <math.h>
#include <string.h>
#include "esp_dsp.h"

static float s_fftBuf[NC01_N_FFT * 2];
static bool s_fftReady = false;

bool nc01FeaturesInit() {
    if (s_fftReady) return true;
    esp_err_t err = dsps_fft2r_init_fc32(nullptr, NC01_N_FFT);
    s_fftReady = (err == ESP_OK);
    return s_fftReady;
}

void nc01FeaturesComputeFrame(const int16_t* pcm480, float* outMel40) {
    if (!s_fftReady) nc01FeaturesInit();

    for (int i = 0; i < NC01_FRAME_LEN; ++i) {
        float x = ((float)pcm480[i] / 32768.0f) * NC01_HANN_WINDOW[i];
        s_fftBuf[2 * i] = x;
        s_fftBuf[2 * i + 1] = 0.0f;
    }
    for (int i = NC01_FRAME_LEN; i < NC01_N_FFT; ++i) {
        s_fftBuf[2 * i] = 0.0f;
        s_fftBuf[2 * i + 1] = 0.0f;
    }

    dsps_fft2r_fc32(s_fftBuf, NC01_N_FFT);
    dsps_bit_rev_fc32(s_fftBuf, NC01_N_FFT);

    // Phổ công suất |X[k]|^2 cho k = 0..256 (khớp np.fft.rfft)
    float power[NC01_N_BINS];
    for (int k = 0; k < NC01_N_BINS; ++k) {
        float re = s_fftBuf[2 * k];
        float im = s_fftBuf[2 * k + 1];
        power[k] = re * re + im * im;
    }

    for (int m = 0; m < NC01_N_MELS; ++m) {
        uint16_t start = NC01_MEL_BIN_START[m];
        uint16_t end = NC01_MEL_BIN_END[m];
        uint16_t off = NC01_MEL_WEIGHT_OFFSET[m];
        float sum = 0.0f;
        for (uint16_t k = start; k < end; ++k) {
            sum += power[k] * NC01_MEL_WEIGHTS[off + (k - start)];
        }
        outMel40[m] = logf(sum + NC01_LOG_EPS);
    }
}

void nc01FeaturesComputeWindow(const int16_t* pcm16000, bool useCmvn, float* out49x40) {
    for (int f = 0; f < NC01_N_FRAMES; ++f) {
        const int16_t* framePtr = pcm16000 + f * NC01_FRAME_STEP;
        nc01FeaturesComputeFrame(framePtr, out49x40 + f * NC01_N_MELS);
    }
    if (useCmvn) {
        const int total = NC01_N_FRAMES * NC01_N_MELS;
        float mean = 0.0f;
        for (int i = 0; i < total; ++i) mean += out49x40[i];
        mean /= (float)total;
        for (int i = 0; i < total; ++i) out49x40[i] -= mean;
    }
}

void nc01FeaturesQuantize(
    const float* in49x40,
    bool useCmvn,
    float scale,
    int32_t zeroPoint,
    int8_t* outInt8
) {
    const int total = NC01_N_FRAMES * NC01_N_MELS;
    float mean = 0.0f;
    if (useCmvn) {
        for (int i = 0; i < total; ++i) mean += in49x40[i];
        mean /= (float)total;
    }
    const float invScale = 1.0f / scale;
    for (int i = 0; i < total; ++i) {
        float val = useCmvn ? (in49x40[i] - mean) : in49x40[i];
        int32_t q = (int32_t)lroundf(val * invScale) + zeroPoint;
        if (q < -128) q = -128;
        if (q > 127) q = 127;
        outInt8[i] = (int8_t)q;
    }
}
