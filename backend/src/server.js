// Entry point of the backend: attaches Express (REST) + WebSocket + MQTT to one server. NC-10 (Viet)
import http from "http";
import express from "express";
import cors from "cors";
import { config } from "./config.js";
import { initWs, broadcast } from "./ws/hub.js";
import { connectMqtt } from "./mqtt/client.js";
import { handleEnv } from "./features/CB-01_nhiet-do-do-am/envHandler.js";
import { handleMotion, startAbsenceWatcher } from "./features/NC-02_hien-dien/motionHandler.js";
import { connectDb } from "./db/mongo.js";
import eventsRouter from "./features/NC-04_lich-su-hoat-dong/eventsRoutes.js";
import presenceRouter from "./features/NC-02_hien-dien/presenceRoutes.js";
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
app.use("/api", readingsRouter);  // NC-05: /api/readings
app.use("/api", settingsRouter);  // NC-06: /api/settings
// TODO: REST routes (/api/fan, /api/chat) of Tung's features will be added here

const server = http.createServer(app); // WebSocket shares the same port as Express
initWs(server);

await connectDb(); // phải nối DB xong rồi mới nhận MQTT, tránh ghi khi DB chưa sẵn sàng

let curtain;
const deviceHealth = createDeviceHealthTracker({
  offlineTimeoutMs: config.deviceOfflineTimeoutMs,
  onStatusChange: ({ online, reason, ts }) => {
    curtain?.curtainService.setDeviceOnline(online);
    broadcast({ type: "device", online, ts });
    if (!online) {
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

curtain = initCurtainFeature({ mqttClient, broadcast });
app.use("/api", curtain.curtainRouter); // CB-03: /api/curtain, /api/curtain/calibrate
deviceHealth.startWatcher();

// NC-02: start the background timer; onAbsent runs once after 10 minutes without presence
startAbsenceWatcher(broadcast, () => {
  // TODO: publish "off" to config.topics.fan (needs Tung's payload format)
  // One command for every device; ESP32 firmware handles smarthome/cmd/all-off (Tung: relay + LED, K' Von: Stepper 28BYJ-48)
  mqttClient.publish(config.topics.allOff, "off");
});

server.listen(config.port, () => console.log(`Backend chạy tại http://localhost:${config.port}`));