// NC-08 (Tùng): gọi API chatbot + hồ sơ cá nhân hoá
// Viết riêng thay vì dùng lib/api.js vì cần đọc câu báo lỗi tiếng Việt backend trả về ({ error })
const BASE = import.meta.env.VITE_API_URL || "http://localhost:3000";

async function request(path, method = "GET", body) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Không kết nối được máy chủ.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi " + res.status);
  return data;
}

export const sendChat = (message, conversationId) => request("/api/chat", "POST", { message, conversationId });
export const listChats = () => request("/api/chats");
export const getChat = (id) => request(`/api/chats/${id}`);
export const renameChat = (id, title) => request(`/api/chats/${id}`, "PATCH", { title });
export const deleteChat = (id) => request(`/api/chats/${id}`, "DELETE");
export const sendFeedback = (id, messageIndex, value) => request(`/api/chats/${id}/feedback`, "POST", { messageIndex, value });
export const getFeedbackStats = () => request("/api/chats/stats/feedback");

export const getProfile = () => request("/api/profile");
export const setPreference = (key, value) => request("/api/profile/preferences", "PUT", { key, value });
export const deleteMemory = (id) => request(`/api/profile/memories/${id}`, "DELETE");
export const clearMemories = () => request("/api/profile/memories", "DELETE");
export const getSuggestion = () => request("/api/profile/suggestion");
