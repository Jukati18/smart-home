// Cho biết số liệu cảm biến còn đáng tin không. NC-10 (Việt), dùng cho CB-01 và NC-02
// Trả về câu cảnh báo, hoặc null nếu dữ liệu còn mới
import { useEffect, useState } from "react";
import useSocket from "./useSocket";

const STALE_MS = 60 * 1000; // ESP32 gửi mỗi 5 giây, quá 60 giây là bất thường

export default function useStale(msg) {
    const device = useSocket("device"); // {online} do backend theo dõi ESP32
    const [now, setNow] = useState(Date.now());

    // Không có tin mới thì React không tự vẽ lại, nên phải tự cập nhật "bây giờ"
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(t);
    }, []);

    if (device?.online === false) return "Thiết bị mất kết nối";
    if (msg && now - msg.ts > STALE_MS) return "Dữ liệu đã cũ";
    return null;
}
