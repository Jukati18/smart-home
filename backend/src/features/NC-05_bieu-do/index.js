// NC-05 (K' Vớn): điểm nối mặc định dùng getDb() + requireAuth + đường dự báo NC-11 cho server.js
import { getDb } from "../../db/mongo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js";
import { getLatestForecast } from "../NC-11_du-bao/forecastRepo.js"; // NC-11
import { createReadingsRepo } from "./readingsRepo.js";
import { createForecastProvider, createReadingsRouter } from "./readingsRoutes.js";

export { createForecastProvider };
export const readingsRepo = createReadingsRepo({ getDb });
export const readingsRouter = createReadingsRouter({
    readingsRepo,
    requireAuth,
    getForecast: createForecastProvider(getLatestForecast),
});

export default readingsRouter;
