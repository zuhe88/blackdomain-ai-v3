const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const express = require("express");
const root = path.join(__dirname, "..");
const browserPath = [process.env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(file => file && fs.existsSync(file));
function load(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, file), "utf8"), {
    module, exports: module.exports, require: name => dependencies[name] || {},
    __dirname: path.dirname(path.join(root, file)), Buffer, process: { env: {} }, console, Date, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate,
  }, { filename: file });
  return module.exports;
}
function fixture() {
  const state = { row: null, error: null };
  const db = { from() {
    return { select() { return this; }, eq(field, value) { this.field = field; this.value = value; return this; },
      async maybeSingle() { return { data: state.row?.[this.field] === this.value ? state.row : null, error: state.error }; },
      async insert(record) { state.row = { ...record, id: crypto.randomUUID() }; return { error: state.error }; },
      update(record) { return { async eq() { Object.assign(state.row, record); return { error: state.error }; } }; },
    };
  } };
  const service = load("services/webMembers.js", { crypto, util: require("util"), "./supabase": db, "../config/admin": { isAdminLineUserId: id => id === "admin" } });
  return { state, service };
}
const password = "test-only-password-234";
const future = () => new Date(Date.now() + 86400000).toISOString();
test("standalone account: admin guard, password hashing, eligibility, reset revocation and DB failure", async () => {
  const { service, state } = fixture();
  const input = { account: "Malaysia123", password, enabled: true, expiresAt: future() };
  assert.equal((await service.save("member", input)).status, 403);
  assert.equal(state.row, null);
  assert.equal((await service.save("admin", { ...input, password: "short" })).status, 400);
  assert.equal((await service.save("admin", input)).ok, true);
  assert.equal(state.row.account, "malaysia123");
  assert.notEqual(state.row.password_hash, password);
  assert.equal((await service.login(input.account, "wrong", "ip1")).status, 401);
  const login = await service.login(input.account, password, "ip1");
  assert.equal(login.ok, true);
  assert.equal((await service.access(login.userId)).allowed, true);
  const hash = state.row.password_hash;
  assert.equal((await service.save("admin", { ...input, password: "" })).ok, true);
  assert.equal(state.row.password_hash, hash);
  state.row.auth_version = crypto.randomUUID();
  assert.equal((await service.access(login.userId)).allowed, false);
  assert.equal((await service.save("admin", { ...input, password: "replacement-password-234" })).ok, true);
  assert.equal((await service.login(input.account, password, "ip2")).status, 401);
  state.row.enabled = false;
  assert.equal((await service.login(input.account, "replacement-password-234", "ip2")).status, 401);
  state.row.enabled = true;
  state.row.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await service.login(input.account, "replacement-password-234", "ip2")).status, 401);
  state.error = { message: "offline" };
  await assert.rejects(service.access(login.userId), error => error.status === 503);
});
test("private LINE admin can issue website credentials without overwriting an account", async () => {
  const { service, state } = fixture();
  const replies = [];
  const webhook = load("routes/webhook.js", {
    "../services/line": {
      text: content => ({ type: "text", text: content }),
      reply: async (_token, message, options) => replies.push({ message, options }),
    },
    "../services/webMembers": service,
    "../config/admin": { isAdminLineUserId: id => id === "admin" },
  });
  const send = async (userId, type, replyToken, text) => {
    await webhook.handleEvent({ type: "message", source: { userId, type }, replyToken, message: { type: "text", text } });
    return replies.at(-1);
  };
  const command = "新增網站會員 Demo123 7天";
  for (const [id, type, token] of [["member", "user", "reply"], ["admin", "group", "reply"], ["admin", "user", "web:test"]]) {
    const result = await send(id, type, token, command);
    assert.doesNotMatch(result.message.text, /AI 專用密碼：/);
    assert.equal(state.row, null);
  }
  assert.match((await send("admin", "user", "reply", "新增網站會員")).message.text, /7天/);
  const started = Date.now();
  const created = await send("admin", "user", "reply", command);
  const generated = created.message.text.match(/AI 專用密碼：([a-hj-km-np-z2-9]{12})$/m)?.[1];
  assert.ok(generated);
  assert.equal(created.options.sensitive, true);
  assert.match(created.message.text, /\/portal\/member-login/);
  const expiry = Date.parse(state.row.expires_at);
  assert.ok(expiry >= started + 7 * 86400000 && expiry <= Date.now() + 7 * 86400000);
  assert.notEqual(state.row.password_hash, generated);
  assert.equal((await service.login("demo123", generated, "line-fixture")).ok, true);
  const previous = { ...state.row };
  const duplicate = await send("admin", "user", "reply", "新增網站會員 demo123 30天");
  assert.match(duplicate.message.text, /已存在/);
  assert.doesNotMatch(duplicate.message.text, /AI 專用密碼：/);
  assert.deepEqual(state.row, previous);
});
test("unknown accounts and repeated password attempts fail closed", async () => {
  const { service } = fixture();
  for (let i = 0; i < 10; i++) assert.equal((await service.login("unknown", password, "same-ip")).status, 401);
  assert.equal((await service.login("other", password, "same-ip")).status, 429);
  assert.equal(await service.verifyPassword(password, "malformed"), false);
});
test("migration: private table and database constraints", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role;");
    await db.exec(fs.readFileSync(path.join(root, "database/20261023_web_members.sql"), "utf8"));
    const result = await db.query("select has_table_privilege('anon','public.web_members','SELECT') as anon, has_table_privilege('authenticated','public.web_members','UPDATE') as member, has_table_privilege('service_role','public.web_members','INSERT') as server");
    assert.deepEqual(result.rows[0], { anon: false, member: false, server: true });
    await assert.rejects(db.exec("insert into web_members(account,password_hash,expires_at,updated_by) values ('INVALID','hash',now(),'admin')"));
  } finally { await db.close(); }
});
test("website identities use shared VIP checks and website delivery without calling LINE", async () => {
  const { service } = fixture();
  await service.save("admin", { account: "myuser", password, enabled: true, expiresAt: future() });
  const login = await service.login("myuser", password, "ip");
  const vip = load("modules/vip/index.js", { "../../services/webMembers": service });
  assert.equal((await vip.checkVipAccess(login.userId)).allowed, true);
  assert.equal((await vip.checkVipAccess(login.userId)).user.accountPlatform, "OFA");
  const delivered = [];
  const line = load("services/line.js", {
    "./webMembers": service,
    "./webChannel": { publish: (id, messages) => delivered.push({ id, messages }) },
  });
  await line.pushStrict(login.userId, { type: "text", text: "analysis" });
  await line.pushLineStrict(login.userId, { type: "text", text: "analysis" });
  assert.equal(delivered.length, 2);
  const web = load("services/webChannel.js", { crypto });
  const token = `web:${login.userId}:request-id`;
  const pending = web.waitReply(token, 1000);
  web.resolveReply(token, [{ type: "text", text: "analysis" }]);
  await pending;
  assert.equal(web.history(login.userId).length, 1);
});
test("OFA admin entry commands require admin and expose the two correct URLs", async () => {
  let result;
  const vip = load("modules/vip/index.js", {
    "../../services/line": { reply: async (token, message) => { result = message; }, quickReply: items => items },
    "../../config/admin": { isAdminLineUserId: id => id === "admin" },
    "../../utils/sessionStore": { getSession: () => ({}) },
    "./constants": require("../modules/vip/constants"),
    "../../ui/flex/premium": { bubble: value => value, note: value => value, button: (label, text) => ({ label, text }), metric: (label, value) => ({ label, value }), infoLine: (label, value) => ({ label, value }), uriButton: (label, uri) => ({ label, uri }) },
  });
  assert.equal(vip.isVipCommand("網站會員"), true);
  assert.equal(vip.isVipCommand("OFA會員"), true);
  await vip.handleVipMessage({ source: { userId: "admin" }, message: { text: "OFA會員" }, replyToken: "test" });
  assert.equal(result.contents.filter(item => item.uri).length, 2);
  assert.equal(result.contents.some(item => item.uri?.endsWith("/portal/admin/web-members")), true);
  await vip.handleVipMessage({ source: { userId: "ordinary-member" }, message: { text: "網站會員" }, replyToken: "test" });
  assert.equal(result.title, "權限不足");
});
test("browser login and admin form at mobile/desktop widths, with actual CSRF middleware", { skip: !browserPath && "Chrome/Edge unavailable" }, async () => {
  const { service, state } = fixture();
  const app = express();
  require("../routes/images").registerImageRoutes(app);
  const { portalCsrf, securityHeaders } = require("../middleware/portalSecurity");
  app.use(securityHeaders, portalCsrf);
  const sessions = new Map([["admin-token", "admin"], ["legacy-member-token", "legacy-member"]]);
  const routes = load("routes/webPortal.js", {
    path, express, "../services/webMembers": service,
    "../modules/baccarat": { reconcileActiveBaccaratSession: async () => ({}) },
    "../services/webChannel": { authenticate: token => sessions.get(token), redeem: async code => code === "admin" ? "admin-token" : code === "member" ? "legacy-member-token" : null, issueSession: id => { sessions.set("member-token", id); return "member-token"; } },
    "../modules/vip/lineTransfer": { isLineRevoked: async () => false },
    "../config/admin": { isAdminLineUserId: id => id === "admin" },
  });
  routes.registerWebPortalRoutes(app);
  load("routes/health.js", { path, express }).registerHealthRoutes(app);
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require("playwright-core");
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    assert.equal((await fetch(base + "/portal/admin/web-members")).status, 403);
    assert.equal((await fetch(base + "/api/web/admin/web-members", { method: "POST", headers: { "x-blackdomain-portal": "1", "content-type": "application/json" }, body: "{}" })).status, 403);
    await context.addCookies([{ name: "blackdomain_web", value: "admin-token", url: base }]);
    await page.goto(base + "/portal/admin/web-members");
    await page.locator("#account").fill("Malaysia123");
    await page.locator("#password").fill(password);
    const beforeSave = Date.now();
    await page.locator("#duration").fill("7");
    await page.locator("#durationUnit").selectOption("days");
    await page.locator("#submit").click();
    await page.waitForFunction(() => document.getElementById("password").value === "");
    assert.equal(state.row.account, "malaysia123");
    const expires = Date.parse(state.row.expires_at);
    assert.ok(expires >= beforeSave + 7 * 86400000 && expires <= Date.now() + 7 * 86400000);
    await page.getByRole("status").filter({ hasText: "已開通至" }).waitFor();
    if (process.env.WEB_MEMBER_CAPTURE_DIR) {
      fs.mkdirSync(process.env.WEB_MEMBER_CAPTURE_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.WEB_MEMBER_CAPTURE_DIR, "web-member-admin.png"), fullPage: true });
    }
    await context.clearCookies();
    const loginEntry = await fetch(base + "/portal/login", { redirect: "manual" });
    assert.equal(loginEntry.headers.get("location"), "/portal/member-login");
    const signedInEntry = await fetch(base + "/portal/login", { redirect: "manual", headers: { cookie: "blackdomain_web=admin-token" } });
    assert.equal(signedInEntry.headers.get("location"), "/portal/");
    const adminConfirmation = await fetch(base + "/portal/login?code=admin", { redirect: "manual" });
    assert.equal(adminConfirmation.status, 200);
    assert.ok((await adminConfirmation.text()).includes('method="post" action="/portal/login?code=admin"'));
    const oldLine = code => fetch(base + "/portal/login?code=" + code, { method: "POST", redirect: "manual" });
    const retiredLine = await oldLine("member");
    assert.equal(retiredLine.headers.get("location"), "/portal/member-login");
    assert.equal(retiredLine.headers.get("set-cookie"), null);
    const adminLine = await oldLine("admin");
    assert.equal(adminLine.headers.get("location"), "/portal/");
    assert.match(adminLine.headers.get("set-cookie"), /blackdomain_web=admin-token/);
    const oldMobile = await fetch(base + "/portal/mobile-login?embed=1", { redirect: "manual" });
    assert.equal(oldMobile.headers.get("location"), "/portal/member-login?embed=1");
    const oldCode = await fetch(base + "/api/mobile/login/request", { method: "POST" });
    assert.equal(oldCode.status, 410);
    for (const width of [375, 430, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base + "/");
      const entryLinks = page.getByRole("link", { name: "會員登入", exact: true });
      assert.equal(await entryLinks.count(), 3);
      await entryLinks.first().click();
      await page.waitForURL(base + "/portal/member-login");
      assert.equal(await page.getByLabel("網站會員帳號", { exact: true }).count(), 1);
      assert.equal(await page.locator("img").evaluate(img => img.complete && img.naturalWidth > 0), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.WEB_MEMBER_CAPTURE_DIR) await page.screenshot({ path: path.join(process.env.WEB_MEMBER_CAPTURE_DIR, `web-member-login-${width}.png`), fullPage: true });
    }
    await page.locator("#account").fill("Malaysia123");
    await page.locator("#password").fill("incorrect-password");
    await page.locator("#submit").click();
    await page.waitForFunction(() => !document.getElementById("submit").disabled);
    assert.equal((await context.cookies()).some(cookie => cookie.name === "blackdomain_web"), false);
    await page.locator("#password").fill(password);
    const responsePromise = page.waitForResponse(response => response.url().endsWith("/api/web/member/login"));
    await page.locator("#submit").click();
    const response = await responsePromise;
    assert.equal(response.status(), 200);
    assert.match((await response.allHeaders())["set-cookie"], /HttpOnly; Secure; SameSite=Lax/);
    const embedLogin = await fetch(base + "/api/web/member/login", {
      method: "POST", headers: { "x-blackdomain-portal": "1", "content-type": "application/json" },
      body: JSON.stringify({ account: "Malaysia123", password, embed: true }),
    });
    assert.equal(embedLogin.status, 200);
    assert.match(embedLogin.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=None/);
    assert.equal((await embedLogin.json()).sessionToken, "member-token");
    const sync = () => fetch(base + "/api/web/sync", { method: "POST", headers: { "x-blackdomain-portal": "1", cookie: "blackdomain_web=member-token" } });
    assert.equal((await sync()).status, 200);
    await service.save("admin", { account: "malaysia123", password: "replacement-password-456", enabled: true, expiresAt: future() });
    assert.equal((await sync()).status, 401);
    const oldExpiry = state.row.expires_at;
    assert.equal((await service.save("admin", { account: "malaysia123", enabled: true, duration: { amount: 0, unit: "hours" } })).status, 400);
    assert.equal((await service.save("admin", { account: "malaysia123", enabled: false })).ok, true);
    assert.equal(state.row.expires_at, oldExpiry);
    assert.equal(state.row.enabled, false);
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
});
