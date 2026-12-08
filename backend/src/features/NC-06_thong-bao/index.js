// NC-06 (K' Vớn): điểm nối mặc định dùng config.js + getDb() + requireAuth cho server.js
import { config } from "../../config.js";
import { getDb } from "../../db/mongo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js";
import { createSettingsRepo } from "./settingsRepo.js";
import { createSettingsRouter } from "./settingsRoutes.js";
import { createTelegramService, DEFAULT_COOLDOWN_MS } from "./telegramService.js";
import { createAlertService } from "./alertService.js";
import { createDeviceHealthTracker } from "./deviceHealth.js";

export const settingsRepo = createSettingsRepo({ getDb });
export const settingsRouter = createSettingsRouter({ settingsRepo, requireAuth });
export const telegramService = createTelegramService({
    getBotToken: () => config.telegram?.botToken,
    getDefaultChatId: () => config.telegram?.chatId,
    getCooldownMs: () => config.alert?.cooldownMs ?? DEFAULT_COOLDOWN_MS,
});
export const alertService = createAlertService({ settingsRepo, telegramService });
export const { checkEnvAlert, checkForecastAlert, checkMotionAlert, checkOfflineAlert, checkAnomalyAlert } = alertService;
export { createDeviceHealthTracker };

export default settingsRouter;
