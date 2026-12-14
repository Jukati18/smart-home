// NC-01 (Tùng): thẻ hiển thị trạng thái đèn LED WS2812 (điều khiển bằng giọng nói offline trên ESP32-S3).
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";

export default function LightCard() {
  const light = useSocket("light");
  const device = useSocket("device");
  const offline = device && device.online === false;

  return (
    <Card title="Đèn LED">
      <div style={{ opacity: offline ? 0.55 : 1 }}>
        {!light ? (
          <p className="muted">Chưa có dữ liệu</p>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              style={{
                width: 18,
                height: 18,
                borderRadius: "50%",
                display: "inline-block",
                backgroundColor: light.on ? light.color : "#334155",
                border: "1px solid #94a3b8",
              }}
              title={light.color}
            />
            <strong>{light.on ? "Bật" : "Tắt"}</strong>
            {light.on && <span className="muted">({light.color})</span>}
          </div>
        )}
        <p className="muted" style={{ marginTop: 8 }}>
          {offline
            ? "ESP32 mất kết nối – trạng thái có thể đã cũ"
            : "Điều khiển bằng giọng nói, chạy offline trên ESP32"}
        </p>
      </div>
    </Card>
  );
}
