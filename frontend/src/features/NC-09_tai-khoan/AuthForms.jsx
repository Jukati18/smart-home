// NC-09 (K' Vớn): form Đăng nhập + Đăng ký (giữ named exports cho AuthPage.jsx)
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Card from "../../components/Card";
import { apiPublicPost } from "../../lib/api";

export function LoginForm() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiPublicPost("/api/auth/login", { email, password });
      localStorage.setItem("token", data.token);
      navigate("/");
    } catch (err) {
      setError(err.message || "Đăng nhập thất bại");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Đăng nhập" className="auth">
      <form onSubmit={onSubmit}>
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Mật khẩu"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <p style={{ color: "#c0392b", margin: "0 0 10px" }}>{error}</p>}
        <button className="btn primary" type="submit" disabled={loading}>
          {loading ? "Đang đăng nhập..." : "Đăng nhập"}
        </button>
      </form>
    </Card>
  );
}

export function RegisterForm({ onSuccess } = {}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      await apiPublicPost("/api/auth/register", { name, email, password });
      setName("");
      setEmail("");
      setPassword("");
      setSuccess("Tạo tài khoản thành công!");
      setTimeout(() => {
        if (typeof onSuccess === "function") onSuccess();
        else window.location.assign("/login");
      }, 800);
    } catch (err) {
      setError(err.message || "Đăng ký thất bại");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Đăng ký" className="auth">
      <form onSubmit={onSubmit}>
        <input
          placeholder="Họ tên"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Mật khẩu (tối thiểu 6 ký tự)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          required
        />
        {error && <p style={{ color: "#c0392b", margin: "0 0 10px" }}>{error}</p>}
        {success && <p style={{ color: "#1e7e34", margin: "0 0 10px" }}>{success}</p>}
        <button className="btn primary" type="submit" disabled={loading}>
          {loading ? "Đang tạo tài khoản..." : "Tạo tài khoản"}
        </button>
      </form>
    </Card>
  );
}
