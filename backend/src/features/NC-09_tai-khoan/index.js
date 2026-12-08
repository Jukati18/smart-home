// NC-09 (K' Vớn): điểm nối mặc định dùng cấu hình chung (config.js + mongo.js) cho server.js
import { config } from "../../config.js";
import { getDb } from "../../db/mongo.js";
import { createUsersRepo } from "./usersRepo.js";
import { createInvitesRepo } from "./invitesRepo.js";
import { createOtpRepo } from "./otpRepo.js";
import { createOtpMailer } from "./mailer.js";
import { createAuthHelpers } from "./authMiddleware.js";
import { createAuthRouter } from "./authRoutes.js";

export const usersRepo = createUsersRepo({ getDb });
export const invitesRepo = createInvitesRepo({ getDb });
export const otpRepo = createOtpRepo({ getDb });
export const otpMailer = createOtpMailer({ getSmtpConfig: () => config.smtp });
export const authHelpers = createAuthHelpers({
    getSecret: () => config.jwt?.secret,
    expiresIn: config.jwt?.expiresIn || "7d",
});
export const { requireAuth, verifyWsToken, signToken } = authHelpers;
export const authRouter = createAuthRouter({
    usersRepo,
    invitesRepo,
    otpRepo,
    otpMailer,
    authHelpers,
    getDeviceClaimCode: () => config.deviceClaimCode,
});

export default authRouter;
