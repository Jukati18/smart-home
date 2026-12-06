// NC-08 (Tùng): danh sách cuộc trò chuyện đã lưu: mở lại, đổi tên, xóa
import { useEffect, useState } from "react";
import { deleteChat, listChats, renameChat } from "./chatApi";

export default function ChatSidebar({ activeId, refreshKey, onSelect, onNew, onDeleted }) {
  const [chats, setChats] = useState([]);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);   // { id, title } khi đang đổi tên
  const [confirming, setConfirming] = useState(null); // id đang hỏi "Xóa?"

  const load = () => listChats().then((d) => { setChats(d.items); setError(null); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [refreshKey]);

  const saveTitle = async () => {
    const title = editing.title.trim();
    if (title) {
      try { await renameChat(editing.id, title); } catch (e) { setError(e.message); }
    }
    setEditing(null);
    load();
  };

  const remove = async (id) => {
    setConfirming(null);
    try { await deleteChat(id); onDeleted(id); } catch (e) { setError(e.message); }
    load();
  };

  return (
    <div>
      <button className="btn full" onClick={onNew}>+ Trò chuyện mới</button>
      {error && <p className="muted">{error}</p>}
      {chats.length === 0 && !error && <p className="muted">Chưa có cuộc trò chuyện nào.</p>}
      <ul className="list nc08-chats">
        {chats.map((c) => (
          <li key={c._id} className={c._id === activeId ? "on" : ""}>
            {editing?.id === c._id ? (
              <input autoFocus value={editing.title} maxLength={60}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                onBlur={saveTitle} onKeyDown={(e) => e.key === "Enter" && saveTitle()} />
            ) : confirming === c._id ? (
              <span>Xóa? <button className="linkbtn accent" onClick={() => remove(c._id)}>Có</button>{" "}
                <button className="linkbtn" onClick={() => setConfirming(null)}>Không</button></span>
            ) : (
              <>
                <button className="linkbtn nc08-title" onClick={() => onSelect(c._id)} title={c.title}>{c.title}</button>
                <span className="nc08-tools">
                  <button className="linkbtn" title="Đổi tên" onClick={() => setEditing({ id: c._id, title: c.title })}>✎</button>
                  <button className="linkbtn" title="Xóa" onClick={() => setConfirming(c._id)}>✕</button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
