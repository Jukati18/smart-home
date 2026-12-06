// NC-11 (Tùng): thẻ "Dự báo 30 phút tới" trên Dashboard – nhiệt độ hiện tại → dự báo, kèm sai số để người xem biết độ tin cậy
import Card from "../../components/Card";
import useForecast from "./useForecast";
import { fmt1, fmt2, hhmm } from "./format";
import "./forecast.css";

const TREND = 0.15; // °C; thay đổi nhỏ hơn coi như giữ nguyên (cảm biến làm tròn 0,1°C)

export default function ForecastCard() {
  const { forecast: f, error } = useForecast();

  let body;
  if (error) body = <p className="muted">{error}</p>;
  else if (!f) body = <p className="muted">Đang tải…</p>;
  else if (f.stale || !f.points.length) body = <p className="muted">Chưa có dự báo (worker NC-11 chưa chạy hoặc mất dữ liệu cảm biến).</p>;
  else {
    const p = f.points[f.points.length - 1];
    const diff = p.predicted - f.base.temperature;
    const arrow = diff > TREND ? "↑" : diff < -TREND ? "↓" : "→";
    const live = f.live24h && f.live24h.n >= 30 ? f.live24h : null; // ít hơn 30 lần chấm thì chưa đủ để nói
    body = (
      <>
        <p className="big">{fmt1(f.base.temperature)}°C {arrow} {fmt1(p.predicted)}°C</p>
        <p className="muted">Lúc {hhmm(p.ts)}, khả năng trong khoảng {fmt1(p.low)}–{fmt1(p.high)}°C</p>
        <p className="muted nc11-small">
          {live
            ? <>Sai số 24 giờ qua: {fmt2(live.mae)}°C (đoán giữ nguyên: {fmt2(live.baselineMae)}°C)</>
            : <>Sai số khi kiểm thử: {fmt2(f.model.mae30)}°C (đoán giữ nguyên: {fmt2(f.model.baselineMae30)}°C)</>}
        </p>
        {!f.model.betterThanBaseline && <p className="nc11-warn">Độ tin cậy thấp: model chưa tốt hơn cách đoán giữ nguyên, cần thêm dữ liệu.</p>}
      </>
    );
  }
  return <Card title="Dự báo 30 phút tới">{body}</Card>;
}
