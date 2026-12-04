const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const path = require("node:path");
const fs = require("node:fs");

test("Android recovers after a stalled response body and replays the first matching table result", async () => {
  const source = fs.readFileSync(path.join(__dirname, "../public/portal/app.js"), "utf8");
  let alarm, requests = 0, refreshes = 0, rendered;
  let started;
  const reading = new Promise(resolve => { started = resolve; });
  const messages = [{ baccaratRoad: ["莊"], contents: "DG A01" }];
  const ctx = vm.createContext({
    authenticated: true, activeOperation: { categoryKey: "baccarat", item: { command: "DG" }, startedAt: 10 },
    AbortController, setInterval() {}, setTimeout(cb) { alarm = cb; }, clearTimeout() {},
    window: { addEventListener() {} }, document: { addEventListener() {}, querySelector: s => s === "#result" ? { textContent: "A01 目前尚未收到新的即時桌況" } : null },
    setConnection() {}, console: { error() {} }, refreshRuntimeAccess() { refreshes++; },
    fetch: async (_, {signal}) => ({
      ok: true, json: ++requests === 1 ? () => new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); started(); }) : async () => ({ advanced: true })
    }),
    walk: x => ({texts:[x]}), renderResults(value) { rendered = value; return true; }
  });
  vm.runInContext(source.slice(source.indexOf("async function withSyncDeadline"), source.indexOf("async function refreshRuntimeAccess")), ctx);
  const blocked = ctx.syncActiveBaccarat();
  await reading;
  alarm(); await blocked;
  await ctx.syncActiveBaccarat();
  assert.equal(requests, 2); assert.equal(refreshes, 1);
  ctx.recoverBaccaratResult([
    { replayable:true, at:11, id:"correct", messages },
    { replayable:true, at:12, id:"other", messages:[{baccaratRoad:[],contents:"MT A01"}] }
  ], ctx.activeOperation, undefined);
  assert.equal(rendered, messages); assert.equal(ctx.activeOperation.lastBaccaratEventId, "correct");
});
