// NC-09 (K' Vớn): ký, xác thực JWT cho REST API và WebSocket
import jwt from "jsonwebtoken";

export function createAuthHelpers({ secret, getSecret, expiresIn = "7d" } = {}) {
    function resolveSecret() {
        const value = secret ?? getSecret?.();
        if (!value) {
            const err = new Error("Thiếu cấu hình JWT_SECRET");
            err.status = 500;
            throw err;
        }
        return value;
    }

    function signToken(user) {
        return jwt.sign(
            { sub: user.id, email: user.email, name: user.name },
            resolveSecret(),
            { expiresIn }
        );
    }

    function verifyToken(token) {
        const payload = jwt.verify(token, resolveSecret());
        return {
            id: payload.sub,
            userId: payload.sub,
            email: payload.email,
            name: payload.name,
        };
    }

    // Middleware bảo vệ REST API: đọc header Authorization: Bearer <token>
    function requireAuth(req, res, next) {
        let jwtSecret;
        try {
            jwtSecret = resolveSecret();
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }

        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({ error: "Chưa đăng nhập hoặc thiếu token" });
        }

        const token = header.slice(7).trim();
        try {
            const payload = jwt.verify(token, jwtSecret);
            req.user = {
                id: payload.sub,
                userId: payload.sub,
                email: payload.email,
                name: payload.name,
            };
            return next();
        } catch {
            return res.status(401).json({ error: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn" });
        }
    }

    // Helper cho WebSocket (hub.js): đọc token từ query ?token=... trong req.url
    function verifyWsToken(urlOrReq) {
        try {
            const rawUrl = typeof urlOrReq === "string" ? urlOrReq : urlOrReq?.url || "";
            const token = new URL(rawUrl, "http://localhost").searchParams.get("token");
            if (!token) return null;
            return verifyToken(token);
        } catch {
            return null;
        }
    }

    return { signToken, verifyToken, requireAuth, verifyWsToken };
}
