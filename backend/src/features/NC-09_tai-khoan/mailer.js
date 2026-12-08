// NC-09 (K' Vớn): gửi email OTP qua Gmail SMTP (nodemailer); thiếu cấu hình SMTP thì in OTP ra terminal
import nodemailer from "nodemailer";

export function createOtpMailer({ getSmtpConfig } = {}) {
    let cachedKey = "";
    let cachedTransport = null;

    function getTransport(smtp) {
        const key = `${smtp.host}|${smtp.port}|${smtp.user}|${smtp.pass}`;
        if (!cachedTransport || cachedKey !== key) {
            cachedKey = key;
            cachedTransport = nodemailer.createTransport({
                host: smtp.host || "smtp.gmail.com",
                port: smtp.port || 465,
                secure: (smtp.port || 465) === 465,
                auth: {
                    user: smtp.user,
                    pass: smtp.pass,
                },
            });
        }
        return cachedTransport;
    }

    async function sendRegisterOtp({ email, code }) {
        const smtp = (typeof getSmtpConfig === "function" ? getSmtpConfig() : null) || {};
        if (!smtp.user || !smtp.pass) {
            console.log(`[NC-09] Chưa cấu hình SMTP -> OTP đăng ký cho ${email}: ${code} (hết hạn sau 5 phút)`);
            return { delivered: "console" };
        }

        const transporter = getTransport(smtp);
        const from = smtp.from || `SmartHome <${smtp.user}>`;
        await transporter.sendMail({
            from,
            to: email,
            subject: "Mã xác thực OTP đăng ký SmartHome",
            text: `Mã OTP xác thực đăng ký tài khoản SmartHome của bạn là: ${code}\nMã có hiệu lực trong 5 phút. Không chia sẻ mã này cho người khác.`,
            html: `<p>Mã OTP xác thực đăng ký tài khoản <b>SmartHome</b> của bạn là:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px;">${code}</p><p>Mã có hiệu lực trong <b>5 phút</b>. Không chia sẻ mã này cho người khác.</p>`,
        });
        return { delivered: "email" };
    }

    return { sendRegisterOtp };
}
