// NC-02 (Viet): "Away mode" switch. When ON and nobody is detected for 10 minutes,
// the backend turns off ALL devices. The switch is saved immediately (no Save button).
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import { apiGet, apiSend } from "../../lib/api";

export default function AutoOffToggle() {
  const [on, setOn] = useState(true);
  const [error, setError] = useState(null);

  // Read the current value from the backend once, when the page opens
  useEffect(() => {
    apiGet("/api/presence/auto-off").then((d) => setOn(d.enabled)).catch((e) => setError(e.message));
  }, []);

  const toggle = async (checked) => {
    setOn(checked); // update the UI first so it feels instant
    try { await apiSend("/api/presence/auto-off", "PUT", { enabled: checked }); setError(null); }
    catch { setOn(!checked); setError("Không lưu được, hãy thử lại."); } // undo if the server refused
  };

  return (
    <Card title="Chế độ Vắng nhà">
      <p className="muted">Nếu không có chuyển động trong 10 phút, hệ thống tự động tắt tất cả thiết bị.</p>
      <div className="field"><span>Tự động tắt thiết bị</span>
        <span><label className="switch"><input type="checkbox" checked={on} onChange={(e) => toggle(e.target.checked)} /><span /></label> {on ? "Bật" : "Tắt"}</span>
      </div>
      {error && <p className="muted">{error}</p>}
    </Card>
  );
}