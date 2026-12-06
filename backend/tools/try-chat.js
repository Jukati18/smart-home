// NC-08 (Tùng): thử chatbot nhanh không cần mở web. Backend phải đang chạy (npm run dev)
//   npm run try:chat                         -> gửi bộ câu hỏi mẫu trong CÙNG một cuộc trò chuyện
//   npm run try:chat -- "Phòng mấy độ?"      -> chỉ gửi câu này
const BASE = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;

const SAMPLES = [
    "Phòng đang bao nhiêu độ?",
    "Có ai trong phòng không?",
    "Hôm nay nhiệt độ trung bình bao nhiêu?",
    "1 tiếng qua nóng nhất là bao nhiêu, lúc mấy giờ?",
    "Lần cuối bật quạt là khi nào?",
    "Gọi mình là Tùng nhé, và mình thích phòng từ 26 đến 28 độ",
    "Nóng quá",
    "Thủ đô nước Pháp là gì?",
];

const questions = process.argv.slice(2).length ? process.argv.slice(2) : SAMPLES;
let conversationId;

for (const message of questions) {
    console.log(`\n> ${message}`);
    const res = await fetch(`${BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversationId }),
    });
    const data = await res.json();
    if (!res.ok) { console.log(`  [${res.status}] ${data.error}`); break; }
    conversationId = data.conversationId;
    console.log(data.reply);
    for (const a of data.actions) console.log(`  ${a.ok ? "✓" : "✗"} ${a.text}`);
}
console.log(`\nconversationId: ${conversationId ?? "(không tạo)"}`);
