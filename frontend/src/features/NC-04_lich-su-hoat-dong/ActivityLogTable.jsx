// NC-04 (Việt): bảng nhật ký hoạt động (Thời gian | Thiết bị | Sự kiện | Nguồn) có phân trang
import { useState } from "react";
import Card from "../../components/Card";
import useApi from "../../hooks/useApi";

export default function ActivityLogTable() {
  const [page, setPage] = useState(1);
  const { data } = useApi(`/api/events?page=${page}&limit=10`, 15000);
  const rows = data?.items ?? [];
  const pages = data?.pages ?? 1;
  return (
    <Card title="Nhật ký hoạt động">
      <table>
        <thead><tr><th>Thời gian</th><th>Thiết bị</th><th>Sự kiện</th><th>Nguồn</th></tr></thead>
        <tbody>{rows.map((e) => (
          <tr key={e._id}><td>{new Date(e.ts).toLocaleString("vi-VN")}</td><td>{e.device}</td><td>{e.event}</td><td>{e.source}</td></tr>
        ))}</tbody>
      </table>
      <div className="actions">
        <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
        <span className="muted">{page} / {pages}</span>
        <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</button>
      </div>
    </Card>
  );
}