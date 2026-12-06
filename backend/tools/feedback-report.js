// NC-08 (Tùng): báo cáo 👍/👎 của chatbot, để biết câu trả lời nào cần sửa prompt
//   npm run report:feedback               -> người dùng "default"
//   npm run report:feedback -- <userId>
import { connectDb } from "../src/db/mongo.js";
import { getFeedbackStats } from "../src/features/NC-08_chatbot/chatsRepo.js";

await connectDb();
const userId = process.argv[2] || "default";
const s = await getFeedbackStats(userId);

console.log(`Người dùng: ${userId}`);
console.log(`Số câu được chấm: ${s.total} (👍 ${s.up}, 👎 ${s.down})`);
console.log(`Tỉ lệ 👍: ${s.upRate === null ? "chưa có dữ liệu" : s.upRate + "%"}`);
if (s.disliked.length) {
    console.log("\nCác câu trả lời bị 👎 gần nhất:");
    for (const d of s.disliked) console.log(`- [${d.title}] ${d.text.slice(0, 120)}`);
}
process.exit(0);
