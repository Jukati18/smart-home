// NC-08 (Tùng): định dạng thời gian theo giờ Việt Nam, không phụ thuộc múi giờ của máy chạy backend
const TZ = "Asia/Ho_Chi_Minh";

// Ví dụ "21:05 06/12"
export function vnTime(date) {
    return new Date(date).toLocaleString("vi-VN", {
        timeZone: TZ, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit",
    });
}

// Giờ trong ngày (0–23) theo giờ Việt Nam
export function vnHour(date) {
    return Number(new Date(date).toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }));
}
