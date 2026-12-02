// Hook lấy dữ liệu từ API, có thể tự làm mới theo chu kỳ. NC-10 (Việt)
// Dùng: const { data, error } = useApi("/api/events?limit=3", 10000)
import { useEffect, useState } from "react";
import { apiGet } from "../lib/api";

export default function useApi(path, intervalMs = 0) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        let alive = true; // tránh set state khi component đã bị gỡ
        const load = () => apiGet(path).then((d) => alive && setData(d)).catch((e) => alive && setError(e));
        load();
        const timer = intervalMs ? setInterval(load, intervalMs) : null;
        return () => { alive = false; if (timer) clearInterval(timer); };
    }, [path, intervalMs]);
    return { data, error };
}