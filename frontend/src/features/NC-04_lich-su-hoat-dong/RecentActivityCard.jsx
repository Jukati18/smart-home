// NC-04 (Việt): thẻ "Hoạt động gần đây" trên Dashboard, lấy 3 sự kiện mới nhất từ /api/events
import Card from "../../components/Card";
import useApi from "../../hooks/useApi";

const hhmm = (ts) => new Date(ts).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

export default function RecentActivityCard() {
  const { data } = useApi("/api/events?limit=3", 10000); // làm mới mỗi 10 giây
  const items = data?.items ?? [];
  return (
    <Card title="Hoạt động gần đây">
      {items.length === 0 ? <p className="muted">Chưa có hoạt động</p> :
        <ul className="list">{items.map((e) => <li key={e._id}><span className="muted">{hhmm(e.ts)}</span> {e.event}</li>)}</ul>}
    </Card>
  );
}