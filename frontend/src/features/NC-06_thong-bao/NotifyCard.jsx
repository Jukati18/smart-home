// NC-06 (K' Vớn): thẻ "Cài đặt thông báo" trên Dashboard (chỉ quản lý ngưỡng nhiệt độ; Vắng nhà thuộc NC-02)
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import { apiGet, apiSend } from "../../lib/api";

export default function NotifyCard() {
  const [temp, setTemp] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet("/api/settings")
      .then((d) => alive && setTemp(String(d.tempThreshold ?? "")))
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setError("");
    setStatus("");
    const value = Number(temp);
    if (!Number.isFinite(value) || value < 0 || value > 60) {
      setError("Ngưỡng nhiệt độ phải từ 0 đến 60 °C.");
      return;
    }
    setSaving(true);
    try {
      const updated = await apiSend("/api/settings", "PUT", { tempThreshold: value });
      setTemp(String(updated.tempThreshold));
      setStatus("Đã lưu.");
    } catch (err) {
      setError(err.message || "Không lưu được cài đặt.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Cài đặt thông báo">
      <form onSubmit={save}>
        <p>
          Ngưỡng nhiệt độ:{" "}
          <input
            className="small"
            type="number"
            step="0.5"
            min="0"
            max="60"
            value={temp}
            onChange={(e) => setTemp(e.target.value)}
            placeholder="__"
          />{" "}
          °C{" "}
          <button type="submit" className="btn" disabled={saving}>
            {saving ? "..." : "Lưu"}
          </button>
        </p>
        {error && <p style={{ color: "#c0392b", margin: "6px 0 0" }}>{error}</p>}
        {status && <p className="muted" style={{ margin: "6px 0 0" }}>{status}</p>}
      </form>
    </Card>
  );
}
