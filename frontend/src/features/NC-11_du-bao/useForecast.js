// NC-11 (Tùng): hook lấy dự báo mới nhất. Đọc API 1 lần khi mở trang, sau đó cập nhật mỗi phút qua WebSocket "forecast".
// Dùng (NC-05 vẽ đường dự báo): const { forecast } = useForecast();
//   forecast.base = { temperature, humidity } tại forecast.ts (điểm thật cuối cùng, để nối đường)
//   forecast.points = [{ h, ts, predicted, low, high }]  (h = 5…30 phút; low/high = dải ±2σ)
//   forecast.stale = true khi worker không chạy -> không vẽ
import { useEffect, useState } from "react";
import useSocket from "../../hooks/useSocket";
import { getForecast } from "./forecastApi";

export default function useForecast() {
  const [forecast, setForecast] = useState(null);
  const [error, setError] = useState(null);
  const live = useSocket("forecast");

  useEffect(() => {
    getForecast().then(setForecast).catch(() => setError("Không đọc được dự báo."));
  }, []);
  useEffect(() => { if (live) { setForecast(live); setError(null); } }, [live]);

  return { forecast, error };
}
