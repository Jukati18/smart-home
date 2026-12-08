// Hàm gọi REST API backend (tích hợp JWT từ NC-09). NC-10 (Việt) + NC-09 (K' Vớn)
const BASE = import.meta.env.VITE_API_URL || "http://localhost:3000";

async function parseJson(res) {
    return res.json().catch(() => ({}));
}

// Dùng cho các API công khai (/api/auth/*): không gắn token, không tự chuyển trang khi 401
export async function apiPublicGet(path) {
    const res = await fetch(BASE + path);
    const data = await parseJson(res);
    if (!res.ok) throw new Error(data.error || "API lỗi " + res.status);
    return data;
}

export async function apiPublicPost(path, body) {
    const res = await fetch(BASE + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await parseJson(res);
    if (!res.ok) throw new Error(data.error || "API lỗi " + res.status);
    return data;
}

async function request(path, options = {}) {
    const token = localStorage.getItem("token");
    const headers = { ...options.headers };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(BASE + path, { ...options, headers });
    if (res.status === 401) {
        localStorage.removeItem("token");
        if (window.location.pathname !== "/login") {
            window.location.assign("/login");
        }
        throw new Error("Phiên đăng nhập đã hết hạn");
    }

    const data = await parseJson(res);
    if (!res.ok) throw new Error(data.error || "API lỗi " + res.status);
    return data;
}

export function apiGet(path) {
    return request(path);
}

// Send JSON to the backend (PUT/POST). NC-10 (Viet)
export function apiSend(path, method, body) {
    return request(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}
