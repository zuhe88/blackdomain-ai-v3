"use strict";

(() => {
  const root = document.documentElement;
  if (!root.hasAttribute("data-blackdomain-supported-rsg")) return;
  const pending = new WeakMap();
  const wrapped = new WeakMap();
  let managed = false;
  function wrap(type, name, handler) {
    const target = type?.prototype;
    const original = target?.[name];
    if (typeof original !== "function") return false;
    const names = wrapped.get(target) || new Set();
    if (!names.has(name)) {
      target[name] = function (...args) { return handler.call(this, original, args); };
      names.add(name);
      wrapped.set(target, names);
    }
    return true;
  }
  function publishBoard(board, raw) {
    const total = typeof raw === "string" && /^\d+(?:,\d{3})*(?:\.\d+)?$/.test(raw.trim())
      ? Number(raw.replaceAll(",", "")) : raw;
    if (!Number.isFinite(total) || total < 0 || pending.get(board)?.total === total) return;
    pending.set(board, { id: pending.get(board)?.id || crypto.randomUUID(), total });
    window.dispatchEvent(new CustomEvent("BLACKDOMAIN_TURBO_FREE_GAME_PREVIEW", { detail: { total, complete: true } }));
  }
  const reelCallbacks = new WeakSet();
  // Share the catch-up budget across reels until the browser can paint again.
  let deadline;
  function frameDeadline() {
    if (typeof requestAnimationFrame !== "function") return Infinity;
    if (deadline === undefined) {
      deadline = performance.now() + 3;
      requestAnimationFrame(() => { deadline = undefined; });
    }
    return deadline;
  }
  function connectMovement(owner) {
    const move = owner._loopingCallback;
    if (typeof move === "function" && !reelCallbacks.has(move)) {
      const advance = function (...frame) {
        const requested = Number(root.getAttribute("data-blackdomain-seth2-rate"));
        const steps = requested === 50 ? 50 : 1;
        let result;
        const limit = steps > 1 ? frameDeadline() : Infinity;
        for (let i = 0; i < steps && owner._loopingCallback === advance; i++) {
          if (i && limit !== Infinity && performance.now() >= limit) break;
          result = move.apply(this, frame);
        }
        if (steps > 1 && root.getAttribute("data-blackdomain-seth2-applied") !== String(steps)) root.setAttribute("data-blackdomain-seth2-applied", String(steps));
        return result;
      };
      owner._loopingCallback = advance;
      reelCallbacks.add(advance);
    }
  }
  function connect() {
    const get = (file, name) => window.System?.get?.("chunks:///_virtual/" + file + ".ts")?.[name];
    wrap(get("anim-time", "AnimTime"), "startAnim", function (start, args) {
      for (let node = this.node; node; node = node.parent) {
        if (/marquee|ticker|announcement|broadcast|跑馬燈|跑马灯|跑馬|公告/i.test(node.name || "")) return start.apply(this, args);
      }
      connectMovement(this);
      const result = start.apply(this, args);
      connectMovement(this);
      return result;
    });
    wrap(get("win-board", "WinBoard"), "setData", function (setData, args) {
      const result = setData.apply(this, args);
      publishBoard(this, args[0]?.score);
      return result;
    });
    const boards = [
      ["freegame-board", "FreeGameBoard", "showWinBoard", "hideWinBoard"],
      ["win-board-view", "WinBoardView", "show", "hide"],
      ["power-of-thor-2-win-board", "PowerOfThor2WinBoard", "show", "hide"],
      ["god-of-wars-thor-vs-seth-win-board", "GodOfWarsThorVsSethWinBoard", "onViewShow", "hide"],
    ];
    for (const [file, name, showName, hideName] of boards) {
      const board = get(file, name);
      wrap(board, showName, function (show, args) {
        const result = show.apply(this, args);
        const total = name === "FreeGameBoard" ? args[0]?.score : this._itemViewData?.score;
        publishBoard(this, total);
        return result;
      });
      wrap(board, hideName, function (hide, args) {
        const result = hide.apply(this, args);
        const detail = pending.get(this);
        if (detail) {
          pending.delete(this);
          window.dispatchEvent(new CustomEvent("BLACKDOMAIN_TURBO_FREE_GAME_SUMMARY", { detail }));
        }
        return result;
      });
    }
    const manager = get("autoplay-manager", "AutoplayManager");
    const creditCheck = get("auto-type", "AutoPlayStopType")?.CURRENT_CREDIT;
    if (creditCheck == null || typeof manager?.prototype?.stop !== "function") return;
    const connected = wrap(manager, "checkAutoStop", function (check, args) {
      const stopped = check.apply(this, args);
      if (stopped || !this.isAutoPlaying) { managed = false; return stopped; }
      if (!args.slice(1).includes(creditCheck)) return stopped;
      const raw = root.getAttribute("data-blackdomain-bankroll-settings");
      if (!raw && !managed) return stopped;
      let config;
      try { config = JSON.parse(raw); } catch { /* Stop if the active settings became unreadable. */ }
      const { credit, bet } = args[0] || {};
      let reason;
      if (!config) reason = "本金控管設定已撤銷";
      else if (!Number.isFinite(credit) || !Number.isFinite(bet) || bet < 0) reason = "無法確認扣款後餘額";
      else if (config.floor != null && credit - bet < config.floor) reason = "扣款後餘額低於門檻";
      else if (config.ceiling != null && credit > config.ceiling) reason = "餘額高於門檻";
      managed = !reason;
      root.setAttribute("data-blackdomain-bankroll-status", reason ? reason + "，已停止" : "本金控管中");
      if (reason) this.stop();
      return Boolean(reason);
    });
    if (connected && !root.hasAttribute("data-blackdomain-bankroll-status")) {
      root.setAttribute("data-blackdomain-bankroll-status", "可設定本金控管");
    }
  }
  setInterval(connect, 500);
  connect();
})();
