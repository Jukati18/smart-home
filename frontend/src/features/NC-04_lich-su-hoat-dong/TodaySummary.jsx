// NC-04 (Việt): "Tổng quan hôm nay" lấy từ /api/summary/today (backend tính bằng aggregation MongoDB)
import Card from "../../components/Card";
import useApi from "../../hooks/useApi";

export default function TodaySummary() {
  const { data: s } = useApi("/api/summary/today", 30000);
  return (
    <Card title="Tổng quan hôm nay" className="side">
      <p className="muted">Nhiệt độ trung bình</p><p className="big">{s?.avgTemperature ?? "__"} °C</p>
      <p className="muted">Độ ẩm trung bình</p><p className="big">{s?.avgHumidity ?? "__"} %</p>
      <hr /><p>Điều khiển thiết bị: {s?.controlCount ?? "__"} lượt</p><p>Phát hiện chuyển động: {s?.motionCount ?? "__"} lần</p>
    </Card>
  );
}