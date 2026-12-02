// NC-06 (K' Von): "Notification settings" card on the Dashboard (temperature threshold)
// CHANGED (Viet): removed the "Vắng nhà" switch; it now lives on the Settings page (NC-02 AutoOffToggle)
// TODO: read/write settings via /api/settings
import { useState } from "react";
import Card from "../../components/Card";
export default function NotifyCard() {
  const [temp, setTemp] = useState("");
  return (
    <Card title="Cài đặt thông báo">
      <p>Ngưỡng nhiệt độ: <input className="small" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="__" /> °C</p>
    </Card>
  );
}