// NC-01 (Tùng): nhận trạng thái đèn LED WS2812 từ topic smarthome/status/light,
// broadcast qua WebSocket và ghi Lịch sử hoạt động (NC-04) khi người dùng ra lệnh giọng nói.
import { logEvent } from "../NC-04_lich-su-hoat-dong/eventsRepo.js";

const VALID_BY = new Set(["voice", "all-off", "boot"]);
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

let lastLightState = null;

export function getLightState() {
  return lastLightState;
}

export function handleLight(raw, broadcast, { retained = false } = {}) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }

  if (
    !data ||
    typeof data.on !== "boolean" ||
    typeof data.color !== "string" ||
    !HEX_COLOR_RE.test(data.color) ||
    !VALID_BY.has(data.by)
  ) {
    return;
  }

  const color = data.color.toUpperCase();
  const prev = lastLightState;
  const ts = Date.now();
  lastLightState = { on: data.on, color, by: data.by, ts };

  broadcast({ type: "light", on: data.on, color, by: data.by, ts });

  if (!retained && data.by === "voice") {
    let event = null;
    if (!prev) {
      event = data.on ? "Bật đèn" : "Tắt đèn";
    } else if (!prev.on && data.on) {
      event = "Bật đèn";
    } else if (prev.on && !data.on) {
      event = "Tắt đèn";
    } else if (prev.on && data.on && prev.color !== color) {
      event = "Đổi màu";
    }

    if (event) {
      logEvent({ type: "light", device: "Đèn LED", event, source: "Giọng nói" }).catch((e) =>
        console.error("[NC-01] ghi nhật ký lỗi:", e.message)
      );
    }
  }
}
