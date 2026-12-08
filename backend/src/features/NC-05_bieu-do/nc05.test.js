// NC-05 (K' Vớn): smoke test độc lập cho GET /api/readings (chạy không cần .env / MongoDB thật)
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAuthHelpers } from "../NC-09_tai-khoan/authMiddleware.js";
import { createReadingsRepo } from "./readingsRepo.js";
import { createForecastProvider, createReadingsRouter } from "./readingsRoutes.js";

function createMockReadingsDb(sampleDocs) {
    const capturedPipelines = [];
    const col = {
        aggregate(pipeline) {
            capturedPipelines.push(pipeline);
            const matchStage = pipeline.find((s) => s.$match)?.$match;
            const from = matchStage?.ts?.$gte?.getTime() ?? 0;
            const to = matchStage?.ts?.$lte?.getTime() ?? Infinity;
            const filtered = sampleDocs
                .filter((d) => d.ts.getTime() >= from && d.ts.getTime() <= to)
                .sort((a, b) => a.ts - b.ts);
            return { async toArray() { return filtered; } };
        },
    };
    return {
        capturedPipelines,
        db: { collection: (name) => { assert.equal(name, "readings"); return col; } },
    };
}

test("NC-05 readings API: auth, range validation, aggregation bins, Unix ms ascending", async (t) => {
    const now = Date.UTC(2026, 11, 3, 10, 0, 0);
    const docs = [
        { ts: new Date(now - 50 * 60 * 1000), temperature: 28.44, humidity: 65.12 },
        { ts: new Date(now - 20 * 60 * 1000), temperature: 29.16, humidity: 63.88 },
        { ts: new Date(now - 5 * 60 * 60 * 1000), temperature: 26.5, humidity: 70.0 },
    ];
    const mock = createMockReadingsDb(docs);
    const readingsRepo = createReadingsRepo({ getDb: () => mock.db, nowFn: () => now });
    const authHelpers = createAuthHelpers({ secret: "test-secret", expiresIn: "1h" });
    const token = authHelpers.signToken({ id: "u1", email: "von@example.com", name: "K' Vớn" });

    const app = express();
    app.use("/api", createReadingsRouter({ readingsRepo, requireAuth: authHelpers.requireAuth }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    t.after(() => server.close());

    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    // 1. Missing JWT -> 401
    const unauth = await fetch(`${baseUrl}/readings?range=1h`);
    assert.equal(unauth.status, 401);

    // 2. Invalid range -> 400
    const badRange = await fetch(`${baseUrl}/readings?range=30d`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(badRange.status, 400);

    // 3. 1h range: filters within 1h, no $group, Unix ms ascending
    const res1h = await fetch(`${baseUrl}/readings?range=1h`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res1h.status, 200);
    const data1h = await res1h.json();
    assert.equal(data1h.range, "1h");
    assert.equal(data1h.items.length, 2);
    assert.equal(typeof data1h.items[0].ts, "number");
    assert.ok(data1h.items[0].ts < data1h.items[1].ts);
    assert.equal(data1h.items[0].temperature, 28.4);
    assert.deepEqual(data1h.forecast, []);
    assert.equal(mock.capturedPipelines[0].some((s) => s.$group), false);

    // 4. 24h range: uses $dateTrunc minute binSize 10
    const res24h = await fetch(`${baseUrl}/readings?range=24h`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res24h.status, 200);
    const group24h = mock.capturedPipelines[1].find((s) => s.$group);
    assert.equal(group24h.$group._id.$dateTrunc.unit, "minute");
    assert.equal(group24h.$group._id.$dateTrunc.binSize, 10);

    // 5. 7d range: uses $dateTrunc hour binSize 1
    const res7d = await fetch(`${baseUrl}/readings?range=7d`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res7d.status, 200);
    const group7d = mock.capturedPipelines[2].find((s) => s.$group);
    assert.equal(group7d.$group._id.$dateTrunc.unit, "hour");
    assert.equal(group7d.$group._id.$dateTrunc.binSize, 1);
});

test("NC-05 forecast provider: maps fresh NC-11 points for 1h/24h and hides for 7d or stale", async () => {
    const t1 = new Date("2026-12-08T01:05:00.000Z");
    const t2 = new Date("2026-12-08T01:30:00.000Z");

    const freshProvider = createForecastProvider(async () => ({
        stale: false,
        points: [
            { h: 5, ts: t1, predicted: 29.3 },
            { h: 30, ts: t2, predicted: 29.8 },
        ],
    }));

    assert.deepEqual(await freshProvider("1h"), [
        { ts: t1.getTime(), temperature: 29.3 },
        { ts: t2.getTime(), temperature: 29.8 },
    ]);
    assert.equal((await freshProvider("24h")).length, 2);
    assert.deepEqual(await freshProvider("7d"), []);

    const staleProvider = createForecastProvider(async () => ({
        stale: true,
        points: [{ h: 5, ts: t1, predicted: 29.3 }],
    }));
    assert.deepEqual(await staleProvider("1h"), []);
});
