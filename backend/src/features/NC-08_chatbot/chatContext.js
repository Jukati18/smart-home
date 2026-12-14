// NC-08 (Tùng): dựng phần ngữ cảnh ghép vào system prompt mỗi lần hỏi
//   - TÌNH TRẠNG PHÒNG: số liệu mới nhất (ngắn, câu nào cũng cần nên ghép thẳng, không cần tool)
//   - HỒ SƠ NGƯỜI DÙNG: sở thích, ghi nhớ, thói quen (cá nhân hoá)
//   - GỢI Ý HIỆN TẠI: luật đơn giản, cũng dùng cho thẻ gợi ý trên web (không tốn lượt gọi Gemini)
import { getLatest } from "../../ws/hub.js";
import { isFanOn } from "../CB-02_quat/fanService.js"; // CB-02
import { getCurtainStatus } from "../CB-03_rem/index.js"; // CB-03 (K' Vớn)
import { vnTime } from "./timeVN.js";

const STALE_MS = 60 * 1000; // DHT22 gửi mỗi 5 giây; quá 1 phút không có tin = mất kết nối

export function getRoomSnapshot() {
    const env = getLatest("env");
    const motion = getLatest("motion");
    return {
        temperature: env?.temperature ?? null,
        humidity: env?.humidity ?? null,
        envTs: env?.ts ?? null,
        envStale: !env || Date.now() - env.ts > STALE_MS,
        present: motion ? motion.present : null, // null = chưa có dữ liệu radar
        lastSeen: motion?.lastSeen ?? null,
        fanOn: isFanOn(),
        curtain: getCurtainStatus(), // CB-03 (K' Vớn)
        light: getLatest("light"),   // NC-01 (Tùng): chỉ đọc trạng thái, không có tool điều khiển
    };
}

export function buildRoomStatus(s) {
    const lines = [`TÌNH TRẠNG PHÒNG (lúc ${vnTime(Date.now())}):`];
    if (s.envStale) {
        lines.push(s.envTs
            ? `- Cảm biến nhiệt độ/độ ẩm MẤT KẾT NỐI từ ${vnTime(s.envTs)}. Không được dùng số cũ như số hiện tại.`
            : "- Chưa nhận được dữ liệu nhiệt độ/độ ẩm.");
    } else {
        lines.push(`- Nhiệt độ: ${s.temperature} °C, độ ẩm: ${s.humidity} %`);
    }
    if (s.present === null) lines.push("- Hiện diện: chưa có dữ liệu radar");
    else lines.push(`- Hiện diện: ${s.present ? "có người" : "không có người"}`
        + (s.lastSeen ? `, lần cuối thấy người lúc ${vnTime(s.lastSeen)}` : ""));
    lines.push(`- Quạt: ${s.fanOn ? "đang bật" : "đang tắt"}`);
    if (!s.curtain || !s.curtain.known) {
        lines.push("- Rèm: chưa rõ trạng thái hiện tại");
    } else if (!s.curtain.online) {
        lines.push(`- Rèm: mất kết nối (vị trí gần nhất ${s.curtain.percent}%)`);
    } else {
        lines.push(`- Rèm: đang mở ${s.curtain.percent}%${s.curtain.moving ? " (đang di chuyển)" : ""}`);
    }
    if (!s.light) {
        lines.push("- Đèn LED: chưa rõ trạng thái (điều khiển bằng giọng nói offline trên thiết bị)");
    } else if (!s.light.on) {
        lines.push("- Đèn LED: đang tắt (điều khiển bằng giọng nói offline trên thiết bị)");
    } else {
        lines.push(`- Đèn LED: đang bật, màu ${s.light.color} (điều khiển bằng giọng nói offline trên thiết bị)`);
    }
    return lines.join("\n");
}

// Gợi ý bật quạt khi: có số liệu mới, phòng không vắng, quạt đang tắt, và nhiệt độ vượt
// mức thoải mái người dùng đã nói HOẶC mức người dùng thường bật quạt. Trả null nếu không có gì để gợi ý.
export function getSuggestion(profile, s) {
    if (s.envStale || s.present === false || s.fanOn) return null;
    const max = profile.preferences.comfortTempMax;
    const habit = profile.habits?.fanOnTemp?.median;
    let reason = null;
    if (max !== undefined && s.temperature > max) reason = `cao hơn mức thoải mái của bạn (${max} °C)`;
    else if (habit !== undefined && s.temperature >= habit) reason = `bạn thường bật quạt khi khoảng ${habit} °C`;
    if (!reason) return null;
    return { text: `Phòng đang ${s.temperature} °C, ${reason}. Bật quạt nhé?`, command: "Bật quạt" };
}

export function buildProfileText(profile, suggestion) {
    const { preferences: p, memories, habits } = profile;
    const lines = [];
    if (p.addressAs) lines.push(`- Gọi người dùng là "${p.addressAs}".`);
    if (p.replyStyle) lines.push(`- Kiểu trả lời người dùng muốn: ${p.replyStyle}.`);
    if (p.comfortTempMin !== undefined || p.comfortTempMax !== undefined) {
        lines.push(`- Nhiệt độ thoải mái: ${p.comfortTempMin ?? "?"}–${p.comfortTempMax ?? "?"} °C.`);
    }
    if (p.preferredCurtain !== undefined) lines.push(`- Độ mở rèm ưa thích: ${p.preferredCurtain} %.`);
    if (habits?.fanOnTemp) {
        lines.push(`- Thói quen (${habits.days} ngày, ${habits.fanOnTemp.n} lần): thường bật quạt khi phòng khoảng ${habits.fanOnTemp.median} °C.`);
    }
    if (habits?.fanOnHours) lines.push(`- Thói quen: thường bật quạt vào khoảng ${habits.fanOnHours.hours.map((h) => h + "h").join(", ")}.`);
    if (habits?.curtainByPeriod) {
        const names = { morning: "sáng", afternoon: "chiều", evening: "tối" };
        const parts = Object.entries(habits.curtainByPeriod).map(([k, v]) => `${names[k]} ${v.median} %`);
        lines.push(`- Thói quen mở rèm: ${parts.join(", ")}.`);
    }
    for (const m of memories) lines.push(`- Ghi nhớ [${m.id}]: ${m.text}`);

    let text = lines.length ? "HỒ SƠ NGƯỜI DÙNG:\n" + lines.join("\n") : "HỒ SƠ NGƯỜI DÙNG: chưa có.";
    if (suggestion) text += `\n\nGỢI Ý HIỆN TẠI (chỉ nhắc khi liên quan, KHÔNG tự bật thiết bị): ${suggestion.text}`;
    return text;
}
