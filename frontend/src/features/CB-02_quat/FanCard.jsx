// CB-02 (Tùng): công tắc Bật/Tắt quạt
// Bấm -> POST /api/fan { on } -> backend publish smarthome/cmd/fan. Trạng thái đồng bộ qua WebSocket (type "fan"),
// nên bật từ chatbot hay tự tắt khi vắng người (NC-02) thì công tắc cũng tự đổi.
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import useSocket from "../../hooks/useSocket";
import { apiGet, apiSend } from "../../lib/api";

export default function FanCard() {
  const [on, setOn] = useState(false);
  const [error, setError] = useState(null);
  const live = useSocket("fan");

  useEffect(() => {
    apiGet("/api/fan").then((d) => setOn(d.on)).catch(() => setError("Không đọc được trạng thái quạt."));
  }, []);
  useEffect(() => { if (live) setOn(live.on); }, [live]);

  const toggle = async (checked) => {
    setOn(checked); // đổi giao diện trước cho nhanh
    try { await apiSend("/api/fan", "POST", { on: checked }); setError(null); }
    catch { setOn(!checked); setError("Không gửi được lệnh, hãy thử lại."); } // hoàn tác nếu server từ chối
  };

  return (
    <Card title="Quạt">
      <label className="switch"><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /><span /></label>
      <span> {on ? "Bật" : "Tắt"}</span>
      {error && <p className="muted">{error}</p>}
    </Card>
  );
}
