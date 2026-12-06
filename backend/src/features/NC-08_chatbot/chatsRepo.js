// NC-08 (Tùng): lưu hội thoại chatbot (collection chats)
// Mọi hàm đều lọc theo userId: người này không đọc/sửa được hội thoại của người khác.
// Một dòng: { userId, title, messages: [{ role, text, ts, actions?, feedback? }], summary, summarizedCount, createdAt, updatedAt }
import { ObjectId } from "mongodb";
import { getDb } from "../../db/mongo.js";

const col = () => getDb().collection("chats");
const TITLE_LENGTH = 40;

// id sai định dạng thì coi như không tồn tại (tránh lỗi khi new ObjectId)
const toId = (id) => (typeof id === "string" && /^[a-f\d]{24}$/i.test(id) ? new ObjectId(id) : null);

// server.js gọi một lần sau khi kết nối DB. createIndex gọi lại nhiều lần vẫn an toàn
export async function ensureChatIndexes() {
    await col().createIndex({ userId: 1, updatedAt: -1 });
}

export async function createChat(userId, messages) {
    const now = new Date();
    const doc = {
        userId, title: messages[0].text.slice(0, TITLE_LENGTH), messages,
        summary: "", summarizedCount: 0, createdAt: now, updatedAt: now,
    };
    const { insertedId } = await col().insertOne(doc);
    return { ...doc, _id: insertedId };
}

export async function getChat(userId, id) {
    const _id = toId(id);
    return _id ? col().findOne({ _id, userId }) : null;
}

export async function appendMessages(id, messages) {
    await col().updateOne({ _id: id }, { $push: { messages: { $each: messages } }, $set: { updatedAt: new Date() } });
}

// Danh sách cho cột trái: chỉ lấy tiêu đề, không lấy tin nhắn cho nhẹ
export async function listChats(userId, page = 1, limit = 20) {
    const total = await col().countDocuments({ userId });
    const items = await col().find({ userId }, { projection: { title: 1, updatedAt: 1 } })
        .sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).toArray();
    return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

export async function renameChat(userId, id, title) {
    const _id = toId(id);
    if (!_id) return false;
    const r = await col().updateOne({ _id, userId }, { $set: { title } });
    return r.matchedCount > 0;
}

export async function deleteChat(userId, id) {
    const _id = toId(id);
    if (!_id) return false;
    const r = await col().deleteOne({ _id, userId });
    return r.deletedCount > 0;
}

// value: 1 (👍), -1 (👎), 0 (bỏ chấm). Chỉ chấm được tin của trợ lý
export async function setFeedback(userId, id, index, value) {
    const chat = await getChat(userId, id);
    if (!chat || chat.messages[index]?.role !== "model") return false;
    const field = `messages.${index}.feedback`;
    const update = value === 0 ? { $unset: { [field]: "" } } : { $set: { [field]: value } };
    await col().updateOne({ _id: chat._id }, update);
    return true;
}

export async function saveSummary(id, summary, summarizedCount) {
    await col().updateOne({ _id: id }, { $set: { summary, summarizedCount } });
}

// Thống kê 👍/👎 để đánh giá chất lượng trả lời (không đưa ngược vào prompt)
export async function getFeedbackStats(userId) {
    const rows = await col().aggregate([
        { $match: { userId } },
        { $unwind: { path: "$messages", includeArrayIndex: "index" } },
        { $match: { "messages.feedback": { $in: [1, -1] } } },
        { $project: { _id: 0, chatId: "$_id", title: 1, index: 1, text: "$messages.text", feedback: "$messages.feedback" } },
    ]).toArray();
    const up = rows.filter((r) => r.feedback === 1).length;
    return {
        total: rows.length, up, down: rows.length - up,
        upRate: rows.length ? Math.round((up / rows.length) * 100) : null, // % câu trả lời được 👍
        disliked: rows.filter((r) => r.feedback === -1).slice(-10),        // 10 câu bị 👎 gần nhất để sửa prompt
    };
}
