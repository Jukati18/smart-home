// CB-01 (Việt): thẻ nhiệt độ, độ ẩm theo thời gian thực (nhận qua WebSocket)
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";
import useStale from "../../hooks/useStale";

export default function TempHumidityCard() {
  const d = useSocket("env"); // null = chưa có dữ liệu
  const warning = useStale(d);
  const temp = d?.temperature ?? null, humidity = d?.humidity ?? null;
  return (
    <Card title="Nhiệt độ, độ ẩm">
      <p className={warning ? "big muted" : "big"}>{temp ?? "__"}°C · {humidity ?? "__"}%</p>
      {warning && <p className="muted">⚠ {warning}{d && ` (lần cuối ${new Date(d.ts).toLocaleTimeString("vi-VN")})`}</p>}
    </Card>
  );
}
