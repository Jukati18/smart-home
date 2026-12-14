// Hook nhận dữ liệu realtime từ backend qua WebSocket (gắn JWT của NC-09). NC-10 (Việt) + NC-09 (K' Vớn)
// Dùng: const d = useSocket("env") -> d là tin mới nhất loại "env" (hoặc null nếu chưa có)
// Cả trang dùng CHUNG MỘT kết nối; mỗi component chỉ đăng ký loại tin mình cần
import { useEffect, useState } from "react";

const URL = import.meta.env.VITE_WS_URL || "ws://localhost:3000/ws";

const listeners = new Set(); // { type, set } của các component đang hiển thị
const latest = {};           // tin mới nhất theo type, cho component gắn vào sau
let ws = null;
let timer = null;

function connect() {
    const token = localStorage.getItem("token");
    if (!token) return;
    const sep = URL.includes("?") ? "&" : "?";
    ws = new WebSocket(`${URL}${sep}token=${encodeURIComponent(token)}`);
    ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        latest[m.type] = m;
        listeners.forEach((l) => { if (l.type === m.type) l.set(m); });
    };
    ws.onclose = (e) => {
        ws = null;
        if (e.code === 4001) { // token sai hoặc hết hạn
            localStorage.removeItem("token");
            if (window.location.pathname !== "/login") window.location.assign("/login");
            return;
        }
        timer = setTimeout(connect, 3000); // rớt mạng thì nối lại
    };
}

// Component cuối cùng rời đi (đổi trang, đăng xuất) thì đóng kết nối và xoá bộ nhớ
function disconnect() {
    clearTimeout(timer);
    if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(); ws = null; }
    Object.keys(latest).forEach((k) => delete latest[k]);
}

export default function useSocket(type) {
    const [data, setData] = useState(() => latest[type] ?? null);
    useEffect(() => {
        const listener = { type, set: setData };
        listeners.add(listener);
        if (latest[type]) setData(latest[type]);
        if (listeners.size === 1) connect(); // người đăng ký đầu tiên mở kết nối
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0) disconnect();
        };
    }, [type]);
    return data;
}
