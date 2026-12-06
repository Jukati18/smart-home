// NC-08 (Tùng): tab "Trợ lý nhớ gì về bạn": xem/sửa sở thích, xóa ghi nhớ, xem thói quen và thống kê 👍/👎
import { useEffect, useState } from "react";
import { clearMemories, deleteMemory, getFeedbackStats, getProfile, setPreference } from "./chatApi";

const PERIOD_NAMES = { morning: "Sáng", afternoon: "Chiều", evening: "Tối" };

function PreferenceRow({ name, info, value, onSaved }) {
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState(null);
  useEffect(() => { setDraft(value ?? ""); }, [value]);

  const save = async (v) => {
    try { await setPreference(name, v === "" ? null : v); setError(null); onSaved(); }
    catch (e) { setError(e.message); }
  };

  const input = name === "replyStyle" ? (
    <select value={draft} onChange={(e) => { setDraft(e.target.value); save(e.target.value); }}>
      <option value="">(chưa chọn)</option><option value="ngắn">ngắn</option><option value="chi tiết">chi tiết</option>
    </select>
  ) : (
    <input className={name === "addressAs" ? "" : "small"} value={draft} placeholder={info.hint}
      type={name === "addressAs" ? "text" : "number"}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => String(draft) !== String(value ?? "") && save(draft)}
      onKeyDown={(e) => e.key === "Enter" && e.target.blur()} />
  );

  return (
    <div className="field">
      <span>{info.label}{error && <><br /><small className="nc08-errtext">{error}</small></>}</span>
      {input}
    </div>
  );
}

export default function MemoryPanel() {
  const [profile, setProfile] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = () => {
    getProfile().then((p) => { setProfile(p); setError(null); }).catch((e) => setError(e.message));
    getFeedbackStats().then(setStats).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  const removeOne = async (id) => {
    try { await deleteMemory(id); } catch (e) { setError(e.message); }
    load();
  };
  const removeAll = async () => {
    setConfirmClear(false);
    try { await clearMemories(); } catch (e) { setError(e.message); }
    load();
  };

  if (error) return <p className="muted">{error}</p>;
  if (!profile) return <p className="muted">Đang tải…</p>;
  const { preferences, memories, habits, labels } = profile;

  return (
    <div className="nc08-memory">
      <h4>Sở thích</h4>
      <p className="muted">Bạn có thể sửa ở đây, hoặc nói với trợ lý (ví dụ "gọi mình là Tùng", "mình thích phòng 26 đến 28 độ").</p>
      {Object.entries(labels).map(([name, info]) => (
        <PreferenceRow key={name} name={name} info={info} value={preferences[name]} onSaved={load} />
      ))}

      <h4>Ghi nhớ ({memories.length})</h4>
      {memories.length === 0 ? <p className="muted">Chưa có. Nói "nhớ giúp mình là…" để trợ lý ghi nhớ.</p> : (
        <ul className="list">
          {memories.map((m) => (
            <li key={m.id} className="field">
              <span>{m.text} <small className="muted">({new Date(m.createdAt).toLocaleDateString("vi-VN")})</small></span>
              <button className="linkbtn" title="Xóa" onClick={() => removeOne(m.id)}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {memories.length > 0 && (confirmClear
        ? <p>Xóa hết ghi nhớ? <button className="linkbtn accent" onClick={removeAll}>Có</button>{" "}
            <button className="linkbtn" onClick={() => setConfirmClear(false)}>Không</button></p>
        : <button className="btn" onClick={() => setConfirmClear(true)}>Xóa hết ghi nhớ</button>)}

      <h4>Thói quen của phòng</h4>
      <p className="muted">Tự tính từ nhật ký {habits?.days ?? 14} ngày gần nhất, cần ít nhất 5 lần mới kết luận.</p>
      {!habits?.fanOnTemp && !habits?.fanOnHours && !habits?.curtainByPeriod ? <p className="muted">Chưa đủ dữ liệu.</p> : (
        <ul className="list">
          {habits.fanOnTemp && <li>Thường bật quạt khi phòng khoảng <b>{habits.fanOnTemp.median} °C</b> ({habits.fanOnTemp.n} lần)</li>}
          {habits.fanOnHours && <li>Thường bật quạt lúc <b>{habits.fanOnHours.hours.map((h) => h + "h").join(", ")}</b> ({habits.fanOnHours.n} lần)</li>}
          {habits.curtainByPeriod && Object.entries(habits.curtainByPeriod).map(([p, v]) => (
            <li key={p}>{PERIOD_NAMES[p]}: thường mở rèm <b>{v.median}%</b> ({v.n} lần)</li>
          ))}
        </ul>
      )}

      <h4>Đánh giá câu trả lời</h4>
      {!stats || stats.total === 0 ? <p className="muted">Chưa có đánh giá. Bấm 👍/👎 dưới câu trả lời của trợ lý.</p>
        : <p>{stats.total} câu được chấm: 👍 {stats.up}, 👎 {stats.down} (tỉ lệ hài lòng {stats.upRate}%)</p>}
    </div>
  );
}
