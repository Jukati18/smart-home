// NC-11 (Tùng): định dạng số và giờ kiểu Việt Nam
export const fmt1 = (n) => n.toFixed(1).replace(".", ",");
export const fmt2 = (n) => n.toFixed(2).replace(".", ",");
export const hhmm = (ts) => new Date(ts).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
export const dayTime = (ts) => new Date(ts).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
