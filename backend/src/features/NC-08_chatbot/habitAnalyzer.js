// NC-08 (Tùng): học THÓI QUEN của phòng từ events + readings của 14 ngày gần nhất
// Dùng thống kê đơn giản (trung vị, đếm theo giờ) để dễ giải thích; không dùng ML (ML là NC-11).
//   fanOnTemp:       nhiệt độ phòng ngay trước mỗi lần bật quạt -> trung vị
//   fanOnHours:      các giờ chiếm >= 20% số lần bật quạt
//   curtainByPeriod: độ mở rèm trung vị theo buổi sáng / chiều / tối
// Chỉ kết luận khi có ít nhất MIN_SAMPLES lần, tránh rút ra "thói quen" từ 1–2 lần bấm thử.
import { getDb } from "../../db/mongo.js";
import { saveRoomHabits } from "./profileRepo.js";
import { vnHour } from "./timeVN.js";

const DAYS = 14;
const MIN_SAMPLES = 5;
const READING_WINDOW_MS = 5 * 60 * 1000; // lấy readings trong 5 phút trước lúc bật quạt
const HOUR_SHARE = 0.2;
const RUN_EVERY_MS = 6 * 60 * 60 * 1000;
const PERIODS = { morning: [5, 11], afternoon: [11, 17], evening: [17, 23] }; // [từ giờ, đến trước giờ]

const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const round1 = (x) => Math.round(x * 10) / 10;

export async function computeHabits() {
    const db = getDb();
    const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000);
    const habits = { days: DAYS };

    // --- Quạt ---
    const fanOns = await db.collection("events").find({ type: "fan", event: "Bật quạt", ts: { $gte: since } }).toArray();
    const temps = [];
    const hourCount = new Array(24).fill(0);
    for (const e of fanOns) {
        hourCount[vnHour(e.ts)]++;
        const r = await db.collection("readings")
            .find({ ts: { $lte: e.ts, $gte: new Date(e.ts.getTime() - READING_WINDOW_MS) } })
            .sort({ ts: -1 }).limit(1).next();
        if (r) temps.push(r.temperature);
    }
    if (temps.length >= MIN_SAMPLES) habits.fanOnTemp = { median: round1(median(temps)), n: temps.length };
    if (fanOns.length >= MIN_SAMPLES) {
        const hours = hourCount.map((c, h) => [h, c]).filter(([, c]) => c / fanOns.length >= HOUR_SHARE).map(([h]) => h);
        if (hours.length) habits.fanOnHours = { hours, n: fanOns.length };
    }

    // --- Rèm --- (CB-03 chưa ghi số % riêng nên đọc từ chữ sự kiện, ví dụ "Mở 60%")
    // TODO CB-03 (K' Vớn): nếu logEvent có thêm trường percent thì đọc trường đó thay cho regex
    const curtains = await db.collection("events").find({ type: "curtain", ts: { $gte: since } }).toArray();
    const byPeriod = {};
    for (const e of curtains) {
        const text = e.event ?? "";
        // Bỏ qua các sự kiện hiệu chuẩn rèm (ví dụ "Gửi lệnh chỉnh khít mép 0% (+50 bước)") để không làm lệch 0%
        if (/chỉnh khít mép|hiệu chuẩn|mốc 0/i.test(text)) continue;
        const m = /(\d{1,3})\s*%/.exec(text);
        if (!m) continue;
        const h = vnHour(e.ts);
        const period = Object.keys(PERIODS).find((p) => h >= PERIODS[p][0] && h < PERIODS[p][1]);
        if (period) (byPeriod[period] ??= []).push(Number(m[1]));
    }
    const curtainByPeriod = {};
    for (const [p, xs] of Object.entries(byPeriod)) {
        if (xs.length >= MIN_SAMPLES) curtainByPeriod[p] = { median: Math.round(median(xs)), n: xs.length };
    }
    if (Object.keys(curtainByPeriod).length) habits.curtainByPeriod = curtainByPeriod;

    await saveRoomHabits(habits);
    return habits;
}

// server.js gọi một lần: tính ngay khi khởi động, rồi mỗi 6 giờ
export function startHabitAnalyzer() {
    const run = () => computeHabits()
        .then((h) => console.log("[NC-08] đã cập nhật thói quen:", JSON.stringify(h)))
        .catch((e) => console.error("[NC-08] tính thói quen lỗi:", e.message));
    run();
    setInterval(run, RUN_EVERY_MS);
}
