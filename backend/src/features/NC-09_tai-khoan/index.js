// NC-09 (K' Vớn): điểm nối mặc định dùng cấu hình chung (config.js + mongo.js) cho server.js
import { config } from "../../config.js";
import { getDb } from "../../db/mongo.js";
import { createUsersRepo } from "./usersRepo.js";
import { createAuthHelpers } from "./authMiddleware.js";
import { createAuthRouter } from "./authRoutes.js";

export const usersRepo = createUsersRepo({ getDb });
export const authHelpers = createAuthHelpers({
    getSecret: () => config.jwt?.secret,
    expiresIn: config.jwt?.expiresIn || "7d",
});
export const { requireAuth, verifyWsToken, signToken } = authHelpers;
export const authRouter = createAuthRouter({ usersRepo, authHelpers });

export default authRouter;
