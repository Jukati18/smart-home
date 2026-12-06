// NC-08 (Tùng): gọi API chatbot + hồ sơ cá nhân hoá
// Dùng lib/api.js (tự gắn JWT của NC-09, hết phiên thì về trang đăng nhập); chỉ đổi lỗi mất mạng thành câu dễ hiểu
import { apiGet, apiSend } from "../../lib/api";

async function request(path, method = "GET", body) {
  try {
    return method === "GET" ? await apiGet(path) : await apiSend(path, method, body);
  } catch (e) {
    if (e instanceof TypeError) throw new Error("Không kết nối được máy chủ."); // fetch lỗi mạng
    throw e; // giữ câu báo lỗi tiếng Việt backend trả về ({ error })
  }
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
