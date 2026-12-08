// NC-09 (K' Vớn): form Đăng nhập + Đăng ký (giữ named exports cho AuthPage.jsx)
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Card from "../../components/Card";
import { apiPublicGet, apiPublicPost } from "../../lib/api";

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
  const [code, setCode] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpNotice, setOtpNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [setup, setSetup] = useState({
    loaded: false,
    hasOwner: false,
    requireClaimCode: false,
    requireEmailOtp: true,
  });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    apiPublicGet("/api/auth/setup-status")
      .then((data) => {
        if (!alive) return;
        setSetup({
          loaded: true,
          hasOwner: Boolean(data?.hasOwner),
          requireClaimCode: Boolean(data?.requireClaimCode),
          requireEmailOtp: data?.requireEmailOtp !== false,
        });
      })
      .catch(() => {
        if (alive) setSetup({ loaded: true, hasOwner: true, requireClaimCode: false, requireEmailOtp: true });
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const needInviteCode = setup.loaded && setup.hasOwner;
  const needClaimCode = setup.loaded && !setup.hasOwner && setup.requireClaimCode;

  const requestOtp = async () => {
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      const payload = { email };
      if (needInviteCode) payload.inviteCode = code.trim();
      if (needClaimCode) payload.claimCode = code.trim();

      const res = await apiPublicPost("/api/auth/request-otp", payload);
      setOtpSent(true);
      setCooldown(res?.cooldownSeconds || 60);
      setOtpNotice(
        res?.delivery === "console"
          ? "Chưa cấu hình SMTP: mã OTP 6 số đã được in ra terminal backend."
          : "Đã gửi mã OTP 6 số tới email của bạn (hiệu lực 5 phút)."
      );
    } catch (err) {
      setError(err.message || "Không gửi được mã OTP");
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (setup.requireEmailOtp && !otpSent) {
      await requestOtp();
      return;
    }

    setError("");
    setSuccess("");
    setLoading(true);
    try {
      const payload = { name, email, password };
      if (needInviteCode) payload.inviteCode = code.trim();
      if (needClaimCode) payload.claimCode = code.trim();
      if (setup.requireEmailOtp) payload.otp = otp.trim();

      await apiPublicPost("/api/auth/register", payload);
      setName("");
      setEmail("");
      setPassword("");
      setCode("");
      setOtp("");
      setOtpSent(false);
      setOtpNotice("");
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
        {setup.loaded && !setup.hasOwner && (
          <p className="muted" style={{ marginTop: 0 }}>
            {needClaimCode
              ? "Kích hoạt lần đầu: nhập mã thiết bị để tạo tài khoản Chủ nhà."
              : "Tài khoản đầu tiên đăng ký sẽ trở thành Chủ nhà."}
          </p>
        )}
        <input
          placeholder="Họ tên"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={otpSent}
          required
        />
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={otpSent}
          required
        />
        <input
          type="password"
          placeholder="Mật khẩu (tối thiểu 6 ký tự)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          disabled={otpSent}
          required
        />
        {needClaimCode && (
          <input
            placeholder="Mã thiết bị (trên ESP32 / .env)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={otpSent}
            required
          />
        )}
        {needInviteCode && (
          <input
            placeholder="Mã mời từ Chủ nhà (VD: A1B2-C3D4)"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={otpSent}
            required
          />
        )}
        {otpSent && (
          <>
            {otpNotice && <p className="muted" style={{ margin: "0 0 10px" }}>{otpNotice}</p>}
            <input
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              placeholder="Nhập mã OTP 6 chữ số"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              required
            />
          </>
        )}
        {error && <p style={{ color: "#c0392b", margin: "0 0 10px" }}>{error}</p>}
        {success && <p style={{ color: "#1e7e34", margin: "0 0 10px" }}>{success}</p>}
        <button className="btn primary" type="submit" disabled={loading || !setup.loaded}>
          {loading
            ? (otpSent ? "Đang tạo tài khoản..." : "Đang gửi mã OTP...")
            : (setup.requireEmailOtp && !otpSent ? "Gửi mã OTP" : "Xác nhận & Tạo tài khoản")}
        </button>
        {otpSent && (
          <div className="actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setOtpSent(false);
                setOtp("");
                setOtpNotice("");
                setError("");
              }}
              disabled={loading}
            >
              Đổi thông tin
            </button>
            <button
              type="button"
              className="btn"
              onClick={requestOtp}
              disabled={loading || cooldown > 0}
            >
              {cooldown > 0 ? `Gửi lại OTP (${cooldown}s)` : "Gửi lại OTP"}
            </button>
          </div>
        )}
      </form>
    </Card>
  );
}
