// CB-03 (K' Vớn): khởi tạo dịch vụ & REST router rèm dùng config.js + logEvent + requireAuth
import { config } from "../../config.js";
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js";
import { createCurtainService } from "./curtainService.js";
import { createCurtainRouter } from "./curtainRoutes.js";

let activeCurtainService = null; // tham chiếu dùng chung cho Chatbot NC-08 sau khi server.js gọi initCurtainFeature

export function initCurtainFeature({ mqttClient, broadcast } = {}) {
    const curtainService = createCurtainService({
        mqttClient,
        broadcast,
        logEventFn: logEvent,
        topicCmd: config.topics.curtain,
    });
    activeCurtainService = curtainService;
    const curtainRouter = createCurtainRouter({ curtainService, requireAuth });
    return {
        curtainService,
        curtainRouter,
        handleCurtainStatus: curtainService.handleCurtainStatus,
    };
}

export function getCurtainStatus() {
    return activeCurtainService ? activeCurtainService.getStatus() : null;
}

export function setCurtain(percent, source = "Website") {
    if (!activeCurtainService) {
        const err = new Error("Dịch vụ rèm chưa được khởi tạo");
        err.status = 503;
        throw err;
    }
    return activeCurtainService.setCurtain(percent, { source });
}
