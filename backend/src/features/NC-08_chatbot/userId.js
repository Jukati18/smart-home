// NC-08 (Tùng): chỗ DUY NHẤT lấy người dùng hiện tại cho chatbot (hội thoại, hồ sơ cá nhân)
// req.user do middleware requireAuth của NC-09 gắn vào sau khi kiểm tra JWT
export function getUserId(req) {
    return req.user?.id ?? "default";
}
