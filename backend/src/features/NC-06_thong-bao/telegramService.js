// NC-06 (K' Vớn): gửi cảnh báo qua Telegram Bot API kèm chống spam cooldown (lưu RAM, reset khi restart)
export const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000; // 10 phút

export function createTelegramService({
    botToken,
    getBotToken,
    defaultChatId,
    getDefaultChatId,
    cooldownMs,
    getCooldownMs,
    timeoutMs = 5000,
    fetchFn = fetch,
    nowFn = () => Date.now(),
    logger = console,
} = {}) {
    const lastSentAt = new Map(); // Lưu thời điểm gửi thành công gần nhất theo từng loại cảnh báo
    const inFlight = new Set();   // Chống bắn đúp song song trong lúc request trước đang chờ phản hồi

    function resolveCooldown() {
        const val = cooldownMs ?? getCooldownMs?.();
        return typeof val === "number" && val >= 0 ? val : DEFAULT_COOLDOWN_MS;
    }

    async function sendAlert({ type, text, chatId }) {
        const token = botToken ?? getBotToken?.();
        const targetChatId = (typeof chatId === "string" && chatId.trim()) || defaultChatId || getDefaultChatId?.();
        if (!token || !targetChatId) {
            return { sent: false, reason: "not_configured" };
        }
        if (inFlight.has(type)) {
            return { sent: false, reason: "in_flight" };
        }

        const now = nowFn();
        const prev = lastSentAt.get(type);
        if (prev !== undefined && now - prev < resolveCooldown()) {
            return { sent: false, reason: "cooldown" };
        }

        inFlight.add(type);
        try {
            const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ chat_id: targetChatId, text }),
                signal: AbortSignal.timeout(timeoutMs),
            });

            if (!res.ok) {
                // Không log token hay URL chứa token để tránh lộ bí mật
                logger.error(`[NC-06] Telegram API trả lỗi HTTP ${res.status} (type=${type})`);
                return { sent: false, reason: "http_error", status: res.status };
            }

            // Chỉ ghi nhận cooldown sau khi Telegram xác nhận gửi thành công
            lastSentAt.set(type, nowFn());
            return { sent: true };
        } catch (err) {
            logger.error(`[NC-06] Gửi Telegram thất bại (type=${type}): ${err?.name || "Error"}`);
            return { sent: false, reason: "network_error" };
        } finally {
            inFlight.delete(type);
        }
    }

    return { sendAlert };
}
