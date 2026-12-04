// NC-09 (K' Vớn): trang Tài khoản - xem/cập nhật hồ sơ và đổi mật khẩu
import { useEffect, useState } from "react";
import Card from "../../components/Card";
import { apiGet, apiSend } from "../../lib/api";

export default function AccountForm() {
  const [saved, setSaved] = useState({ name: "", email: "", role: "Chủ nhà" });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdMsg, setPwdMsg] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet("/api/me")
      .then(({ user }) => {
        if (!alive || !user) return;
        const next = { name: user.name || "", email: user.email || "", role: user.role || "Chủ nhà" };
        setSaved(next);
        setName(next.name);
        setEmail(next.email);
      })
      .catch((err) => alive && setProfileErr(err.message));
    return () => { alive = false; };
  }, []);

  const resetProfile = () => {
    setName(saved.name);
    setEmail(saved.email);
    setProfileErr("");
    setProfileMsg("");
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileErr("");
    setProfileMsg("");
    setSavingProfile(true);
    try {
      const { user } = await apiSend("/api/me", "PUT", { name, email });
      const next = { name: user.name, email: user.email, role: user.role || saved.role };
      setSaved(next);
      setName(next.name);
      setEmail(next.email);
      setProfileMsg("Đã lưu thông tin tài khoản.");
    } catch (err) {
      setProfileErr(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setPwdErr("");
    setPwdMsg("");
    if (newPassword !== confirmPassword) {
      setPwdErr("Xác nhận mật khẩu mới không khớp.");
      return;
    }
    setSavingPwd(true);
    try {
      await apiSend("/api/me/password", "PUT", { currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwdMsg("Đổi mật khẩu thành công.");
    } catch (err) {
      setPwdErr(err.message);
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <>
      <Card title="Thông tin cá nhân">
        <form onSubmit={saveProfile}>
          <p className="muted">Thông tin dùng cho tài khoản SmartHome.</p>
          <div className="field">
            <span>Họ và tên</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Người dùng" required />
          </div>
          <div className="field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nguoidung@example.com" required />
          </div>
          <hr />
          <div className="field"><span className="muted">Vai trò</span><strong>{saved.role}</strong></div>
          <div className="field"><span>Ngôn ngữ</span><span className="muted">Tiếng Việt</span></div>
          {profileErr && <p style={{ color: "#c0392b" }}>{profileErr}</p>}
          {profileMsg && <p className="muted">{profileMsg}</p>}
          <div className="actions">
            <button type="button" className="btn" onClick={resetProfile}>Hủy</button>
            <button type="submit" className="btn primary" disabled={savingProfile}>
              {savingProfile ? "Đang lưu..." : "Lưu thông tin"}
            </button>
          </div>
        </form>
      </Card>

      <Card title="Đổi mật khẩu">
        <form onSubmit={changePassword}>
          <div className="field">
            <span>Mật khẩu hiện tại</span>
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          </div>
          <div className="field">
            <span>Mật khẩu mới</span>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={6} required />
          </div>
          <div className="field">
            <span>Nhập lại mật khẩu mới</span>
            <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={6} required />
          </div>
          {pwdErr && <p style={{ color: "#c0392b" }}>{pwdErr}</p>}
          {pwdMsg && <p className="muted">{pwdMsg}</p>}
          <div className="actions">
            <button type="submit" className="btn primary" disabled={savingPwd}>
              {savingPwd ? "Đang cập nhật..." : "Đổi mật khẩu"}
            </button>
          </div>
        </form>
      </Card>
    </>
  );
}
