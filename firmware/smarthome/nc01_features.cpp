// NC-01 (Tùng): Trích xuất đặc trưng log-mel 49x40 trên ESP32-S3 (radix-2 FFT chuẩn khớp np.fft.rfft).
#include "nc01_features.h"

#include <math.h>
#include <string.h>

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

static float s_fftRe[NC01_N_FFT];
static float s_fftIm[NC01_N_FFT];
static float s_twRe[NC01_N_FFT / 2];
static float s_twIm[NC01_N_FFT / 2];
static uint16_t s_bitRev[NC01_N_FFT];
static bool s_fftReady = false;

bool nc01FeaturesInit() {
    if (s_fftReady) return true;

    for (int k = 0; k < NC01_N_FFT / 2; ++k) {
        double angle = -2.0 * M_PI * (double)k / (double)NC01_N_FFT;
        s_twRe[k] = (float)cos(angle);
        s_twIm[k] = (float)sin(angle);
    }

    const int logN = 9;  // 2^9 = 512
    for (int i = 0; i < NC01_N_FFT; ++i) {
        uint16_t rev = 0;
        for (int b = 0; b < logN; ++b) {
            if ((i >> b) & 1) rev |= (uint16_t)(1U << (logN - 1 - b));
        }
        s_bitRev[i] = rev;
    }

    s_fftReady = true;
    return true;
}

static void fft512Radix2(float* re, float* im) {
    for (int i = 0; i < NC01_N_FFT; ++i) {
        uint16_t j = s_bitRev[i];
        if (i < j) {
            float tr = re[i]; re[i] = re[j]; re[j] = tr;
            float ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
    }

    for (int len = 2; len <= NC01_N_FFT; len <<= 1) {
        int half = len >> 1;
        int step = NC01_N_FFT / len;
        for (int i = 0; i < NC01_N_FFT; i += len) {
            for (int k = 0; k < half; ++k) {
                float wRe = s_twRe[k * step];
                float wIm = s_twIm[k * step];
                int idxEven = i + k;
                int idxOdd = idxEven + half;

                float oddRe = re[idxOdd];
                float oddIm = im[idxOdd];
                float tRe = wRe * oddRe - wIm * oddIm;
                float tIm = wRe * oddIm + wIm * oddRe;

                re[idxOdd] = re[idxEven] - tRe;
                im[idxOdd] = im[idxEven] - tIm;
                re[idxEven] += tRe;
                im[idxEven] += tIm;
            }
        }
    }
}

void nc01FeaturesComputeFrame(const int16_t* pcm480, float* outMel40) {
    if (!s_fftReady) nc01FeaturesInit();

    for (int i = 0; i < NC01_FRAME_LEN; ++i) {
        s_fftRe[i] = ((float)pcm480[i] / 32768.0f) * NC01_HANN_WINDOW[i];
        s_fftIm[i] = 0.0f;
    }
    for (int i = NC01_FRAME_LEN; i < NC01_N_FFT; ++i) {
        s_fftRe[i] = 0.0f;
        s_fftIm[i] = 0.0f;
    }

    fft512Radix2(s_fftRe, s_fftIm);

    float power[NC01_N_BINS];
    for (int k = 0; k < NC01_N_BINS; ++k) {
        power[k] = s_fftRe[k] * s_fftRe[k] + s_fftIm[k] * s_fftIm[k];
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
