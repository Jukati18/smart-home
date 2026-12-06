// CB-03 (K' Vớn): khởi tạo dịch vụ & REST router rèm dùng config.js + logEvent + requireAuth
import { config } from "../../config.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js";
import { createCurtainService } from "./curtainService.js";
import { createCurtainRouter } from "./curtainRoutes.js";

export function initCurtainFeature({ mqttClient, broadcast } = {}) {
    const curtainService = createCurtainService({
        mqttClient,
        broadcast,
        logEventFn: logEvent,
        topicCmd: config.topics.curtain,
    });
    const curtainRouter = createCurtainRouter({ curtainService, requireAuth });
    return {
        curtainService,
        curtainRouter,
        handleCurtainStatus: curtainService.handleCurtainStatus,
    };
}
