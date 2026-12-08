// CB-03 (K' Vớn): smoke test độc lập cho curtainService & curtainRoutes (chạy không cần .env / MQTT thật)
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAuthHelpers } from "../NC-09_tai-khoan/authMiddleware.js";
import { createCurtainService } from "./curtainService.js";
import { createCurtainRouter } from "./curtainRoutes.js";

test("CB-03 curtain API & status handling: unknown state, calibration guards, cmdId matching, non-fatal logEvent", async (t) => {
    const published = [];
    const broadcasts = [];
    const loggedEvents = [];
    let failLog = false;
    let seq = 0;

    const curtainService = createCurtainService({
        mqttClient: { publish: (topic, payload, opts) => published.push({ topic, payload: JSON.parse(payload), opts }) },
        broadcast: (msg) => broadcasts.push(msg),
        logEventFn: async (ev) => {
            loggedEvents.push(ev);
            if (failLog) throw new Error("Simulated MongoDB outage");
        },
        topicCmd: "smarthome/cmd/curtain",
        cmdTimeoutMs: 5000,
        idFn: () => `cmd-${++seq}`,
        logger: { error: () => {}, warn: () => {} },
    });
    t.after(() => curtainService.dispose());

    const authHelpers = createAuthHelpers({ secret: "test-secret", expiresIn: "1h" });
    const token = authHelpers.signToken({ id: "u1", email: "von@example.com", name: "K' Vớn" });
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

    const app = express();
    app.use(express.json());
    app.use("/api", createCurtainRouter({ curtainService, requireAuth: authHelpers.requireAuth }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    t.after(() => server.close());
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    // 1. Initial GET returns unknown state (never assumes percent)
    const initRes = await fetch(`${baseUrl}/curtain`, { headers });
    assert.equal(initRes.status, 200);
    const initState = await initRes.json();
    assert.equal(initState.known, false);
    assert.equal(initState.percent, null);

    // 2. Calibrate blocked with 503 while unknown/offline
    const calUnready = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "set_zero" }),
    });
    assert.equal(calUnready.status, 503);

    // 3. POST /curtain validates integer 0..100
    const badFloat = await fetch(`${baseUrl}/curtain`, {
        method: "POST",
        headers,
        body: JSON.stringify({ percent: 50.5 }),
    });
    assert.equal(badFloat.status, 400);

    // 4. POST /curtain succeeds even if logEvent fails (non-fatal)
    failLog = true;
    const moveRes = await fetch(`${baseUrl}/curtain`, {
        method: "POST",
        headers,
        body: JSON.stringify({ percent: 60 }),
    });
    assert.equal(moveRes.status, 200);
    const moveData = await moveRes.json();
    assert.equal(moveData.cmdId, "cmd-1");
    assert.equal(published[0].opts.retain, false);
    assert.deepEqual(published[0].payload, { cmdId: "cmd-1", percent: 60 });
    assert.match(loggedEvents[0].event, /Gửi lệnh mở rèm 60%/);
    failLog = false;

    // 5. Old retained status with mismatched cmdId updates state but does NOT clear pending
    curtainService.handleCurtainStatus(JSON.stringify({
        percent: 20, moving: true, needsCalibration: false, cmdId: "old-cmd",
    }));
    assert.equal(curtainService.getStatus().known, true);
    assert.equal(curtainService.getStatus().percent, 20);
    assert.equal(curtainService.getStatus().pending, true);

    // 6. Both jog and set_zero return 409 while moving === true
    const jogMoving = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "jog", steps: -200 }),
    });
    assert.equal(jogMoving.status, 409);

    const zeroMoving = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "set_zero" }),
    });
    assert.equal(zeroMoving.status, 409);

    // 7. Matching cmdId clears pending and stops moving (at 60% = 1200/2000 steps)
    curtainService.handleCurtainStatus(JSON.stringify({
        percent: 60, steps: 1200, maxSteps: 2000, moving: false, needsCalibration: false, cmdId: "cmd-1",
    }));
    assert.equal(curtainService.getStatus().pending, false);
    assert.equal(curtainService.getStatus().percent, 60);
    assert.equal(curtainService.getStatus().steps, 1200);
    assert.equal(curtainService.getStatus().maxSteps, 2000);
    assert.equal(broadcasts.at(-1).type, "curtain");

    // 8. Trim/re-zero MUST be rejected with 409 when curtain is NOT at 0% (prevents turning 60%/100% into 0%)
    const jogAt60 = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "jog", steps: -50 }),
    });
    assert.equal(jogAt60.status, 409);

    const zeroAt60 = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "set_zero" }),
    });
    assert.equal(zeroAt60.status, 409);

    // 9. Once curtain returns to 0%, fine trim validates |steps| <= 200 and allows ±50..±200 & set_zero
    curtainService.handleCurtainStatus(JSON.stringify({
        percent: 0, steps: 0, maxSteps: 2000, moving: false, needsCalibration: true, cmdId: "cmd-home",
    }));

    const badJog = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "jog", steps: 500 }),
    });
    assert.equal(badJog.status, 400);

    const okJog = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "jog", steps: -50 }),
    });
    assert.equal(okJog.status, 200);
    assert.deepEqual(published[1].payload, { cmdId: "cmd-2", action: "jog", steps: -50 });

    const okZero = await fetch(`${baseUrl}/curtain/calibrate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "set_zero" }),
    });
    assert.equal(okZero.status, 200);
    assert.deepEqual(published[2].payload, { cmdId: "cmd-3", action: "set_zero" });
});
