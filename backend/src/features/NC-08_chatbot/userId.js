// NC-08 (Tùng): chỗ DUY NHẤT lấy người dùng hiện tại cho chatbot (hội thoại, hồ sơ cá nhân)
// Chưa có đăng nhập thật nên mọi người dùng chung "default".
// TODO NC-09 (K' Vớn): khi có middleware JWT, trả về id người dùng trong token (ví dụ req.user.id)
export function getUserId(req) {
    return "default";
}
