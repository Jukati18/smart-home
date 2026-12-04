// Login / register page (no menu links). NC-10 (Viet); the forms themselves are NC-09 (K' Von)
// CHANGED: show ONE form at a time and switch with a link, instead of two forms side by side
import { useState } from "react";
import { LoginForm, RegisterForm } from "../features/NC-09_tai-khoan/AuthForms";

export default function AuthPage() {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const isLogin = mode === "login";
  return (
    <>
      <nav className="navbar"><strong className="brand">SmartHome</strong></nav>
      <main className="authwrap">
        <div className="authbox">
          <h1>{isLogin ? "Chào mừng trở lại" : "Tạo tài khoản mới"}</h1>
          <p className="muted">{isLogin ? "Đăng nhập để quản lý phòng của bạn." : "Chỉ mất vài giây để bắt đầu."}</p>
          {isLogin ? <LoginForm /> : <RegisterForm onSuccess={() => setMode("login")} />}
          <p className="muted switchmode">
            {isLogin ? "Chưa có tài khoản? " : "Đã có tài khoản? "}
            <button type="button" className="linkbtn accent" onClick={() => setMode(isLogin ? "register" : "login")}>
              {isLogin ? "Đăng ký" : "Đăng nhập"}
            </button>
          </p>
        </div>
      </main>
    </>
  );
}