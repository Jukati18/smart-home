// Settings page: K' Von's notification form + Viet's auto-off switch (NC-02). NC-10 (Viet)
import NotifySettingsForm from "../features/NC-06_thong-bao/NotifySettingsForm";
import AutoOffToggle from "../features/NC-02_hien-dien/AutoOffToggle";
export default function Settings() {
  return (<><h1>Cài đặt</h1><p className="muted">Tùy chỉnh cảnh báo, thiết bị và chế độ tự động.</p><NotifySettingsForm /><AutoOffToggle /></>);
}