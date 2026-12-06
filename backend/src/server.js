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
import fanRouter from "./features/CB-02_quat/fanRoutes.js";
import { initFan, markFanOffByAllOff } from "./features/CB-02_quat/fanService.js";
import chatRouter from "./features/NC-08_chatbot/chatRoutes.js";
import profileRouter from "./features/NC-08_chatbot/profileRoutes.js";
import { ensureChatIndexes } from "./features/NC-08_chatbot/chatsRepo.js";
import { startHabitAnalyzer } from "./features/NC-08_chatbot/habitAnalyzer.js";
import forecastRouter from "./features/NC-11_du-bao/forecastRoutes.js";
import { startForecastWatcher } from "./features/NC-11_du-bao/forecastWatcher.js";

const app = express();
app.use(cors());          // allow the frontend (port 5173) to call the API (port 3000)
app.use(express.json());
app.get("/api/health", (req, res) => res.json({ ok: true })); // health check
app.use("/api", eventsRouter); // NC-04: /api/events, /api/summary/today
app.use("/api/presence", presenceRouter); // NC-02: away-mode switch
app.use("/api/fan", fanRouter); // CB-02 (Tung): fan on/off
app.use("/api", chatRouter); // NC-08 (Tung): /api/chat, /api/chats
app.use("/api/profile", profileRouter); // NC-08 (Tung): personalization profile
app.use("/api", forecastRouter); // NC-11 (Tung): /api/forecast, /api/anomalies (data written by worker/)
// TODO: REST routes (/api/...) of each feature will be added here

const server = http.createServer(app); // WebSocket shares the same port as Express
initWs(server);

await connectDb(); // phải nối DB xong rồi mới nhận MQTT, tránh ghi khi DB chưa sẵn sàng
await ensureChatIndexes(); // NC-08
startHabitAnalyzer(); // NC-08: learn room habits now and every 6 hours
startForecastWatcher(); // NC-11: push forecasts/anomalies from the Python worker every minute

// Routing: each MQTT topic goes to its own handler
const mqttClient = connectMqtt((topic, raw) => {
  if (topic === config.topics.env) handleEnv(raw, broadcast);
  if (topic === config.topics.motion) handleMotion(raw, broadcast); // NC-02
});
initFan(mqttClient); // CB-02: fanService publishes commands through this client

// NC-02: start the background timer; onAbsent runs once after 10 minutes without presence
startAbsenceWatcher(broadcast, () => {
  // CB-02: the firmware turns the relay off on all-off; only sync the fan state shown on the web
  markFanOffByAllOff();
  // TODO: publish "close" to config.topics.curtain (needs K' Von's payload format)
  // One command for every device; the ESP32 firmware must handle this topic (Tung: relay + LED, K' Von: servo)
  mqttClient.publish(config.topics.allOff, "off");
});

server.listen(config.port, () => console.log(`Backend chạy tại http://localhost:${config.port}`));