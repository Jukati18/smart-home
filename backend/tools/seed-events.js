// NC-04 (Việt): chèn vài sự kiện giả để thử giao diện khi Tùng/K' Vớn chưa làm xong
import { connectDb } from "../src/db/mongo.js";
import { logEvent } from "../src/features/NC-04_lich-su-hoat-dong/eventsRepo.js";

await connectDb();
await logEvent({ type: "fan", device: "Quạt", event: "Bật quạt", source: "Website" });
await logEvent({ type: "motion", device: "Radar", event: "Phát hiện chuyển động", source: "Radar" });
await logEvent({ type: "curtain", device: "Rèm", event: "Mở 60%", source: "Chatbot" });
console.log("Đã thêm 3 sự kiện giả");
process.exit(0);