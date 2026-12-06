// NC-08 (Tùng): trang chatbot = cột trái (danh sách cuộc trò chuyện, lệnh gợi ý) + khung chat / tab "Trợ lý nhớ gì về bạn"
import { useEffect, useRef, useState } from "react";
import Card from "../../components/Card";
import ChatSidebar from "./ChatSidebar";
import MemoryPanel from "./MemoryPanel";
import SuggestionChip from "./SuggestionChip";
import { getChat, sendChat, sendFeedback } from "./chatApi";
import "./chat.css";

const SUGGESTED = ["Phòng đang bao nhiêu độ?", "Bật quạt", "Hôm nay phòng thế nào?", "1 tiếng qua nóng nhất lúc nào?"];
const GREETING = "Chào bạn! Mình có thể cho bạn biết nhiệt độ, độ ẩm, có ai trong phòng, hoặc bật/tắt quạt giúp bạn.";

export default function ChatView() {
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]); // { role, text, actions?, feedback?, index? }
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("chat");
  const [refreshKey, setRefreshKey] = useState(0); // tăng lên để cột trái tải lại danh sách
  const boxRef = useRef(null);

  // Luôn cuộn xuống tin mới nhất
  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight;
  }, [messages, pending, error]);

  const openChat = async (id) => {
    setTab("chat"); setError(null);
    try {
      const chat = await getChat(id);
      setConversationId(id);
      setMessages(chat.messages.map((m, index) => ({ ...m, index })));
    } catch (e) { setError(e.message); }
  };

  const newChat = () => { setConversationId(null); setMessages([]); setError(null); setTab("chat"); };

  const send = async (raw) => {
    const message = raw.trim();
    if (!message || pending) return;
    setTab("chat"); setError(null); setText("");
    setMessages((ms) => [...ms, { role: "user", text: message }]);
    setPending(true);
    try {
      const data = await sendChat(message, conversationId ?? undefined);
      setConversationId(data.conversationId);
      setMessages((ms) => [...ms, { role: "model", text: data.reply, actions: data.actions, index: data.messageIndex }]);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      // Server chưa lưu gì: bỏ tin vừa gửi, trả lại chữ vào ô nhập để gửi lại
      setMessages((ms) => ms.slice(0, -1));
      setText(message);
      setError(e.message);
    } finally {
      setPending(false);
    }
  };

  const rate = async (msg, value) => {
    const next = msg.feedback === value ? 0 : value; // bấm lại lần nữa = bỏ chấm
    setMessages((ms) => ms.map((m) => (m === msg ? { ...m, feedback: next || undefined } : m)));
    try { await sendFeedback(conversationId, msg.index, next); }
    catch { setMessages((ms) => ms.map((m) => (m.index === msg.index && m.role === "model" ? msg : m))); }
  };

  const tabs = (
    <span className="nc08-tabs">
      <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>Trò chuyện</button>
      <button className={tab === "memory" ? "on" : ""} onClick={() => setTab("memory")}>Trợ lý nhớ gì về bạn</button>
    </span>
  );

  return (
    <div className="row">
      <Card title="Cuộc trò chuyện" className="side">
        <ChatSidebar activeId={conversationId} refreshKey={refreshKey} onSelect={openChat} onNew={newChat}
          onDeleted={(id) => { if (id === conversationId) newChat(); }} />
        <h4>Lệnh gợi ý</h4>
        {SUGGESTED.map((s) => <button key={s} className="nc08-suggest" onClick={() => send(s)}>"{s}"</button>)}
      </Card>

      <Card title="Trợ lý SmartHome" className="chat" extra={tabs}>
        {tab === "memory" ? <MemoryPanel /> : (
          <>
            <SuggestionChip onUse={send} />
            <div className="msgs nc08-msgs" ref={boxRef}>
              {messages.length === 0 && <div className="bubble model">{GREETING}</div>}
              {messages.map((m, i) => (
                <div key={i} className={"nc08-msg " + m.role}>
                  <div className={"bubble " + m.role}>{m.text}</div>
                  {m.actions?.map((a, j) => (
                    <div key={j} className={"nc08-action" + (a.ok ? "" : " fail")}>{a.ok ? "✓" : "✗"} {a.text}</div>
                  ))}
                  {m.role === "model" && m.index !== undefined && conversationId && (
                    <div className="nc08-rate">
                      <button className={m.feedback === 1 ? "on" : ""} onClick={() => rate(m, 1)} title="Trả lời tốt">👍</button>
                      <button className={m.feedback === -1 ? "on" : ""} onClick={() => rate(m, -1)} title="Trả lời chưa tốt">👎</button>
                    </div>
                  )}
                </div>
              ))}
              {pending && <div className="bubble model muted">Đang trả lời…</div>}
              {error && <div className="bubble nc08-error">{error}</div>}
            </div>
            <div className="inputrow">
              <input value={text} maxLength={500} disabled={pending} placeholder="Nhập câu hỏi hoặc lệnh..."
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(text); }} />
              <button className="btn" disabled={pending || !text.trim()} onClick={() => send(text)}>Gửi</button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
