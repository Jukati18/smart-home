// NC-04 (Việt): ghi/đọc collection events + tổng hợp trong ngày
// Người khác ghi sự kiện bằng: logEvent({ type:"fan", device:"Quạt", event:"Bật quạt", source:"Website" })
import { getDb } from "../../db/mongo.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // UTC+7, Việt Nam không đổi giờ mùa hè

// 0h hôm nay theo giờ Việt Nam, không phụ thuộc múi giờ của máy chạy backend:
// cộng 7 giờ -> cắt bỏ phần giờ trong ngày -> trừ lại 7 giờ để ra mốc UTC
export function startOfTodayVN(now = Date.now()) {
    return new Date(Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

// type: mã máy đọc (fan | curtain | motion | absent | anomaly); device/event/source: chữ hiển thị trên web
export async function logEvent({ type, device, event, source }) {
    await getDb().collection("events").insertOne({ ts: new Date(), type, device, event, source });
}

// Phân trang: trang 1 = mới nhất. skip = bỏ qua các dòng của trang trước
export async function getEvents(page = 1, limit = 10) {
    const col = getDb().collection("events");
    const total = await col.countDocuments();
    const items = await col.find().sort({ ts: -1 }).skip((page - 1) * limit).limit(limit).toArray();
    return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

// Tổng quan hôm nay: trung bình nhiệt/ẩm + đếm lượt điều khiển + đếm lần chuyển động
export async function getTodaySummary() {
    const db = getDb();
    const start = startOfTodayVN();

    // $match lọc từ 0h, $group gom tất cả thành 1 nhóm rồi tính $avg
    const [avg] = await db.collection("readings").aggregate([
        { $match: { ts: { $gte: start } } },
        { $group: { _id: null, t: { $avg: "$temperature" }, h: { $avg: "$humidity" } } },
    ]).toArray();

    const events = db.collection("events");
    const controlCount = await events.countDocuments({ ts: { $gte: start }, type: { $in: ["fan", "curtain"] } });
    const motionCount = await events.countDocuments({ ts: { $gte: start }, type: "motion" });

    return {
        avgTemperature: avg ? +avg.t.toFixed(1) : null, // null = hôm nay chưa có dữ liệu
        avgHumidity: avg ? +avg.h.toFixed(1) : null,
        controlCount, motionCount,
    };
}
