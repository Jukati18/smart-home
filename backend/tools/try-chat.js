// NC-08 (Tùng): thử chatbot nhanh không cần mở web. Backend phải đang chạy (npm run dev)
//   npm run try:chat                         -> gửi bộ câu hỏi mẫu trong CÙNG một cuộc trò chuyện
//   npm run try:chat -- "Phòng mấy độ?"      -> chỉ gửi câu này
// Cần đăng nhập (NC-09): đặt CHAT_EMAIL + CHAT_PASSWORD của một tài khoản đã đăng ký, hoặc TOKEN (JWT) sẵn có
//   CHAT_EMAIL=a@b.com CHAT_PASSWORD=123456 npm run try:chat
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

async function getToken() {
    if (process.env.TOKEN) return process.env.TOKEN;
    const { CHAT_EMAIL: email, CHAT_PASSWORD: password } = process.env;
    if (!email || !password) {
        console.error("Thiếu CHAT_EMAIL/CHAT_PASSWORD (hoặc TOKEN). Xem chú thích đầu file.");
        process.exit(1);
    }
    const res = await fetch(`${BASE}/api/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { console.error(`Đăng nhập lỗi [${res.status}] ${data.error ?? ""}`); process.exit(1); }
    return data.token;
}

const token = await getToken();
const questions = process.argv.slice(2).length ? process.argv.slice(2) : SAMPLES;
let conversationId;

for (const message of questions) {
    console.log(`\n> ${message}`);
    const res = await fetch(`${BASE}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ message, conversationId }),
    });
    const data = await res.json();
    if (!res.ok) { console.log(`  [${res.status}] ${data.error}`); break; }
    conversationId = data.conversationId;
    console.log(data.reply);
    for (const a of data.actions) console.log(`  ${a.ok ? "✓" : "✗"} ${a.text}`);
}
console.log(`\nconversationId: ${conversationId ?? "(không tạo)"}`);
