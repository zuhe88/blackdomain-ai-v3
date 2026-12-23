const path = require("path");
const express = require("express");
const web = require("../services/webChannel");
const vip = require("../modules/vip");
const baccarat = require("../modules/baccarat");
const { isMtEntryEnabled } = require("../modules/baccarat/availability");
const electronic = require("../modules/electronic");
const electronicAvailability = require("../modules/electronic/availability");
const featureAudit = require("../modules/electronic/featureAudit");
const webMembers = require("../services/webMembers");
const { isAdminLineUserId } = require("../config/admin");
const { getSystemHealth } = require("../services/systemHealth");
const accessExpiryTimers = new Map();
const accessRevokedUsers = new Set();
const { portalProfile } = require("../services/portalProfile");
const MAX_TIMER_DELAY_MS = 2_147_000_000;

function effectiveAccessExpiry(access) {
  if (!access?.allowed || access.isAdmin || access.globalAccess) return null;
  const timestamp = Date.parse(access.user?.expiresAt || "");
  return Number.isFinite(timestamp) ? timestamp : null;
}

function cancelAccessExpiry(userId) {
  const timer = accessExpiryTimers.get(userId);
  if (timer) clearTimeout(timer);
  accessExpiryTimers.delete(userId);
}

async function clearExpiredUserSessions(userId) {
  if (accessRevokedUsers.has(userId)) return;
  accessRevokedUsers.add(userId);
  const { clearAllUserSessions } = require("./webhook");
  await clearAllUserSessions(userId);
}

function scheduleAccessExpiry(userId, expiresAt) {
  cancelAccessExpiry(userId);
  if (!Number.isFinite(expiresAt)) return;
  const enforce = async () => {
    accessExpiryTimers.delete(userId);
    const remaining = expiresAt - Date.now();
    if (remaining > 0) {
      const timer = setTimeout(enforce, Math.min(remaining, MAX_TIMER_DELAY_MS));
      timer.unref();
      accessExpiryTimers.set(userId, timer);
      return;
    }
    try {
      const access = await vip.checkVipAccess(userId);
      if (access.allowed) {
        accessRevokedUsers.delete(userId);
        scheduleAccessExpiry(userId, effectiveAccessExpiry(access));
        return;
      }
      await clearExpiredUserSessions(userId);
    } catch (error) {
      console.error("[Web] Access expiry enforcement failed:", error.message);
      const timer = setTimeout(enforce, 5000);
      timer.unref();
      accessExpiryTimers.set(userId, timer);
    }
  };
  const timer = setTimeout(enforce, Math.min(Math.max(0, expiresAt - Date.now()), MAX_TIMER_DELAY_MS));
  timer.unref();
  accessExpiryTimers.set(userId, timer);
}

function cookies(req) {
  return Object.fromEntries(String(req.get("cookie") || "").split(";").map((v) => v.trim().split("=")).filter((v) => v.length === 2));
}
function user(req, { allowQuerySession = true } = {}) {
  const authorization = String(req.get("authorization") || "");
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  return web.authenticate(cookies(req).blackdomain_web || bearer || (allowQuerySession ? req.query?.session : undefined));
}
function isExactFeatureRecord(record) {
  return record?.featureTrigger === "purchased" || record?.featureTrigger === "natural";
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function loginPage(code) {
  const action = `/portal/login?code=${encodeURIComponent(String(code || ""))}`;
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>黑域AI｜網站登入</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070706;color:#fff;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}.card{width:min(90vw,390px);padding:34px 26px;text-align:center;border:1px solid #806415;border-radius:24px;background:linear-gradient(145deg,#17150f,#090909);box-shadow:0 24px 70px #000}.brand{color:#f3cc39;font-size:12px;letter-spacing:.12em}.card h1{margin:12px 0 8px;font-size:26px}.card p{margin:0 0 22px;color:#bcb7a9;line-height:1.7}.card button{width:100%;border:1px solid #d8aa20;border-radius:14px;padding:14px;background:#e0b529;color:#171207;font-size:16px;font-weight:800;cursor:pointer}.hint{margin-top:16px!important;font-size:12px;color:#817b6c!important}</style><link rel="stylesheet" href="/portal/access.css?v=20261017.08"></head>
<body><main class="card"><div class="brand">黑域AI</div><h1>確認網站登入</h1><p>請點下方按鈕進入黑域 AI</p>
<form id="login" method="post" action="${escapeHtml(action)}"><button type="submit">進入網站</button></form>
</main></body></html>`;
}

function invalidLoginPage() {
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>登入連結已失效</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080807;color:#fff;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}.card{width:min(88vw,390px);padding:34px 25px;text-align:center;border:1px solid #806415;border-radius:24px;background:#12110e}.brand{color:#f3cc39;font-size:12px;letter-spacing:.12em}h1{font-size:24px;margin:12px 0}p{color:#bbb5a5;line-height:1.7}a{display:block;margin-top:22px;padding:13px;border-radius:14px;background:#dfb426;color:#171207;text-decoration:none;font-weight:800}</style><link rel="stylesheet" href="/portal/access.css?v=20261017.08"></head><body><main class="card"><div class="brand">黑域AI</div><h1>登入連結已失效</h1><p>連結已使用或已超過有效時間。<br>會員請用帳密登入，管理員可重新取得管理登入連結。</p><a href="/portal/member-login">前往帳密登入</a></main></body></html>`;
}

function unavailableLoginPage() {
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>登入服務暫時忙碌</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080807;color:#fff;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}.card{width:min(88vw,390px);padding:34px 25px;text-align:center;border:1px solid #806415;border-radius:24px;background:#12110e}.brand{color:#f3cc39;font-size:12px;letter-spacing:.12em}h1{font-size:24px;margin:12px 0}p{color:#bbb5a5;line-height:1.7}a{display:block;margin-top:22px;padding:13px;border-radius:14px;background:#dfb426;color:#171207;text-decoration:none;font-weight:800}</style><link rel="stylesheet" href="/portal/access.css?v=20261017.08"></head><body><main class="card"><div class="brand">黑域AI</div><h1>登入服務暫時忙碌</h1><p>系統無法即時完成安全登入。<br>會員請用帳密登入，管理員可重新取得管理登入連結。</p><a href="/portal/member-login">前往帳密登入</a></main></body></html>`;
}

function registerWebPortalRoutes(app) {
  app.post("/api/web/logout", async (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.clearCookie("blackdomain_web", { path: "/", httpOnly: true, secure: true, sameSite: "none" });
    const userId = user(req, { allowQuerySession: false });
    if (userId) {
      try {
        const { clearAllUserSessions } = require("./webhook");
        await clearAllUserSessions(userId);
      } catch (error) {
        console.warn("[WebPortal] Logout monitoring cleanup failed:", error.message);
      }
    }
    return res.json({ ok: true });
  });
  app.use("/api/web", async (req, res, next) => {
    try {
      if (req.path === "/member/login") return next();
      const id = user(req);
      if (String(id || "").startsWith("webmember_") && req.path !== "/member/login") {
        const access = await webMembers.access(id);
        if (!access.sessionValid || (!access.allowed && req.path !== "/me" && req.path !== "/stop")) {
          return res.status(401).json({ error: "網站會員權限已變更或到期，請重新登入。" });
        }
        return next();
      }
      if (id && await require("../modules/vip/lineTransfer").isLineRevoked(id)) {
        res.clearCookie("blackdomain_web", { path: "/" });
        return res.status(401).json({ error: "權限已轉移，請使用管理員提供的網站帳密登入。" });
      }
      return next();
    } catch (error) { return next(error); }
  });
  app.use("/portal", express.static(path.join(__dirname, "..", "public", "portal"), {
    etag: false,
    lastModified: false,
    setHeaders(response) {
      response.setHeader("cache-control", "no-store, no-cache, must-revalidate");
      response.setHeader("pragma", "no-cache");
      response.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    },
  }));
  app.post("/api/web/member/login", express.json({ limit: "4kb" }), async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    try {
      if (!req.is("application/json")) return res.sendStatus(415);
      const result = await webMembers.login(req.body?.account, req.body?.password, req.ip || req.socket?.remoteAddress);
      if (!result.ok) return res.status(result.status).json({ error: result.error });
      const token = web.issueSession(result.userId);
      const embed = req.body?.embed === true;
      res.cookie("blackdomain_web", token, { httpOnly: true, secure: true, sameSite: embed ? "none" : "lax", path: "/", maxAge: 2592000000 });
      return res.json(embed ? { ok: true, sessionToken: token } : { ok: true });
    } catch (error) { return next(error); }
  });
  app.get("/portal/member-login", (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    return res.sendFile(path.join(__dirname, "..", "public", "web-members", "login.html"));
  });
  app.get("/portal/admin/web-members", (req, res) => {
    res.setHeader("cache-control", "no-store");
    if (!isAdminLineUserId(user(req))) return res.status(403).send("僅限管理員操作。");
    return res.sendFile(path.join(__dirname, "..", "public", "web-members", "admin.html"));
  });
  app.post("/api/web/admin/web-members", express.json({ limit: "4kb" }), async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    const adminId = user(req);
    if (!isAdminLineUserId(adminId)) return res.status(403).json({ error: "僅限管理員操作。" });
    try {
      const result = await webMembers.save(adminId, req.body);
      return res.status(result.status || 200).json(result);
    } catch (error) { return next(error); }
  });
  app.post("/api/web/admin/trial-codes", express.json({ limit: "1kb" }), async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    if (!req.is("application/json")) return res.sendStatus(415);
    try {
      const result = await webMembers.createTrial(user(req));
      return res.status(result.status || 201).json(result);
    } catch (error) { return next(error); }
  });
  app.get("/portal/login", (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    if (!req.query.code) {
      const signedIn = user(req, { allowQuerySession: false });
      return res.redirect(302, signedIn ? "/portal/" : "/portal/member-login");
    }
    return res.type("html").send(loginPage(req.query.code));
  });
  app.post("/portal/login", async (req, res, next) => {
    let token;
    try {
      token = await web.redeem(req.query.code);
    } catch (error) {
      console.error("[WebPortal] Login redemption failed:", error.message);
      return res.status(503).type("html").send(unavailableLoginPage());
    }
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    if (!token) return res.status(401).type("html").send(invalidLoginPage());
    if (!isAdminLineUserId(web.authenticate(token))) return res.redirect(303, "/portal/member-login");
    res.setHeader("set-cookie", `blackdomain_web=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
    return res.redirect(303, "/portal/");
  });
  app.get("/portal/mobile-login", (req, res) => {
    res.setHeader("cache-control", "no-store");
    const suffix = req.query.embed === "1" ? "?embed=1" : "";
    const target = user(req, { allowQuerySession: false }) ? "/portal/" : "/portal/member-login";
    return res.redirect(302, target + suffix);
  });
  app.post("/api/mobile/login/trial", express.json({ limit: "1kb" }), async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    if (!req.is("application/json")) return res.sendStatus(415);
    if (user(req)) return res.status(409).json({ error: "目前已有登入工作階段。" });
    try {
      const result = await webMembers.redeemTrial(req.body?.code, req.ip || req.socket?.remoteAddress);
      if (!result.ok) return res.status(result.status).json(result);
      const token = web.issueSession(result.userId);
      res.cookie("blackdomain_web", token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: webMembers.TRIAL_SECONDS * 1000 });
      return res.json({ ok: true });
    } catch (error) { return next(error); }
  });
  const retiredMobileLogin = (_req, res) => {
    res.setHeader("cache-control", "no-store");
    return res.status(410).json({ error: "請改用網站帳號與 AI 專用密碼登入。", loginUrl: "/portal/member-login" });
  };
  app.post("/api/mobile/login/request", retiredMobileLogin);
  app.post("/api/mobile/login/verify", retiredMobileLogin);
  app.get("/portal/*", (req, res) => {
    res.setHeader("cache-control", "no-cache");
    res.setHeader("x-robots-tag", "noindex, nofollow, noarchive");
    return res.sendFile(path.join(__dirname, "..", "public", "portal", "index.html"));
  });
  app.get("/api/web/me", async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    try {
    const userId = user(req);
    if (!userId) return res.json({ authenticated: false, accessAllowed: false, mtEntryEnabled: isMtEntryEnabled(), messages: [] });
    const access = await vip.checkVipAccess(userId);
    const expiresAt = effectiveAccessExpiry(access);
    const accessExpired = Boolean(
      !access.allowed
      && access.user?.expiresAt
      && Date.parse(access.user.expiresAt) <= Date.now(),
    );
    if (access.allowed) {
      accessRevokedUsers.delete(userId);
      scheduleAccessExpiry(userId, expiresAt);
    } else {
      cancelAccessExpiry(userId);
      await clearExpiredUserSessions(userId);
    }
    return res.json({
      authenticated: true,
      memberProfile: portalProfile(access, expiresAt),
      isAdmin: isAdminLineUserId(userId),
      accessAllowed: Boolean(access.allowed),
      accessExpired,
      accessExpiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      allElectronicGamesEnabled: electronicAvailability.areAllElectronicGamesEnabled(),
      mtEntryEnabled: isMtEntryEnabled(),
      activeBaccaratSession: baccarat.hasActiveBaccaratSession(userId),
      activeBaccaratPlatform: baccarat.activeBaccaratPlatform(userId),
      messages: web.history(userId),
    });
    } catch (error) { return next(error); }
  });
  app.get("/api/web/admin/monitor", async (req, res, next) => {
    try {
    const userId = user(req);
    if (!userId) return res.status(401).json({ error: "請重新登入。" });
    if (!isAdminLineUserId(userId)) return res.status(403).json({ error: "沒有管理員權限。" });
    res.setHeader("cache-control", "no-store");
    const featureRecords = (await featureAudit.listFeatureNotifications(100))
      .filter(isExactFeatureRecord)
      .slice(0, 30);
    const recordsWithTracking = await Promise.all(featureRecords.map(async (record) => ({
      ...record,
      stillTracking: await electronic.isStillTracking(
        record.member.lineUserId,
        record.gameName,
        record.roomNumber,
      ),
    })));
    const adminWatch = await electronic.getActiveWatchForUser(userId);
    return res.json({ ...getSystemHealth(), featureRecords: recordsWithTracking, adminWatch });
    } catch (error) { return next(error); }
  });
  app.post("/api/web/admin/electronic-watch", express.json({ limit: "4kb" }), async (req, res, next) => {
    try {
      const userId = user(req);
      if (!userId) return res.status(401).json({ error: "請重新登入。" });
      if (!isAdminLineUserId(userId)) return res.status(403).json({ error: "沒有管理員權限。" });
      const result = electronic.startAdminRoomWatch(userId, req.body?.gameName, req.body?.roomNumber);
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });
  app.get("/api/web/admin/set2/results", (req, res) => {
    res.setHeader("cache-control", "no-store");
    if (!isAdminLineUserId(user(req))) return res.status(403).json({ error: "僅限管理員查看。" });
    const game = require("../modules/electronic/source").getGame("戰神賽特2");
    const results = (game?.recentSpins || []).filter(result =>
      Number(result.capturedAt) >= Date.now() - 600000 && Number(result.capturedAt) <= Date.now()
    ).map(({ roomNumber, totalWinnings, totalStake, capturedAt }) => ({
      roomNumber, totalWinnings, totalStake, capturedAt: Number(capturedAt),
    }));
    res.json({ results: results.sort((a, b) => b.capturedAt - a.capturedAt) });
  });
  app.get("/api/web/admin/electronic-room", async (req, res, next) => {
    try {
      const userId = user(req);
      if (!userId) return res.status(401).json({ error: "請重新登入。" });
      if (!isAdminLineUserId(userId)) return res.status(403).json({ error: "沒有管理員權限。" });
      const gameName = String(req.query.gameName || "");
      const roomNumber = Number(req.query.roomNumber);
      const allRecords = await featureAudit.listFeatureNotifications(100);
      const matching = allRecords.filter((record) => (
        isExactFeatureRecord(record)
        && record.gameName === gameName && Number(record.roomNumber) === roomNumber
      ));
      const records = await Promise.all(matching.map(async (record) => ({
        ...record,
        stillTracking: await electronic.isStillTracking(
          record.member.lineUserId,
          record.gameName,
          record.roomNumber,
        ),
      })));
      return res.json({ ok: true, gameName, roomNumber, records });
    } catch (error) {
      return next(error);
    }
  });
  app.get("/api/web/events", (req, res) => {
    const userId = user(req); if (!userId) return res.status(401).end();
    res.setHeader("content-type", "text/event-stream; charset=utf-8");
    res.setHeader("cache-control", "no-cache, no-transform");
    res.setHeader("connection", "keep-alive");
    res.write("retry: 2000\nevent: ready\ndata: {}\n\n");
    const unsubscribe = web.subscribe(userId, res, req.get("last-event-id") || "");
    setImmediate(() => {
      baccarat.reconcileActiveBaccaratSession(userId).catch((error) => {
        console.error("[Web] Baccarat reconnect reconciliation failed:", error.message);
      });
    });
    const heartbeat = setInterval(async () => {
      try {
        if (String(userId).startsWith("webmember_") && !(await webMembers.access(userId)).allowed) return res.end();
        if (await require("../modules/vip/lineTransfer").isLineRevoked(userId)) return res.end();
        res.write(": keep-alive\n\n");
      } catch { res.end(); }
    }, 15000);
    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
  app.get("/api/web/baccarat/multi", async (req, res, next) => {
    res.setHeader("cache-control", "no-store");
    try {
      const userId = user(req);
      if (!userId) return res.status(401).json({ error: "請重新登入。" });
      const platforms = new Map([["dg", "DG"], ["mt", "MT"], ["ab", "歐博"], ["t9", "T9"]]);
      const platform = platforms.get(req.query.platform);
      if (!platform) return res.status(400).json({ error: "找不到平台。" });
      const access = await vip.checkVipAccess(userId);
      if (!access.allowed) return res.status(403).json({ error: "目前無法使用百家樂分析。" });
      if (platform === "MT" && !isMtEntryEnabled()) {
        return res.status(503).json({ error: "MT 休息中。" });
      }
      return res.json({ tables: baccarat.multiTableOverview(platform) });
    } catch (error) {
      return next(error);
    }
  });
  app.post("/api/web/sync", async (req, res, next) => {
    try {
      const userId = user(req);
      if (!userId) return res.status(401).json({ error: "請重新登入。" });
      const result = await baccarat.reconcileActiveBaccaratSession(userId);
      return res.json({ ok: true, ...result });
    } catch (error) {
      return next(error);
    }
  });
  app.post("/api/web/stop", async (req, res, next) => {
    try {
      const userId = user(req);
      if (!userId) return res.status(401).json({ error: "請重新登入。" });
      const { clearAllUserSessions } = require("./webhook");
      await clearAllUserSessions(userId);
      return res.json({ ok: true });
    } catch (error) {
      return next(error);
    }
  });
  app.post("/api/web/command", express.json({ limit: "16kb" }), async (req, res, next) => {
    try {
      const userId = user(req); if (!userId) return res.status(401).json({ error: "請重新登入" });
      res.setHeader("cache-control", "no-store");
      const text = String(req.body?.text || "").trim().slice(0, 300);
      if (!text) return res.status(400).json({ error: "請輸入指令" });
      const replyToken = `web:${userId}:${require("crypto").randomUUID()}`;
      const pending = web.waitReply(replyToken, 20_000);
      const { handleEvent } = require("./webhook");
      try {
        await handleEvent({ type: "message", replyToken, source: { userId }, message: { type: "text", text } });
      } catch (error) {
        web.cancelReply(replyToken);
        throw error;
      }
      let messages = [];
      try {
        messages = await pending;
      } catch (error) {
        console.warn("[WebPortal] Command reply deferred:", error.message);
      }
      return res.status(messages.length ? 200 : 202).json({
        messages,
        pending: messages.length === 0,
        portalBuild: "20261114.03",
      });
    } catch (error) { return next(error); }
  });
}
module.exports = { registerWebPortalRoutes };
