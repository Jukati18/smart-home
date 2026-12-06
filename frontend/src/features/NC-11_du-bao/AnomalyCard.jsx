// NC-11 (Tùng): thẻ "Bất thường gần đây" – tải lại danh sách mỗi khi WebSocket báo có bất thường mới
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";
import { getAnomalies } from "./forecastApi";
import { dayTime } from "./format";
import "./forecast.css";

export default function AnomalyCard() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const live = useSocket("anomaly");

  useEffect(() => {
    getAnomalies(5).then((d) => { setItems(d); setError(null); }).catch(() => setError("Không đọc được danh sách bất thường."));
  }, [live]);

  return (
    <Card title="Bất thường gần đây">
      {error && <p className="muted">{error}</p>}
      {!error && items === null && <p className="muted">Đang tải…</p>}
      {items?.length === 0 && <p className="muted">Chưa phát hiện bất thường nào.</p>}
      {items?.length > 0 && (
        <ul className="nc11-list">
          {items.map((a) => (
            <li key={a.id} className={a.severity}>
              <span className="nc11-time">{dayTime(a.ts)}</span> {a.message}
              {!a.endedAt && <span className="nc11-tag">đang diễn ra</span>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
