// NC-08 (Tùng): giữ prompt ngắn khi hội thoại dài
// Gửi cho Gemini: bản tóm tắt phần cũ + các tin gần nhất. Khi có hơn TRIGGER tin chưa tóm tắt,
// gộp phần cũ (trừ KEEP_RECENT tin cuối) vào bản tóm tắt. Chạy SAU khi đã trả lời nên người dùng không phải chờ.
import { generate } from "./geminiClient.js";
import { getChat, saveSummary } from "./chatsRepo.js";

const KEEP_RECENT = 10;
const TRIGGER = 20;
const MAX_HISTORY = 30; // phòng khi tóm tắt bị lỗi nhiều lần: không bao giờ gửi quá 30 tin
const summarizing = new Set(); // chặn chạy trùng song song trên cùng 1 cuộc trò chuyện

// Các tin cần gửi cho Gemini (chưa gồm câu hỏi mới). Gemini yêu cầu hội thoại bắt đầu bằng lượt của người dùng
export function historyForPrompt(chat) {
    const start = Math.max(chat.summarizedCount, chat.messages.length - MAX_HISTORY);
    const msgs = chat.messages.slice(start).map(({ role, text }) => ({ role, text }));
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    return msgs;
}

export async function maybeSummarize(userId, chatId) {
    const key = String(chatId);
    if (summarizing.has(key)) return;
    summarizing.add(key);
    try {
        const chat = await getChat(userId, key);
        if (!chat || chat.messages.length - chat.summarizedCount <= TRIGGER) return;

        const upTo = chat.messages.length - KEEP_RECENT;
        const transcript = chat.messages.slice(chat.summarizedCount, upTo)
            .map((m) => (m.role === "user" ? "Người dùng: " : "Trợ lý: ") + m.text).join("\n");
        const prompt = `Bản tóm tắt trước: ${chat.summary || "(chưa có)"}

Đoạn hội thoại tiếp theo:
${transcript}

Viết lại MỘT bản tóm tắt gộp, tối đa 5 câu tiếng Việt: các ý chính, yêu cầu còn dang dở, sở thích người dùng có nhắc tới.
Không thêm thông tin không có trong hội thoại.`;

        const res = await generate([{ role: "user", parts: [{ text: prompt }] }]);
        const summary = res.text?.trim();
        if (summary) {
            await saveSummary(chat._id, summary, upTo);
            console.log(`[NC-08] đã tóm tắt ${upTo} tin đầu của cuộc trò chuyện ${chat._id}`);
        }
    } finally {
        summarizing.delete(key);
    }
}
