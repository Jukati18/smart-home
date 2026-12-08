// NC-06 (K' Vớn): smoke test độc lập cho settings singleton, Telegram cooldown và bảo mật log (không cần .env)
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAuthHelpers } from "../NC-09_tai-khoan/authMiddleware.js";
import { createSettingsRepo, DEFAULT_SETTINGS, GLOBAL_SETTINGS_ID } from "./settingsRepo.js";
import { createSettingsRouter } from "./settingsRoutes.js";
import { createTelegramService } from "./telegramService.js";
import { createAlertService } from "./alertService.js";
import { createDeviceHealthTracker } from "./deviceHealth.js";

function createMockSettingsDb() {
    const store = new Map();
    const col = {
        async findOne(q) { return store.get(q._id) || null; },
        async updateOne(filter, update, opts) {
            const current = store.get(filter._id) || (opts?.upsert ? { _id: filter._id } : null);
            if (!current) return { matchedCount: 0 };
            store.set(filter._id, { ...current, ...(update.$set || {}) });
            return { matchedCount: 1 };
        },
    };
    return { store, db: { collection: (name) => { assert.equal(name, "settings"); return col; } } };
}

test("NC-06 settings API & Telegram alerts: singleton, cooldown only after success, no token in logs", async (t) => {
    const mockDb = createMockSettingsDb();
    const settingsRepo = createSettingsRepo({ getDb: () => mockDb.db });
    const authHelpers = createAuthHelpers({ secret: "test-secret", expiresIn: "1h" });
    const token = authHelpers.signToken({ id: "u1", email: "von@example.com", name: "K' Vớn" });

    const app = express();
    app.use(express.json());
    app.use("/api", createSettingsRouter({ settingsRepo, requireAuth: authHelpers.requireAuth }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    t.after(() => server.close());
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    // 1. Default settings returned before first write
    const getRes = await fetch(`${baseUrl}/settings`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(getRes.status, 200);
    assert.deepEqual(await getRes.json(), DEFAULT_SETTINGS);

    // 2. Partial update keeps singleton _id="global" and rejects invalid values
    const badPut = await fetch(`${baseUrl}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ tempThreshold: 999 }),
    });
    assert.equal(badPut.status, 400);

    const okPut = await fetch(`${baseUrl}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ tempThreshold: 30, motionAlert: true }),
    });
    assert.equal(okPut.status, 200);
    const updated = await okPut.json();
    assert.equal(updated.tempThreshold, 30);
    assert.equal(updated.humidityThreshold, DEFAULT_SETTINGS.humidityThreshold);
    assert.equal(updated.motionAlert, true);
    assert.equal(mockDb.store.size, 1);
    assert.ok(mockDb.store.has(GLOBAL_SETTINGS_ID));

    // 3. Telegram failure must NOT lock cooldown and must NOT log secret token
    let clock = 1_000_000;
    let shouldFail = true;
    const sentCalls = [];
    const loggedErrors = [];
    const secretToken = "123456:SUPER-SECRET-BOT-TOKEN";

    const telegramService = createTelegramService({
        botToken: secretToken,
        defaultChatId: "99999",
        cooldownMs: 600_000,
        nowFn: () => clock,
        logger: { error: (...args) => loggedErrors.push(args.join(" ")) },
        fetchFn: async (url, init) => {
            sentCalls.push({ url, body: JSON.parse(init.body) });
            if (shouldFail) return { ok: false, status: 502 };
            return { ok: true, status: 200 };
        },
    });
    const alertService = createAlertService({ settingsRepo, telegramService });

    // First attempt fails -> does NOT lock cooldown
    const [failRes] = await alertService.checkEnvAlert({ temperature: 32, humidity: 60, ts: clock });
    assert.equal(failRes.sent, false);
    assert.equal(failRes.reason, "http_error");
    assert.equal(loggedErrors.some((msg) => msg.includes(secretToken)), false);

    // Immediate retry succeeds once Telegram recovers
    shouldFail = false;
    const [okRes] = await alertService.checkEnvAlert({ temperature: 32, humidity: 60, ts: clock });
    assert.equal(okRes.sent, true);

    // Next attempt within 10 minutes is blocked by cooldown
    clock += 60_000;
    const [coolRes] = await alertService.checkEnvAlert({ temperature: 33, humidity: 60, ts: clock });
    assert.equal(coolRes.sent, false);
    assert.equal(coolRes.reason, "cooldown");

    // Motion alert uses its own independent cooldown bucket
    const motionRes = await alertService.checkMotionAlert({ present: true, ts: clock });
    assert.equal(motionRes.sent, true);
    assert.equal(sentCalls.length, 3);

    // Offline alert uses its own independent "offline" cooldown bucket
    const offlineRes = await alertService.checkOfflineAlert({ reason: "lwt", ts: clock });
    assert.equal(offlineRes.sent, true);
    assert.equal(sentCalls.length, 4);
    assert.match(sentCalls[3].body.text, /LWT/);

    const offlineCooldown = await alertService.checkOfflineAlert({ reason: "timeout", ts: clock + 1000 });
    assert.equal(offlineCooldown.sent, false);
    assert.equal(offlineCooldown.reason, "cooldown");

    // Anomaly alert only fires for severity === "critical" and respects its own cooldown
    const warnAnomaly = await alertService.checkAnomalyAlert({ severity: "warning", message: "Nhẹ", ts: clock });
    assert.equal(warnAnomaly.sent, false);
    assert.equal(warnAnomaly.reason, "not_critical");

    const critAnomaly = await alertService.checkAnomalyAlert({
        severity: "critical",
        message: "Nhiệt độ tăng đột biến +4°C",
        ts: clock,
    });
    assert.equal(critAnomaly.sent, true);
    assert.match(sentCalls[sentCalls.length - 1].body.text, /bất thường nghiêm trọng/);

    const critCooldown = await alertService.checkAnomalyAlert({
        severity: "critical",
        message: "Lặp lại",
        ts: clock + 1000,
    });
    assert.equal(critCooldown.sent, false);
    assert.equal(critCooldown.reason, "cooldown");
});

test("NC-06 deviceHealth tracker: LWT, valid MQTT activity, retained guard, and timeout transitions", () => {
    let clock = 10_000;
    const transitions = [];
    const tracker = createDeviceHealthTracker({
        offlineTimeoutMs: 60_000,
        nowFn: () => clock,
        onStatusChange: (ev) => transitions.push(ev),
    });

    assert.deepEqual(tracker.getStatus(), { known: false, online: false, lastSeenAt: null });

    // Invalid or retained sensor packets do not mark device alive
    assert.equal(tracker.observeEnv("bad-json"), null);
    assert.equal(tracker.observeEnv(JSON.stringify({ temperature: 28, humidity: 60 }), { retained: true }), null);
    assert.equal(transitions.length, 0);

    // Live valid env packet transitions to online once
    tracker.observeEnv(JSON.stringify({ temperature: 28.5, humidity: 65 }));
    clock += 5_000;
    tracker.observeMotion(JSON.stringify({ present: false }));
    assert.equal(transitions.length, 1);
    assert.equal(transitions[0].online, true);
    assert.equal(tracker.getStatus().lastSeenAt, 15_000);

    // LWT "offline" immediately marks device offline
    clock += 2_000;
    tracker.handleLwtMessage("offline");
    assert.equal(transitions.length, 2);
    assert.equal(transitions[1].online, false);
    assert.equal(transitions[1].reason, "lwt");

    // Duplicate "offline" does not emit redundant transition
    tracker.handleLwtMessage(JSON.stringify({ online: false }));
    assert.equal(transitions.length, 2);

    // LWT "online" recovers state, then inactivity >= 60s triggers timeout
    clock += 3_000;
    tracker.handleLwtMessage("online");
    assert.equal(transitions.length, 3);
    assert.equal(transitions[2].online, true);

    clock += 59_999;
    assert.equal(tracker.checkTimeout(), false);
    clock += 1;
    assert.equal(tracker.checkTimeout(), true);
    assert.equal(transitions.length, 4);
    assert.equal(transitions[3].online, false);
    assert.equal(transitions[3].reason, "timeout");
});
