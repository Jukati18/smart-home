// NC-08 (Tùng): các "tool" Gemini được phép gọi (function calling)
// Gemini KHÔNG tự chạy gì: nó chỉ trả về "muốn gọi set_fan(on=true)". Backend kiểm tra tham số rồi mới chạy hàm thật.
// Không có tool nào gửi MQTT tùy ý, nên người dùng có chèn lệnh lạ vào câu hỏi cũng không điều khiển được gì khác.
import { getDb } from "../../db/mongo.js";
import { getTodaySummary, getEvents } from "../NC-04_lich-su-hoat-dong/eventsRepo.js"; // NC-04
import { setFan } from "../CB-02_quat/fanService.js"; // CB-02
import { PREFERENCES, setPreference, addMemory, removeMemory, clearMemories, getProfile } from "./profileRepo.js";
import { vnTime } from "./timeVN.js";
import { getLatestForecast } from "../NC-11_du-bao/forecastRepo.js"; // NC-11
import { setCurtain } from "../CB-03_rem/index.js"; // CB-03 (K' Vớn)

export const toolDeclarations = [
    {
        name: "get_today_summary",
        description: "Tổng quan từ 0h hôm nay: nhiệt độ và độ ẩm trung bình, số lượt điều khiển quạt/rèm, số lần phát hiện chuyển động.",
    },
    {
        name: "get_history",
        description: "Thống kê nhiệt độ, độ ẩm trong khoảng thời gian gần nhất: thấp nhất, cao nhất, trung bình, lúc nóng nhất và lạnh nhất.",
        parametersJsonSchema: {
            type: "object",
            properties: { range: { type: "string", enum: ["1h", "24h", "7d"], description: "1 giờ, 24 giờ hoặc 7 ngày gần nhất" } },
            required: ["range"],
        },
    },
    {
        name: "get_recent_events",
        description: "Nhật ký hoạt động gần nhất (bật/tắt quạt, rèm, phát hiện chuyển động), mới nhất trước, kèm thời gian và nguồn (Website, Chatbot, Radar).",
        parametersJsonSchema: {
            type: "object",
            properties: { limit: { type: "integer", minimum: 1, maximum: 20, description: "Số dòng, mặc định 10" } },
        },
    },
    {
        name: "get_forecast",
        description: "Dự báo nhiệt độ 5 đến 30 phút tới do model hồi quy NC-11 tính, kèm khoảng dao động và sai số trung bình. "
            + "Khi trả lời phải nói đây là dự báo và nêu sai số; nếu reliable = false thì nói rõ độ tin cậy còn thấp.",
    },
    {
        name: "set_fan",
        description: "Bật hoặc tắt quạt. Chỉ gọi khi người dùng yêu cầu rõ ràng.",
        parametersJsonSchema: {
            type: "object",
            properties: { on: { type: "boolean", description: "true = bật, false = tắt" } },
            required: ["on"],
        },
    },
    {
        name: "set_curtain",
        description: "Đặt độ mở rèm từ 0% (đóng kín) đến 100% (mở hoàn toàn). Chỉ gọi khi người dùng yêu cầu rõ ràng.",
        parametersJsonSchema: {
            type: "object",
            properties: { percent: { type: "integer", minimum: 0, maximum: 100, description: "Độ mở rèm từ 0 đến 100 (%)" } },
            required: ["percent"],
        },
    },
    {
        name: "update_preference",
        description: "Lưu một sở thích người dùng TỰ NÓI RA. Khóa: addressAs (cách gọi người dùng), replyStyle (\"ngắn\" hoặc \"chi tiết\"), "
            + "comfortTempMin, comfortTempMax (°C), preferredCurtain (% độ mở rèm). Truyền value rỗng để xóa sở thích đó.",
        parametersJsonSchema: {
            type: "object",
            properties: {
                key: { type: "string", enum: Object.keys(PREFERENCES) },
                value: { type: "string", description: "Giá trị; số thì ghi bằng chữ số, ví dụ \"26\"" },
            },
            required: ["key", "value"],
        },
    },
    {
        name: "save_memory",
        description: "Ghi nhớ lâu dài một thông tin về thói quen/sở thích trong phòng khi người dùng TỰ NÓI RA hoặc nhờ ghi nhớ. "
            + "Không dùng cho thông tin nhạy cảm (sức khỏe, mật khẩu, địa chỉ, số điện thoại...).",
        parametersJsonSchema: {
            type: "object",
            properties: { text: { type: "string", description: "Một câu ngắn, tối đa 100 ký tự" } },
            required: ["text"],
        },
    },
    {
        name: "forget_memory",
        description: "Xóa một ghi nhớ theo id (dạng m...) trong HỒ SƠ NGƯỜI DÙNG, hoặc \"all\" để xóa hết ghi nhớ.",
        parametersJsonSchema: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
        },
    },
];

// Tool làm thay đổi trạng thái: kết quả hiện thành thẻ hành động dưới câu trả lời trên web
export const MUTATING_TOOLS = new Set(["set_fan", "set_curtain", "update_preference", "save_memory", "forget_memory"]);

const RANGES = { "1h": 60 * 60 * 1000, "24h": 24 * 60 * 60 * 1000, "7d": 7 * 24 * 60 * 60 * 1000 };
const round1 = (x) => Math.round(x * 10) / 10;

async function getHistory(range) {
    const since = new Date(Date.now() - RANGES[range]);
    const col = getDb().collection("readings");
    const [s] = await col.aggregate([
        { $match: { ts: { $gte: since } } },
        {
            $group: {
                _id: null, count: { $sum: 1 },
                tAvg: { $avg: "$temperature" }, tMin: { $min: "$temperature" }, tMax: { $max: "$temperature" },
                hAvg: { $avg: "$humidity" }, hMin: { $min: "$humidity" }, hMax: { $max: "$humidity" },
            },
        },
    ]).toArray();
    if (!s) return { ok: true, range, count: 0, note: "Không có dữ liệu trong khoảng này" };

    const hottest = await col.find({ ts: { $gte: since } }).sort({ temperature: -1 }).limit(1).next();
    const coldest = await col.find({ ts: { $gte: since } }).sort({ temperature: 1 }).limit(1).next();
    return {
        ok: true, range, count: s.count, note: "Mỗi dòng là trung bình 1 phút",
        temperature: { avg: round1(s.tAvg), min: s.tMin, max: s.tMax, hottestAt: vnTime(hottest.ts), coldestAt: vnTime(coldest.ts) },
        humidity: { avg: round1(s.hAvg), min: s.hMin, max: s.hMax },
    };
}

const handlers = {
    get_today_summary: async () => ({ ok: true, ...(await getTodaySummary()) }),

    get_history: async ({ range }) => {
        if (!RANGES[range]) return { ok: false, error: "range phải là 1h, 24h hoặc 7d" };
        return getHistory(range);
    },

    get_recent_events: async ({ limit }) => {
        const n = Number.isInteger(limit) ? Math.min(20, Math.max(1, limit)) : 10;
        const { items } = await getEvents(1, n);
        return { ok: true, events: items.map((e) => ({ time: vnTime(e.ts), device: e.device, event: e.event, source: e.source })) };
    },

    get_forecast: async () => {
        const f = await getLatestForecast();
        if (!f.points.length || f.stale) return { ok: false, error: "Chưa có dự báo mới (worker NC-11 chưa chạy hoặc mất dữ liệu cảm biến)" };
        return {
            ok: true,
            from: { time: vnTime(f.ts), temperature: f.base.temperature },
            points: f.points.map((p) => ({ time: vnTime(p.ts), inMinutes: p.h, predicted: p.predicted, low: p.low, high: p.high })),
            testMae30: f.model.mae30,
            baselineMae30: f.model.baselineMae30,
            reliable: f.model.betterThanBaseline,
            last24h: f.live24h,
            note: "MAE = sai số tuyệt đối trung bình (°C) của dự báo 30 phút; baseline = đoán nhiệt độ giữ nguyên",
        };
    },

    set_fan: async ({ on }) => {
        if (typeof on !== "boolean") return { ok: false, error: "on phải là true hoặc false" };
        try {
            await setFan(on, "Chatbot");
            return { ok: true, fanOn: on, action: on ? "Đã bật quạt" : "Đã tắt quạt" };
        } catch (e) { return { ok: false, error: e.message }; }
    },

    set_curtain: async ({ percent }) => {
        if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
            return { ok: false, error: "percent phải là số nguyên từ 0 đến 100" };
        }
        try {
            setCurtain(percent, "Chatbot");
            return { ok: true, percent, action: percent === 0 ? "Đã gửi lệnh đóng rèm (0%)" : `Đã gửi lệnh mở rèm ${percent}%` };
        } catch (e) { return { ok: false, error: e.message }; }
    },

    update_preference: async ({ key, value }, { userId }) => {
        const r = await setPreference(userId, key, value);
        if (!r.ok) return r;
        const label = PREFERENCES[key].label;
        return { ok: true, key, value: r.value, action: r.value === null ? `Đã xóa: ${label}` : `Đã nhớ: ${label} = ${r.value}` };
    },

    save_memory: async ({ text }, { userId }) => {
        const r = await addMemory(userId, text);
        if (!r.ok) return r;
        return { ok: true, id: r.memory.id, action: r.duplicate ? `Đã nhớ từ trước: ${r.memory.text}` : `Đã ghi nhớ: ${r.memory.text}` };
    },

    forget_memory: async ({ id }, { userId }) => {
        if (id === "all") {
            await clearMemories(userId);
            return { ok: true, action: "Đã xóa hết ghi nhớ" };
        }
        const { memories } = await getProfile(userId);
        const memory = memories.find((m) => m.id === id);
        if (!memory || !(await removeMemory(userId, id))) return { ok: false, error: `Không có ghi nhớ ${id}` };
        return { ok: true, action: `Đã quên: ${memory.text}` };
    },
};

// Chạy một tool theo yêu cầu của Gemini. Luôn trả object (kể cả khi lỗi) để gửi lại cho Gemini giải thích
export async function runTool(name, args, ctx) {
    const handler = handlers[name];
    if (!handler) return { ok: false, error: `Không có công cụ ${name}` };
    try {
        const result = await handler(args ?? {}, ctx);
        console.log(`[NC-08] tool ${name}(${JSON.stringify(args ?? {})}) -> ${result.ok ? "ok" : result.error}`);
        return result;
    } catch (e) {
        console.error(`[NC-08] tool ${name} lỗi:`, e.message);
        return { ok: false, error: "Lỗi hệ thống khi chạy công cụ" };
    }
}
