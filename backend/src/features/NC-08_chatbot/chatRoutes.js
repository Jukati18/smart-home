// NC-08 (Tùng): REST API chatbot (gắn tại /api)
//   POST   /api/chat                  body { conversationId?, message } -> { conversationId, reply, actions, messageIndex }
//   GET    /api/chats?page=           danh sách cuộc trò chuyện (chỉ tiêu đề)
//   GET    /api/chats/stats/feedback  thống kê 👍/👎
//   GET    /api/chats/:id             toàn bộ tin nhắn
//   PATCH  /api/chats/:id             body { title }
//   DELETE /api/chats/:id
//   POST   /api/chats/:id/feedback    body { messageIndex, value: 1 | -1 | 0 }
import { Router } from "express";
import { getUserId } from "./userId.js";
import { isGeminiConfigured, describeGeminiError } from "./geminiClient.js";
import { answer } from "./chatService.js";
import { historyForPrompt, maybeSummarize } from "./chatSummarizer.js";
import {
    createChat, getChat, appendMessages, listChats, renameChat, deleteChat, setFeedback, getFeedbackStats,
} from "./chatsRepo.js";
import { requireAuth } from "../NC-09_tai-khoan/index.js"; // NC-09 (K' Vớn)

const router = Router();
router.use(["/chat", "/chats"], requireAuth); // NC-09: chỉ chặn đường dẫn của NC-08 (router gắn ở /api)

const MAX_MESSAGE_LENGTH = 500;
const MAX_TITLE_LENGTH = 60;

// Giới hạn mỗi người dùng tối đa RATE_LIMIT tin/phút (đếm trong RAM), tránh dùng hết lượt miễn phí của Gemini
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 1000;
const recent = new Map(); // userId (hoặc ip) -> [thời điểm các lần gửi]
function rateLimit(req, res, next) {
    const key = req.user?.id ?? req.ip;
    const now = Date.now();
    const times = (recent.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (times.length >= RATE_LIMIT) return res.status(429).json({ error: "Bạn gửi nhanh quá, đợi một chút rồi thử lại nhé." });
    times.push(now);
    recent.set(key, times);
    next();
}

// Bọc route async: lỗi không bắt được (thường là lỗi DB) trả 500 thay vì làm treo request
const safe = (fn) => (req, res) => fn(req, res).catch((e) => {
    console.error("[NC-08]", e.message);
    res.status(500).json({ error: "Lỗi máy chủ, thử lại sau." });
});

router.post("/chat", rateLimit, safe(async (req, res) => {
    if (!isGeminiConfigured()) {
        return res.status(503).json({ error: "Chatbot chưa được cấu hình (thiếu GEMINI_API_KEY trong backend/.env)." });
    }
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!message) return res.status(400).json({ error: "Tin nhắn trống" });
    if (message.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ error: `Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự` });

    const userId = getUserId(req);
    let chat = null;
    if (req.body.conversationId) {
        chat = await getChat(userId, req.body.conversationId);
        if (!chat) return res.status(404).json({ error: "Không tìm thấy cuộc trò chuyện" });
    }

    const userMsg = { role: "user", text: message, ts: new Date() };
    const history = [...(chat ? historyForPrompt(chat) : []), userMsg];
    let result;
    try { result = await answer({ userId, history, summary: chat?.summary }); }
    catch (e) {
        console.error("[NC-08] Gemini lỗi:", e.status ?? "", e.message);
        const { status, error } = describeGeminiError(e);
        return res.status(status).json({ error });
    }

    // Chỉ lưu khi đã có câu trả lời: Gemini lỗi thì không tạo cuộc trò chuyện rỗng
    const botMsg = { role: "model", text: result.reply, ts: new Date() };
    if (result.actions.length) botMsg.actions = result.actions;
    let messageIndex;
    if (chat) {
        messageIndex = chat.messages.length + 1;
        await appendMessages(chat._id, [userMsg, botMsg]);
    } else {
        chat = await createChat(userId, [userMsg, botMsg]);
        messageIndex = 1;
    }

    maybeSummarize(userId, chat._id).catch((e) => console.error("[NC-08] tóm tắt lỗi:", e.message));
    res.json({ conversationId: chat._id, title: chat.title, reply: botMsg.text, actions: result.actions, messageIndex });
}));

router.get("/chats", safe(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    res.json(await listChats(getUserId(req), page));
}));

// Đặt TRƯỚC /chats/:id, nếu không Express hiểu "stats" là một id
router.get("/chats/stats/feedback", safe(async (req, res) => {
    res.json(await getFeedbackStats(getUserId(req)));
}));

router.get("/chats/:id", safe(async (req, res) => {
    const chat = await getChat(getUserId(req), req.params.id);
    if (!chat) return res.status(404).json({ error: "Không tìm thấy cuộc trò chuyện" });
    const { _id, title, messages, createdAt, updatedAt } = chat;
    res.json({ _id, title, messages, createdAt, updatedAt });
}));

router.patch("/chats/:id", safe(async (req, res) => {
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title || title.length > MAX_TITLE_LENGTH) {
        return res.status(400).json({ error: `Tiêu đề từ 1 đến ${MAX_TITLE_LENGTH} ký tự` });
    }
    if (!(await renameChat(getUserId(req), req.params.id, title))) {
        return res.status(404).json({ error: "Không tìm thấy cuộc trò chuyện" });
    }
    res.json({ ok: true, title });
}));

router.delete("/chats/:id", safe(async (req, res) => {
    if (!(await deleteChat(getUserId(req), req.params.id))) {
        return res.status(404).json({ error: "Không tìm thấy cuộc trò chuyện" });
    }
    res.json({ ok: true });
}));

router.post("/chats/:id/feedback", safe(async (req, res) => {
    const { messageIndex, value } = req.body ?? {};
    if (!Number.isInteger(messageIndex) || ![1, -1, 0].includes(value)) {
        return res.status(400).json({ error: "messageIndex phải là số nguyên, value là 1, -1 hoặc 0" });
    }
    if (!(await setFeedback(getUserId(req), req.params.id, messageIndex, value))) {
        return res.status(404).json({ error: "Không tìm thấy tin nhắn của trợ lý" });
    }
    res.json({ ok: true });
}));

export default router;
