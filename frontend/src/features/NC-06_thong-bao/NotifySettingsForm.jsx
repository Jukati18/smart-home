// NC-06 (K' Vớn): trang Cài đặt - ngưỡng nhiệt độ, độ ẩm, cảnh báo chuyển động và Telegram Chat ID
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import { apiGet, apiSend } from "../../lib/api";

const INITIAL = { tempThreshold: "", humidityThreshold: "", motionAlert: false, telegramChatId: "" };

export default function NotifySettingsForm() {
  const [saved, setSaved] = useState(INITIAL);
  const [form, setForm] = useState(INITIAL);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    apiGet("/api/settings")
      .then((d) => {
        if (!alive) return;
        const next = {
          tempThreshold: String(d.tempThreshold ?? ""),
          humidityThreshold: String(d.humidityThreshold ?? ""),
          motionAlert: Boolean(d.motionAlert),
          telegramChatId: d.telegramChatId || "",
        };
        setSaved(next);
        setForm(next);
      })
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, []);

  const reset = () => {
    setForm(saved);
    setError("");
    setMessage("");
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const updated = await apiSend("/api/settings", "PUT", {
        tempThreshold: Number(form.tempThreshold),
        humidityThreshold: Number(form.humidityThreshold),
        motionAlert: form.motionAlert,
        telegramChatId: form.telegramChatId,
      });
      const next = {
        tempThreshold: String(updated.tempThreshold),
        humidityThreshold: String(updated.humidityThreshold),
        motionAlert: Boolean(updated.motionAlert),
        telegramChatId: updated.telegramChatId || "",
      };
      setSaved(next);
      setForm(next);
      setMessage("Đã lưu cài đặt thông báo.");
    } catch (err) {
      setError(err.message || "Không lưu được cài đặt.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Thông báo và cảnh báo">
      <form onSubmit={onSubmit}>
        <p className="muted">Cài đặt dùng chung cho phòng. Hệ thống gửi cảnh báo Telegram khi vượt ngưỡng đã chọn.</p>
        <div className="field">
          <span>Ngưỡng nhiệt độ</span>
          <span>
            <input
              className="small"
              type="number"
              step="0.5"
              min="0"
              max="60"
              value={form.tempThreshold}
              onChange={(e) => setForm({ ...form, tempThreshold: e.target.value })}
              placeholder="__"
              disabled={loading}
              required
            />{" "}
            °C
          </span>
        </div>
        <div className="field">
          <span>Ngưỡng độ ẩm</span>
          <span>
            <input
              className="small"
              type="number"
              step="1"
              min="0"
              max="100"
              value={form.humidityThreshold}
              onChange={(e) => setForm({ ...form, humidityThreshold: e.target.value })}
              placeholder="__"
              disabled={loading}
              required
            />{" "}
            %
          </span>
        </div>
        <div className="field">
          <span>Cảnh báo chuyển động</span>
          <span>
            <label className="switch">
              <input
                type="checkbox"
                checked={form.motionAlert}
                onChange={(e) => setForm({ ...form, motionAlert: e.target.checked })}
                disabled={loading}
              />
              <span />
            </label>{" "}
            {form.motionAlert ? "Bật" : "Tắt"}
          </span>
        </div>
        <div className="field">
          <span>Telegram Chat ID (tùy chọn)</span>
          <input
            value={form.telegramChatId}
            onChange={(e) => setForm({ ...form, telegramChatId: e.target.value })}
            placeholder="Mặc định theo cấu hình server"
            disabled={loading}
          />
        </div>
        {error && <p style={{ color: "#c0392b" }}>{error}</p>}
        {message && <p className="muted">{message}</p>}
        <div className="actions">
          <button type="button" className="btn" onClick={reset} disabled={loading || saving}>Hủy</button>
          <button type="submit" className="btn primary" disabled={loading || saving}>
            {saving ? "Đang lưu..." : "Lưu cài đặt"}
          </button>
        </div>
      </form>
    </Card>
  );
}
