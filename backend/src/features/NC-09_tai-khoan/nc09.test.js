// NC-09 (K' Vớn): smoke test độc lập (chạy với node --test, không cần .env hoặc MongoDB thật)
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createUsersRepo } from "./usersRepo.js";
import { createInvitesRepo } from "./invitesRepo.js";
import { createOtpRepo } from "./otpRepo.js";
import { createAuthHelpers } from "./authMiddleware.js";
import { createAuthRouter } from "./authRoutes.js";

function createMockDb() {
    const docs = [];
    let nextId = 1;
    let uniqueEmail = false;

    const col = {
        async createIndex(spec, opts) {
            if (spec?.email === 1 && opts?.unique) uniqueEmail = true;
            return "email_1";
        },
        async insertOne(doc) {
            if (uniqueEmail && docs.some((d) => d.email === doc.email)) {
                const err = new Error("E11000 duplicate key error");
                err.code = 11000;
                throw err;
            }
            const stored = { _id: `user-${nextId++}`, ...doc };
            docs.push(stored);
            return { insertedId: stored._id };
        },
        async findOne(query) {
            if (query._id !== undefined) return docs.find((d) => d._id === query._id) || null;
            if (query.email !== undefined) return docs.find((d) => d.email === query.email) || null;
            return null;
        },
        async updateOne(filter, update) {
            const idx = docs.findIndex((d) => d._id === filter._id);
            if (idx === -1) return { matchedCount: 0 };
            const patch = update?.$set || {};
            if (uniqueEmail && patch.email && docs.some((d, i) => i !== idx && d.email === patch.email)) {
                const err = new Error("E11000 duplicate key error");
                err.code = 11000;
                throw err;
            }
            docs[idx] = { ...docs[idx], ...patch };
            return { matchedCount: 1 };
        },
    };

    return { collection: (name) => { assert.equal(name, "users"); return col; } };
}

async function startTestApp() {
    const db = createMockDb();
    const usersRepo = createUsersRepo({ getDb: () => db, saltRounds: 4 });
    const authHelpers = createAuthHelpers({ secret: "test-secret-key", expiresIn: "1h" });
    const app = express();
    app.use(express.json());
    app.use("/api", createAuthRouter({ usersRepo, authHelpers }));

    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address();
    return { baseUrl: `http://127.0.0.1:${port}/api`, authHelpers, close: () => server.close() };
}

test("NC-09 auth lifecycle: register, login, profile update, password change, WS token", async (t) => {
    const ctx = await startTestApp();
    t.after(() => ctx.close());

    // 1. Register normalizes email, hides passwordHash, and does NOT auto-issue JWT
    const regRes = await fetch(`${ctx.baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "  K' Vớn  ", email: "  Von@Example.COM ", password: "secret123" }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.token, undefined);
    assert.equal(regData.user.email, "von@example.com");
    assert.equal(regData.user.name, "K' Vớn");
    assert.equal(regData.user.passwordHash, undefined);

    // 2. Duplicate email returns 409
    const dupRes = await fetch(`${ctx.baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Other", email: "von@example.com", password: "secret123" }),
    });
    assert.equal(dupRes.status, 409);

    // 3. Wrong password returns 401
    const badLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "von@example.com", password: "wrong" }),
    });
    assert.equal(badLogin.status, 401);

    // 4. Correct login returns JWT
    const loginRes = await fetch(`${ctx.baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "von@example.com", password: "secret123" }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = await loginRes.json();

    // 5. /me rejects missing/invalid token and accepts valid token
    const noTokenMe = await fetch(`${ctx.baseUrl}/me`);
    assert.equal(noTokenMe.status, 401);

    const meRes = await fetch(`${ctx.baseUrl}/me`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.user.email, "von@example.com");

    // 6. Register second user, verify PUT /me blocks duplicate email (409) and ignores role
    await fetch(`${ctx.baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "User 2", email: "user2@example.com", password: "secret123" }),
    });
    const dupProfileRes = await fetch(`${ctx.baseUrl}/me`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: "user2@example.com" }),
    });
    assert.equal(dupProfileRes.status, 409);

    const updProfileRes = await fetch(`${ctx.baseUrl}/me`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: "K' Vớn Updated", role: "Admin" }),
    });
    assert.equal(updProfileRes.status, 200);
    const updData = await updProfileRes.json();
    assert.equal(updData.user.name, "K' Vớn Updated");
    assert.equal(updData.user.role, "Chủ nhà");

    // 7. Password change requires valid currentPassword (400, not 401, so frontend does not auto-logout)
    const wrongPwdRes = await fetch(`${ctx.baseUrl}/me/password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword: "wrong", newPassword: "newpassword1" }),
    });
    assert.equal(wrongPwdRes.status, 400);

    const okPwdRes = await fetch(`${ctx.baseUrl}/me/password`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword: "secret123", newPassword: "newpassword1" }),
    });
    assert.equal(okPwdRes.status, 200);

    const oldLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "von@example.com", password: "secret123" }),
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fetch(`${ctx.baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "von@example.com", password: "newpassword1" }),
    });
    assert.equal(newLogin.status, 200);

    // 8. verifyWsToken validates query token cleanly
    assert.equal(ctx.authHelpers.verifyWsToken({ url: `/ws?token=${token}` }).email, "von@example.com");
    assert.equal(ctx.authHelpers.verifyWsToken({ url: "/ws?token=invalid" }), null);
    assert.equal(ctx.authHelpers.verifyWsToken({ url: "/ws" }), null);
});

function createFullMockDb() {
    const store = { users: [], invites: [], email_otps: [] };
    let nextId = 1;

    function matches(doc, query) {
        return Object.entries(query || {}).every(([k, v]) => {
            if (v && typeof v === "object" && "$gt" in v) return doc[k] > v.$gt;
            return doc[k] === v;
        });
    }

    function makeCol(name) {
        const list = store[name];
        return {
            async createIndex() { return "idx"; },
            async insertOne(doc) {
                if (name === "users" && list.some((d) => d.email === doc.email)) {
                    const err = new Error("E11000 duplicate key error");
                    err.code = 11000;
                    throw err;
                }
                const stored = { _id: `${name}-${nextId++}`, ...doc };
                list.push(stored);
                return { insertedId: stored._id };
            },
            async findOne(query) {
                if (!query || Object.keys(query).length === 0) return list[0] || null;
                return list.find((d) => matches(d, query)) || null;
            },
            async updateOne(filter, update, opts = {}) {
                const idx = list.findIndex((d) => matches(d, filter));
                if (idx === -1) {
                    if (opts.upsert) {
                        const created = { _id: `${name}-${nextId++}`, ...filter, ...(update.$set || {}) };
                        list.push(created);
                        return { matchedCount: 0, upsertedId: created._id };
                    }
                    return { matchedCount: 0 };
                }
                const next = { ...list[idx], ...(update.$set || {}) };
                if (update.$inc) {
                    for (const [k, delta] of Object.entries(update.$inc)) {
                        next[k] = (next[k] || 0) + delta;
                    }
                }
                list[idx] = next;
                return { matchedCount: 1 };
            },
            async findOneAndUpdate(filter, update) {
                const idx = list.findIndex((d) => matches(d, filter));
                if (idx === -1) return null;
                list[idx] = { ...list[idx], ...(update.$set || {}) };
                return list[idx];
            },
            async deleteOne(filter) {
                const idx = list.findIndex((d) => matches(d, filter));
                if (idx === -1) return { deletedCount: 0 };
                list.splice(idx, 1);
                return { deletedCount: 1 };
            },
        };
    }

    return { collection: (name) => makeCol(name) };
}

test("NC-09 owner claim code, single-use invites, and email OTP flow", async (t) => {
    const db = createFullMockDb();
    const sentOtps = [];
    const usersRepo = createUsersRepo({ getDb: () => db, saltRounds: 4 });
    const invitesRepo = createInvitesRepo({ getDb: () => db });
    const otpRepo = createOtpRepo({ getDb: () => db, cooldownMs: 60000 });
    const otpMailer = {
        async sendRegisterOtp({ email, code }) {
            sentOtps.push({ email, code });
            return { delivered: "email" };
        },
    };
    const authHelpers = createAuthHelpers({ secret: "test-secret-key", expiresIn: "1h" });

    const app = express();
    app.use(express.json());
    app.use("/api", createAuthRouter({
        usersRepo,
        invitesRepo,
        otpRepo,
        otpMailer,
        authHelpers,
        getDeviceClaimCode: () => "SMH-9999",
    }));

    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    t.after(() => server.close());
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    // 1. Setup status before any user
    const st1 = await (await fetch(`${baseUrl}/auth/setup-status`)).json();
    assert.deepEqual(st1, { hasOwner: false, requireClaimCode: true, requireEmailOtp: true });

    // 2. Wrong claim code rejected before sending OTP
    const badClaim = await fetch(`${baseUrl}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com", claimCode: "WRONG" }),
    });
    assert.equal(badClaim.status, 403);
    assert.equal(sentOtps.length, 0);

    // 3. Valid claim code sends OTP; immediate retry hits 429 cooldown
    const okOtp = await fetch(`${baseUrl}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com", claimCode: "smh-9999" }),
    });
    assert.equal(okOtp.status, 200);
    assert.equal(sentOtps.length, 1);

    const spamOtp = await fetch(`${baseUrl}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com", claimCode: "smh-9999" }),
    });
    assert.equal(spamOtp.status, 429);

    // 4. Wrong OTP rejected; right OTP creates Owner
    const badOtpReg = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: "Chủ phòng",
            email: "owner@example.com",
            password: "password123",
            claimCode: "SMH-9999",
            otp: "000000",
        }),
    });
    assert.equal(badOtpReg.status, 400);

    const ownerReg = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: "Chủ phòng",
            email: "owner@example.com",
            password: "password123",
            claimCode: "SMH-9999",
            otp: sentOtps[0].code,
        }),
    });
    assert.equal(ownerReg.status, 201);
    assert.equal((await ownerReg.json()).user.role, "Chủ nhà");

    // 5. Setup status now requires inviteCode
    const st2 = await (await fetch(`${baseUrl}/auth/setup-status`)).json();
    assert.deepEqual(st2, { hasOwner: true, requireClaimCode: false, requireEmailOtp: true });

    // 6. Owner logs in and creates single-use invite
    const ownerLogin = await (await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "owner@example.com", password: "password123" }),
    })).json();

    const inviteRes = await fetch(`${baseUrl}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${ownerLogin.token}` },
        body: JSON.stringify({ ttlMinutes: 30 }),
    });
    assert.equal(inviteRes.status, 201);
    const { code: inviteCode } = await inviteRes.json();

    // 7. Member requests OTP with valid invite and registers as Thành viên
    const memOtpRes = await fetch(`${baseUrl}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "member@example.com", inviteCode }),
    });
    assert.equal(memOtpRes.status, 200);

    const memRegRes = await fetch(`${baseUrl}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            name: "Thành viên",
            email: "member@example.com",
            password: "password123",
            inviteCode,
            otp: sentOtps[1].code,
        }),
    });
    assert.equal(memRegRes.status, 201);
    assert.equal((await memRegRes.json()).user.role, "Thành viên");

    // 8. Reusing invite code is blocked; Member cannot create invites
    const reuseRes = await fetch(`${baseUrl}/auth/request-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "stranger@example.com", inviteCode }),
    });
    assert.equal(reuseRes.status, 403);

    const memLogin = await (await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "member@example.com", password: "password123" }),
    })).json();
    const forbiddenInvite = await fetch(`${baseUrl}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${memLogin.token}` },
        body: JSON.stringify({}),
    });
    assert.equal(forbiddenInvite.status, 403);
});
