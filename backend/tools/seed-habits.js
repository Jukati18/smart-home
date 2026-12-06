// NC-08 (Tùng): chèn dữ liệu GIẢ để thử chức năng học thói quen (habitAnalyzer)
//   npm run seed:habits            -> chèn 15 lần bật quạt (21–22h, phòng khoảng 29 °C) + 12 lần chỉnh rèm, rải trong 14 ngày
//   npm run seed:habits -- --clean -> xóa toàn bộ dữ liệu giả đã chèn
// Dữ liệu giả được đánh dấu (events: seed=true, readings: meta.sensor="seed") để xóa được, không lẫn với dữ liệu thật.
// Insert thẳng vào events thay vì logEvent() vì cần đặt thời gian trong quá khứ.
import { connectDb, getDb } from "../src/db/mongo.js";
import { computeHabits } from "../src/features/NC-08_chatbot/habitAnalyzer.js";

const DAY = 24 * 60 * 60 * 1000;
await connectDb();
const db = getDb();

if (process.argv.includes("--clean")) {
    const e = await db.collection("events").deleteMany({ seed: true });
    const r = await db.collection("readings").deleteMany({ "meta.sensor": "seed" });
    console.log(`Đã xóa ${e.deletedCount} sự kiện và ${r.deletedCount} dòng readings giả`);
} else {
    // Thời điểm vnHour:minute (giờ Việt Nam = UTC+7) của ngày cách đây daysAgo ngày
    const at = (daysAgo, vnHour, minute) => {
        const d = new Date(Date.now() - daysAgo * DAY);
        d.setUTCHours(vnHour - 7, minute, 30, 0);
        return d;
    };
    const events = [];
    const readings = [];
    for (let i = 1; i <= 15; i++) {
        const ts = at(i % 13 + 1, i % 3 === 0 ? 22 : 21, (i * 7) % 60);
        const temperature = Math.round((28.6 + (i % 5) * 0.25) * 10) / 10; // 28.6–29.6 °C
        events.push({ ts, type: "fan", device: "Quạt", event: "Bật quạt", source: "Website", seed: true });
        // readings lưu theo đầu phút, ngay trước lúc bật quạt
        readings.push({ ts: new Date(Math.floor(ts / 60000) * 60000), meta: { sensor: "seed" }, temperature, humidity: 65 });
    }
    for (let i = 1; i <= 6; i++) {
        events.push({ ts: at(i, 7, 10), type: "curtain", device: "Rèm", event: "Mở 80%", source: "Website", seed: true });
        events.push({ ts: at(i, 21, 50), type: "curtain", device: "Rèm", event: "Mở 10%", source: "Website", seed: true });
    }
    await db.collection("events").insertMany(events);
    await db.collection("readings").insertMany(readings);
    console.log(`Đã chèn ${events.length} sự kiện và ${readings.length} dòng readings giả`);
}

console.log("Thói quen tính lại:", JSON.stringify(await computeHabits(), null, 2));
process.exit(0);
