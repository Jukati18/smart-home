// Hàm gọi REST API backend. NC-10 (Việt)
const BASE = import.meta.env.VITE_API_URL || "http://localhost:3000";

export async function apiGet(path) {
    const res = await fetch(BASE + path);
    if (!res.ok) throw new Error("API lỗi " + res.status);
    return res.json();
}

// Send JSON to the backend (PUT/POST). NC-10 (Viet)
export async function apiSend(path, method, body) {
    const res = await fetch(BASE + path, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error("API lỗi " + res.status);
    return res.json();
}