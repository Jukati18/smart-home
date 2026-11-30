// Hàm gọi REST API backend. NC-10 (Việt)
const BASE = import.meta.env.VITE_API_URL || "http://localhost:3000";

export async function apiGet(path) {
    const res = await fetch(BASE + path);
    if (!res.ok) throw new Error("API lỗi " + res.status);
    return res.json();
}