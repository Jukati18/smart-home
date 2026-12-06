// NC-08 (Tùng): thẻ gợi ý theo thói quen/sở thích (ví dụ "Phòng 29.5 °C... Bật quạt nhé?")
// Backend tính bằng luật đơn giản, không gọi Gemini. Bấm vào thì gửi lệnh như người dùng tự gõ.
import { useEffect, useState } from "react";
import { getSuggestion } from "./chatApi";

const REFRESH_MS = 60000;

export default function SuggestionChip({ onUse }) {
  const [suggestion, setSuggestion] = useState(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true; // tránh set state khi component đã bị gỡ
    const load = () => getSuggestion().then((d) => alive && setSuggestion(d.suggestion)).catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  if (!suggestion || hidden) return null;
  return (
    <div className="nc08-chip">
      <span>💡 {suggestion.text}</span>
      <button className="btn" onClick={() => { setHidden(true); onUse(suggestion.command); }}>{suggestion.command}</button>
      <button className="linkbtn" title="Ẩn" onClick={() => setHidden(true)}>✕</button>
    </div>
  );
}
