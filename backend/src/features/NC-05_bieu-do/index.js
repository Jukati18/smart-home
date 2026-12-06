// NC-05 (K' Vớn): điểm nối mặc định dùng getDb() + requireAuth cho server.js
import { getDb } from "../../db/mongo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js";
import { createReadingsRepo } from "./readingsRepo.js";
import { createReadingsRouter } from "./readingsRoutes.js";

export const readingsRepo = createReadingsRepo({ getDb });
export const readingsRouter = createReadingsRouter({ readingsRepo, requireAuth });

export default readingsRouter;
