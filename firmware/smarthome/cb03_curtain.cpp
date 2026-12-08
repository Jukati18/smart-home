// CB-03 (K' Vớn): điều khiển rèm cuộn (Stepper 28BYJ-48 + ULN2003) qua smarthome/cmd/curtain.
// Mô hình tọa độ: gốc cố định ORIGIN_STEPS = 0 (0% đóng kín), vị trí hiện tại currentSteps trong [0..2000] bước (100%).
// Lưu NVS mỗi 10% hành trình (200 bước) và khi dừng hẳn; chỉ cho phép nhích khít mép (jog <= 200 bước) khi đang ở 0%.
#include "cb03_curtain.h"

#include <AccelStepper.h>
#include <ArduinoJson.h>
#include <Preferences.h>

#include "net.h"
#include "pins.h"
#include "topics.h"

// Tham số cơ khí đo thực tế: trụ d=1cm, ~1000 bước/vòng, 2 vòng = 2000 bước = 100% (~7cm rèm)
static constexpr bool CURTAIN_DIR_INVERT = false;     // Đổi thành true nếu chiều cuộn bị ngược
static constexpr long ORIGIN_STEPS = 0L;              // Gốc cố định ban đầu (0% - đóng kín)
static constexpr long CURTAIN_MAX_STEPS = 2L * 1000L; // 2000 bước (100% - mở hết)
static constexpr long CHECKPOINT_STEPS = 200L;        // Lưu NVS mỗi 10% hành trình (~7mm) khi đang quay
static constexpr long CURTAIN_MAX_TRIM_STEPS = 200L;  // Nhích khít mép tại 0% tối đa ±200 bước/lệnh
static constexpr float CURTAIN_MAX_SPEED_SPS = 300.0f;
static constexpr float CURTAIN_ACCEL_SPS2 = 200.0f;

// Thứ tự pha bắt buộc IN1, IN3, IN2, IN4 cho 28BYJ-48 + ULN2003
static AccelStepper stepper(
    AccelStepper::FULL4WIRE,
    PIN_STEPPER_IN1,
    PIN_STEPPER_IN3,
    PIN_STEPPER_IN2,
    PIN_STEPPER_IN4
);

static Preferences prefs;
static volatile bool isMoving = false;
static bool isTrimmingZero = false;   // true khi đang nhích tinh tại mốc 0% -> dừng xong tự gán lại về 0
static bool needsCalibration = false; // Chỉ bật khi phát hiện mất điện đúng lúc motor đang quay
static bool wasNetConnected = false;
static long lastSavedSteps = ORIGIN_STEPS;
static String lastCmdId = "";
static String activeCmdId = "";

static long dirSign() {
    return CURTAIN_DIR_INVERT ? -1L : 1L;
}

// Vị trí hiện tại so với mốc 0% (ORIGIN_STEPS)
static long getCurrentSteps() {
    return stepper.currentPosition() * dirSign();
}

static void setCurrentSteps(long logicalSteps) {
    stepper.setCurrentPosition(logicalSteps * dirSign());
}

static int stepsToPercent(long logicalSteps) {
    if (CURTAIN_MAX_STEPS <= 0) return 0;
    long pct = lround((double)logicalSteps * 100.0 / CURTAIN_MAX_STEPS);
    return (int)constrain(pct, 0L, 100L);
}

static void saveStepsIfChanged(long stepsVal) {
    if (stepsVal != lastSavedSteps) {
        prefs.putLong("steps", stepsVal);
        lastSavedSteps = stepsVal;
    }
}

static void publishCurtainStatus(const String& cmdId) {
    if (!netConnected()) return;

    long currentSteps = isTrimmingZero ? ORIGIN_STEPS : constrain(getCurrentSteps(), ORIGIN_STEPS, CURTAIN_MAX_STEPS);
    JsonDocument doc;
    doc["percent"] = stepsToPercent(currentSteps);
    doc["steps"] = currentSteps;
    doc["maxSteps"] = CURTAIN_MAX_STEPS;
    doc["moving"] = isMoving;
    doc["needsCalibration"] = needsCalibration;
    if (cmdId.length() > 0) doc["cmdId"] = cmdId;
    else doc["cmdId"] = nullptr;

    String out;
    serializeJson(doc, out);
    // retain = true để Backend khôi phục vị trí rèm khi khởi động lại
    netPublish(TOPIC_CURTAIN_STATUS, out, true);
    Serial.printf("[CB-03] status -> %s\n", out.c_str());
}

static void beginMotion(long targetLogical, const String& cmdId, bool trimZeroMode = false) {
    long currentLogical = getCurrentSteps();
    if (targetLogical == currentLogical) {
        isMoving = false;
        isTrimmingZero = false;
        publishCurtainStatus(cmdId);
        return;
    }

    activeCmdId = cmdId;
    isTrimmingZero = trimZeroMode;
    if (!isMoving) {
        prefs.putBool("moving", true);   // Đánh dấu đang quay để phát hiện nếu bị cúp điện giữa chừng
        isMoving = true;
    }

    stepper.enableOutputs();
    stepper.moveTo(targetLogical * dirSign());
    publishCurtainStatus(activeCmdId);
}

static void finishMotion() {
    stepper.disableOutputs();   // Ngắt điện cuộn dây tránh nóng motor & tiết kiệm dòng 5V

    if (isTrimmingZero) {
        // Nhích khít mép 0% xong -> đặt ngay vị trí vừa dừng làm gốc 0% mới
        setCurrentSteps(ORIGIN_STEPS);
        isTrimmingZero = false;
        needsCalibration = false;
    }

    long finalSteps = constrain(getCurrentSteps(), ORIGIN_STEPS, CURTAIN_MAX_STEPS);
    setCurrentSteps(finalSteps);
    saveStepsIfChanged(finalSteps);
    prefs.putBool("moving", false);
    isMoving = false;

    Serial.printf("[CB-03] hoàn tất, currentSteps=%ld/%ld\n", finalSteps, CURTAIN_MAX_STEPS);
    publishCurtainStatus(activeCmdId);
}

static void loadStateFromNvs() {
    prefs.begin("curtain", false);
    bool inited = prefs.getBool("inited", false);
    bool nvsMovingFlag = prefs.getBool("moving", false);
    long rawSaved = prefs.getLong("steps", ORIGIN_STEPS);

    if (!inited) {
        // Lần đầu cấp điện: quy ước rèm đang lắp ở mốc đóng kín 0% (ORIGIN_STEPS = 0)
        setCurrentSteps(ORIGIN_STEPS);
        lastSavedSteps = ORIGIN_STEPS;
        needsCalibration = false;
        prefs.putLong("steps", ORIGIN_STEPS);
        prefs.putBool("moving", false);
        prefs.putBool("inited", true);
        Serial.println("[CB-03] khởi tạo lần đầu -> currentSteps=0 (0%)");
        return;
    }

    // Kẹp sạch dữ liệu NVS trong [0..2000] phòng dữ liệu cũ vượt biên
    long clampedSteps = constrain(rawSaved, ORIGIN_STEPS, CURTAIN_MAX_STEPS);
    setCurrentSteps(clampedSteps);
    lastSavedSteps = rawSaved;
    saveStepsIfChanged(clampedSteps);

    if (nvsMovingFlag) {
        needsCalibration = true;
        prefs.putBool("moving", false);
        Serial.printf("[CB-03] phát hiện mất điện khi đang quay -> nạp checkpoint steps=%ld\n", clampedSteps);
    } else {
        needsCalibration = false;
        Serial.printf("[CB-03] khôi phục vị trí NVS currentSteps=%ld/%ld\n", clampedSteps, CURTAIN_MAX_STEPS);
    }
}

void curtainSetup() {
    stepper.setMaxSpeed(CURTAIN_MAX_SPEED_SPS);
    stepper.setAcceleration(CURTAIN_ACCEL_SPS2);
    stepper.disableOutputs();
    loadStateFromNvs();
}

void curtainLoop() {
    // Ưu tiên gọi run() liên tục (non-blocking) để stepper quay mượt
    stepper.run();

    // Báo trạng thái retained ngay khi MQTT vừa kết nối/nối lại
    bool connected = netConnected();
    if (connected && !wasNetConnected) {
        publishCurtainStatus("");
    }
    wasNetConnected = connected;

    if (isMoving) {
        if (!isTrimmingZero) {
            long pos = constrain(getCurrentSteps(), ORIGIN_STEPS, CURTAIN_MAX_STEPS);
            if (abs(pos - lastSavedSteps) >= CHECKPOINT_STEPS) {
                saveStepsIfChanged(pos);
            }
        }
        if (stepper.distanceToGo() == 0) {
            finishMotion();
        }
    }
}

bool curtainOnMessage(const String& topic, const String& payload) {
    if (topic != TOPIC_CURTAIN) return false;

    JsonDocument doc;
    DeserializationError err = deserializeJson(doc, payload);
    if (err) {
        Serial.printf("[CB-03] JSON lệnh lỗi: %s\n", err.c_str());
        return true;
    }

    String cmdId = doc["cmdId"].is<const char*>() ? String(doc["cmdId"].as<const char*>()) : "";
    if (cmdId.length() > 0 && cmdId == lastCmdId) {
        Serial.printf("[CB-03] bỏ qua lệnh trùng cmdId=%s\n", cmdId.c_str());
        return true;
    }
    if (cmdId.length() > 0) lastCmdId = cmdId;

    // 1) Chỉnh khít mép rèm: CHỈ cho phép khi motor đã dừng VÀ rèm đang ở đúng mốc 0% (currentSteps == 0)
    if (doc["action"].is<const char*>()) {
        String action = doc["action"].as<const char*>();
        if (stepper.distanceToGo() != 0 || isMoving) {
            Serial.println("[CB-03] từ chối chỉnh mép vì motor đang chạy");
            publishCurtainStatus(cmdId);
            return true;
        }
        if (getCurrentSteps() != ORIGIN_STEPS) {
            Serial.println("[CB-03] từ chối chỉnh mép: phải đưa rèm về 0% trước");
            publishCurtainStatus(cmdId);
            return true;
        }

        if (action == "jog") {
            long steps = doc["steps"] | 0L;
            if (steps == 0 || abs(steps) > CURTAIN_MAX_TRIM_STEPS) {
                Serial.println("[CB-03] số bước chỉnh mép không hợp lệ");
                publishCurtainStatus(cmdId);
                return true;
            }
            // Quay nhích steps bước rồi tự đặt chỗ mới thành ORIGIN_STEPS (0%) trong finishMotion()
            beginMotion(steps, cmdId, true);
            return true;
        }

        if (action == "set_zero") {
            setCurrentSteps(ORIGIN_STEPS);
            saveStepsIfChanged(ORIGIN_STEPS);
            prefs.putBool("moving", false);
            needsCalibration = false;
            Serial.println("[CB-03] đã xác nhận mốc 0%");
            publishCurtainStatus(cmdId);
            return true;
        }
        return true;
    }

    // 2) Điều khiển độ mở 0..100%: luôn kẹp cứng trong [0..CURTAIN_MAX_STEPS], ghi đè đích êm khi đang chạy
    if (doc["percent"].is<int>()) {
        int pct = doc["percent"].as<int>();
        if (pct < 0 || pct > 100) return true;
        isTrimmingZero = false;
        long target = constrain(lround((double)pct * CURTAIN_MAX_STEPS / 100.0), ORIGIN_STEPS, CURTAIN_MAX_STEPS);
        beginMotion(target, cmdId, false);
    }
    return true;
}

void curtainAllOff() {
    if (needsCalibration) {
        Serial.println("[CB-03] bỏ qua all-off vì vừa mất điện giữa chừng (cần kiểm tra mốc 0%)");
        return;
    }
    if (getCurrentSteps() <= ORIGIN_STEPS && !isMoving) {
        Serial.println("[CB-03] bỏ qua all-off vì rèm đã ở 0%");
        return;
    }
    Serial.println("[CB-03] nhận all-off -> đóng rèm về 0%");
    isTrimmingZero = false;
    beginMotion(ORIGIN_STEPS, "all-off", false);
}

bool curtainIsMoving() {
    return isMoving;
}
