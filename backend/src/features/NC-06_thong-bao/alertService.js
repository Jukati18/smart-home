// NC-06 (K' Vớn): kiểm tra ngưỡng nhiệt độ/độ ẩm, dự báo và chuyển động để kích hoạt cảnh báo Telegram
function formatTime(ts) {
    return new Date(ts || Date.now()).toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

export function createAlertService({ settingsRepo, telegramService }) {
    if (!settingsRepo || !telegramService) {
        throw new Error("createAlertService requires settingsRepo and telegramService");
    }

    async function checkEnvAlert({ temperature, humidity, ts }) {
        const settings = await settingsRepo.getSettings();
        const time = formatTime(ts);
        const tasks = [];

        if (typeof temperature === "number" && temperature > settings.tempThreshold) {
            tasks.push(
                telegramService.sendAlert({
                    type: "temp",
                    chatId: settings.telegramChatId,
                    text: `[SmartHome] Cảnh báo nhiệt độ cao: ${temperature}°C (ngưỡng ${settings.tempThreshold}°C) lúc ${time}.`,
                })
            );
        }

        if (typeof humidity === "number" && humidity > settings.humidityThreshold) {
            tasks.push(
                telegramService.sendAlert({
                    type: "humidity",
                    chatId: settings.telegramChatId,
                    text: `[SmartHome] Cảnh báo độ ẩm cao: ${humidity}% (ngưỡng ${settings.humidityThreshold}%) lúc ${time}.`,
                })
            );
        }

        return Promise.all(tasks);
    }

    async function checkForecastAlert({ temperature, ts }) {
        const settings = await settingsRepo.getSettings();
        if (typeof temperature !== "number" || temperature <= settings.tempThreshold) {
            return { sent: false, reason: "below_threshold" };
        }
        return telegramService.sendAlert({
            type: "forecast",
            chatId: settings.telegramChatId,
            text: `[SmartHome] Cảnh báo sớm (dự báo 30 phút tới): nhiệt độ dự kiến ${temperature}°C vượt ngưỡng ${settings.tempThreshold}°C (${formatTime(ts)}).`,
        });
    }

    async function checkMotionAlert({ present, ts }) {
        if (present !== true) return { sent: false, reason: "no_motion" };
        const settings = await settingsRepo.getSettings();
        if (!settings.motionAlert) return { sent: false, reason: "disabled" };

        return telegramService.sendAlert({
            type: "motion",
            chatId: settings.telegramChatId,
            text: `[SmartHome] Phát hiện chuyển động trong phòng lúc ${formatTime(ts)}.`,
        });
    }

    async function checkOfflineAlert({ device = "ESP32-S3", reason, ts } = {}) {
        const settings = await settingsRepo.getSettings();
        let detail = "mất kết nối";
        if (reason === "lwt") detail = "mất kết nối MQTT đột ngột (LWT)";
        else if (reason === "timeout") detail = "quá thời gian không phản hồi";

        return telegramService.sendAlert({
            type: "offline",
            chatId: settings.telegramChatId,
            text: `[SmartHome] Cảnh báo thiết bị: ${device} ${detail} lúc ${formatTime(ts)}.`,
        });
    }

    async function checkAnomalyAlert({ severity, message, ts } = {}) {
        if (severity !== "critical" || !message) {
            return { sent: false, reason: "not_critical" };
        }
        const settings = await settingsRepo.getSettings();
        return telegramService.sendAlert({
            type: "anomaly",
            chatId: settings.telegramChatId,
            text: `[SmartHome] Cảnh báo bất thường nghiêm trọng (${formatTime(ts)}): ${message}`,
        });
    }

    return { checkEnvAlert, checkForecastAlert, checkMotionAlert, checkOfflineAlert, checkAnomalyAlert };
}
