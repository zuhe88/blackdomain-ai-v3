const { test } = require("node:test");
const assert = require("node:assert/strict");
const source = require("../modules/baccarat/mtSource");
const { MT_ROOMS, DG_ROOMS } = require("../modules/baccarat/constants");
const dg = require("../modules/baccarat/dgSource");
const { multiTableOverview } = require("../modules/baccarat");
const { normalizeRoom, validateRoom } = require("../modules/baccarat/utils");
const { baccaratRoomFlex } = require("../ui/flex/baccarat");
const { baccaratAnalysisFlex } = require("../ui/flex/baccarat");
const express = require("express");
const path = require("node:path");
const { chromium } = require("playwright-core");

// Observed in the authenticated MT lobby and its tables WebSocket on 2026-11-04.
const observed = [
  ...["01", "02", "03", "03A", "05", "06", "07", "08", "09", "10"]
    .map(code => [`BAV${code}`, `B${code}`, `B${code}`]),
];

test("MT keeps base tables and excludes the duplicate LIVE feed and -L names", () => {
  source.resetForTest();
  try {
    assert.deepEqual(MT_ROOMS, observed.map(row => row[2]));
    observed.forEach(([id, name, room], index) => {
      assert.equal(source.roomFromName(name, id), room);
      assert.equal(source.ingestTables([{
        table_id: id, table_name: name, table_type: "BAC", shoe: "test-shoe",
        trend: { bead_plate2: index % 2 ? "0102" : "0201" },
      }]), true);
      assert.equal(source.getTableByRoom(room).tableId, id);
      assert.equal(validateRoom("MT", normalizeRoom("MT", room.toLowerCase())), true);
    });
    for (const code of ["01", "02", "03"]) {
      const room = "B" + code;
      const before = source.getTableByRoom(room);
      assert.equal(source.roomFromName(room, "BAV" + code + "_LIVE"), null);
      assert.equal(source.ingestTables([{ table_id: "BAV" + code + "_LIVE", table_name: room, trend: { bead_plate2: "010101" } }]), false);
      assert.equal(source.ingestTables([{ table_id: "dup" + code, table_name: room + "-L", trend: { bead_plate2: "0101" } }]), false);
      assert.deepEqual(source.getTableByRoom(room), before);
      assert.equal(source.getTableByRoom(room + "-L"), null);
    }
    assert.equal(source.getSnapshot().tables.length, 10);
    assert.deepEqual(multiTableOverview("MT").map(entry => entry.room), MT_ROOMS);
    assert.equal(source.getTableByRoom("B03A").tableId, "BAV03A");
    const menu = JSON.stringify(baccaratRoomFlex("MT", MT_ROOMS));
    for (const room of MT_ROOMS) assert.ok(menu.includes(`"text":"${room}"`));
    assert.ok(!menu.includes("MT01"));
    assert.ok(!menu.includes("-L"));
    for (const room of ["B04", "B11", "B13A", "B01-L", "B02-L", "B03-L", "B05-L", "MT01"]) {
      assert.equal(validateRoom("MT", normalizeRoom("MT", room)), false);
    }
  } finally { source.resetForTest(); }
});

test("DG accepts observed EB and S rooms while removing obsolete RB rooms", () => {
  dg.resetForTest();
  try {
    assert.equal(DG_ROOMS.some(room => room.startsWith("RB")), false);
    assert.equal(validateRoom("DG", normalizeRoom("DG", "RB01")), false);
    assert.equal(validateRoom("DG", normalizeRoom("DG", "S00")), false);
    assert.equal(normalizeRoom("DG", "eb 1"), "EB01");
    assert.equal(normalizeRoom("DG", "s5"), "S05");
    const ingest = (tableId, tableName) => dg.ingestMessage({
      cmd: 27, table: [{ tableId, tableName, shoeId: 10, roads: ["#1#0#8", "#5#0#7"] }],
    });
    assert.equal(ingest(111, "RB01"), false);
    assert.equal(ingest(112, "自營桌 eb01"), true);
    assert.equal(ingest(113, "S05廳"), true);
    assert.equal(ingest(114, "EB-12"), true);
    assert.equal(ingest(115, "WEB01"), false);
    assert.equal(ingest(116, "EB013"), false);
    assert.equal(ingest(117, "輪盤 S08"), false);
    for (const room of ["EB01", "S05", "EB12"]) {
      assert.equal(dg.isRoomFresh(room), true);
      assert.equal(dg.getRoomStats(room).total, 2);
    }
    assert.deepEqual(multiTableOverview("DG").map(entry => entry.room), ["EB01", "EB12", "S05"]);
  } finally { dg.resetForTest(); }
});

test("DG and MT room selectors show active hall names on mobile and desktop", async () => {
  const app = express();
  app.get("/api/web/me", (_req, res) => res.json({ authenticated: false }));
  app.use(express.static(path.join(__dirname, "../public")));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.goto(`http://127.0.0.1:${server.address().port}/portal/`);
    await page.waitForFunction(() => typeof resultCard === "function");
    for (const width of [320, 375, 768]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [platform, rooms] of [["DG", ["EB01", "EB12", "S01", "S07"]], ["MT", MT_ROOMS]]) {
        const selection = baccaratRoomFlex(platform, rooms);
        await page.evaluate(card => { document.querySelector("#view").innerHTML = resultCard(card); }, selection);
        const buttons = await page.locator(".room-button-grid [data-command]").allTextContents();
        assert.deepEqual(buttons, rooms);
        assert.equal(await page.evaluate(() => baccaratRoomFormat("DG").pattern.test("RB01")), false);
        assert.equal(await page.evaluate(() => baccaratRoomFormat("MT").pattern.test("B01-L")), false);
      }
      for (const room of ["B01", "B02", "B03", "B03A", "B10"]) {
        const card = baccaratAnalysisFlex({
          session: { platform: "MT", room, currency: "TWD", mode: "自由配注", results: {} },
          prediction: "觀望", roomStats: { banker: 1, player: 1, tie: 0, total: 2 },
          autoResult: true, compact: true,
        });
        await page.evaluate(card => { document.querySelector("#view").innerHTML = resultCard(card); }, card);
        assert.equal(await page.locator(".room-platform").innerText(), "MT");
        assert.equal(await page.locator(".baccarat-room-identity h2").innerText(), `MT ${room}`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
