// Entry point of the backend: attaches Express (REST) + WebSocket + MQTT to one server. NC-10 (Viet)
import http from "http";
import express from "express";
import cors from "cors";
import { config } from "./config.js";
import { initWs, broadcast } from "./ws/hub.js";
import { connectMqtt } from "./mqtt/client.js";
import { handleEnv } from "./features/CB-01_nhiet-do-do-am/envHandler.js";
import { handleLight } from "./features/NC-01_giong-noi/lightHandler.js";
import { handleMotion, startAbsenceWatcher } from "./features/NC-02_hien-dien/motionHandler.js";
import { connectDb } from "./db/mongo.js";
import eventsRouter from "./features/NC-04_lich-su-hoat-dong/eventsRoutes.js";
import presenceRouter from "./features/NC-02_hien-dien/presenceRoutes.js";
import fanRouter from "./features/CB-02_quat/fanRoutes.js";
import { initFan, markFanOffByAllOff, markFanOffByOffline } from "./features/CB-02_quat/fanService.js";
import chatRouter from "./features/NC-08_chatbot/chatRoutes.js";
import profileRouter from "./features/NC-08_chatbot/profileRoutes.js";
import { ensureChatIndexes } from "./features/NC-08_chatbot/chatsRepo.js";
import { startHabitAnalyzer } from "./features/NC-08_chatbot/habitAnalyzer.js";
import forecastRouter from "./features/NC-11_du-bao/forecastRoutes.js";
import { startForecastWatcher } from "./features/NC-11_du-bao/forecastWatcher.js";
import authRouter from "./features/NC-09_tai-khoan/index.js";
import readingsRouter from "./features/NC-05_bieu-do/index.js";
import settingsRouter, { checkOfflineAlert, createDeviceHealthTracker } from "./features/NC-06_thong-bao/index.js";
import { initCurtainFeature } from "./features/CB-03_rem/index.js";

const app = express();
app.use(cors());          // allow the frontend (port 5173) to call the API (port 3000)
app.use(express.json());
app.get("/api/health", (req, res) => res.json({ ok: true })); // health check
app.use("/api", authRouter);      // NC-09: /api/auth/*, /api/me
app.use("/api", eventsRouter);    // NC-04: /api/events, /api/summary/today
app.use("/api/presence", presenceRouter); // NC-02: away-mode switch
app.use("/api/fan", fanRouter); // CB-02 (Tung): fan on/off
app.use("/api", chatRouter); // NC-08 (Tung): /api/chat, /api/chats
app.use("/api/profile", profileRouter); // NC-08 (Tung): personalization profile
app.use("/api", forecastRouter); // NC-11 (Tung): /api/forecast, /api/anomalies (data written by worker/)
app.use("/api", readingsRouter);  // NC-05: /api/readings
app.use("/api", settingsRouter);  // NC-06: /api/settings

const server = http.createServer(app); // WebSocket shares the same port as Express
initWs(server);

await connectDb(); // phải nối DB xong rồi mới nhận MQTT, tránh ghi khi DB chưa sẵn sàng
await ensureChatIndexes(); // NC-08
startHabitAnalyzer(); // NC-08: learn room habits now and every 6 hours
startForecastWatcher(); // NC-11: push forecasts/anomalies from the Python worker every minute

let curtain;
const deviceHealth = createDeviceHealthTracker({
  offlineTimeoutMs: config.deviceOfflineTimeoutMs,
  onStatusChange: ({ online, reason, ts }) => {
    curtain?.curtainService.setDeviceOnline(online);
    broadcast({ type: "device", online, ts });
    if (!online) {
      markFanOffByOffline(); // CB-02: khi ESP32 mất điện/reset, relay tự tắt -> đồng bộ nút quạt trên web về Tắt
      checkOfflineAlert({ reason, ts }).catch((e) => console.error("[NC-06]", e.message));
    }
  },
});
// Routing: each MQTT topic goes to its own handler
const mqttClient = connectMqtt((topic, raw, packet) => {
  const retained = Boolean(packet?.retain);
  if (topic === config.topics.deviceStatus) deviceHealth.handleLwtMessage(raw);
  if (topic === config.topics.env) {
    deviceHealth.observeEnv(raw, { retained });
    handleEnv(raw, broadcast);
  }
  if (topic === config.topics.motion) {
    deviceHealth.observeMotion(raw, { retained });
    handleMotion(raw, broadcast); // NC-02
  }
  if (topic === config.topics.lightStatus) {
    handleLight(raw, broadcast, { retained }); // NC-01
  }
  if (topic === config.topics.curtainStatus && curtain) {
    const snap = curtain.handleCurtainStatus(raw);
    if (snap) {
      if (!retained) deviceHealth.markAlive();
      else if (deviceHealth.getStatus().known && !deviceHealth.getStatus().online) {
        curtain.curtainService.setDeviceOnline(false); // Tránh kẹt moving:true retained khi thiết bị đang offline
      }
    }
  }
});

initFan(mqttClient); // CB-02: fanService publishes commands through this client
curtain = initCurtainFeature({ mqttClient, broadcast });
app.use("/api", curtain.curtainRouter); // CB-03: /api/curtain, /api/curtain/calibrate
deviceHealth.startWatcher();

// NC-02: start the background timer; onAbsent runs once after 10 minutes without presence
startAbsenceWatcher(broadcast, () => {
  // CB-02: the firmware turns the relay off on all-off; only sync the fan state shown on the web
  markFanOffByAllOff();
  // One command for every device; the ESP32 firmware must handle this topic (Tung: relay + LED, K' Von: Stepper 28BYJ-48)
  mqttClient.publish(config.topics.allOff, "off");
});

server.listen(config.port, () => console.log(`Backend chạy tại http://localhost:${config.port}`));