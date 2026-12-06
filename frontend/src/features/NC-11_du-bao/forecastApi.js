// NC-11 (Tùng): gọi API dự báo / bất thường. K' Vớn (NC-05) dùng getForecastHistory để vẽ "dự báo đã đưa ra vs thực tế"
import { apiGet } from "../../lib/api";

export const getForecast = () => apiGet("/api/forecast");
export const getForecastHistory = (range) => apiGet(`/api/forecast/history?range=${encodeURIComponent(range)}`); // 1h | 24h | 7d
export const getAnomalies = (limit = 10) => apiGet(`/api/anomalies?limit=${limit}`);
