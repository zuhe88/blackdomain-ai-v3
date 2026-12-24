const { pushLineStrict, reply } = require("../../services/line");
const webChannel = require("../../services/webChannel");
const {
  baccaratPromptFlex,
  baccaratPlatformFlex,
  baccaratRoomFlex,
  baccaratAnalysisFlex,
} = require("../../ui/flex/baccarat");
const {
  getSession,
  hasActiveSession,
  listActiveSessions,
  resetSession: resetStoredSession,
  setPlatform,
  setRoom,
  setCapital,
  setMaxBet,
  setMode,
  setDeliveryChannel,
  setSession,
  updateAfterRound,
} = require("./session");
const {
  normalizeRoom,
  validateRoom,
  parseMoney,
  validateMaxBet,
  isResult,
  isMode,
  isCancel,
} = require("./utils");
const {
  platformQuickReply,
  modeQuickReply,
  currencyQuickReply,
  resultQuickReply,
  restartQuickReply,
} = require("./quickReply");
const {
  firstAnalysis,
  nextAnalysis,
  getReason,
  applyResult,
  getTianmenRequirements,
} = require("./ai");
const { COMMANDS, MODES, PLATFORMS, DG_ROOMS, MT_ROOMS, AB_ROOMS, AB_BACCARAT_VARIANTS } = require("./constants");
const { currencyFor, parseCurrency, formatMoney } = require("./currency");
const dgSource = require("./dgSource");
const mtSource = require("./mtSource");
const abSource = require("./abSource");
const t9Source = require("./t9Source");
const sources = new Map([["DG", dgSource], ["MT", mtSource], ["歐博", abSource], ["T9", t9Source]]);
const { createMultiTableTracker } = require("./multiTable");
const rooms = new Map([["DG", DG_ROOMS], ["MT", MT_ROOMS], ["歐博", AB_ROOMS]]);
const { isMtEntryEnabled, MT_PAUSE_REASON } = require("./availability");
const { quickReply } = require("../../services/line");
const abMenuCommands = ["歐博百家樂", "歐博遊戲", "歐博牛牛", "歐博推筒子"];
const liveSettlementQueues = new Map();
const cancellationBarriers = new Map();

const multiTableTrackers = new Map([...sources.keys()].map(platform => [
  platform, createMultiTableTracker(),
]));

function multiTableOverview(platform) {
  const source = sources.get(platform);
  const tracker = multiTableTrackers.get(platform);
  const observed = new Map(source.getSnapshot().tables.map(table => [table.room, table]));
  const configured = platform === "歐博"
    ? Object.values(AB_BACCARAT_VARIANTS).flat()
    : rooms.get(platform) || [];
  const visible = platform === "DG" && observed.size ? [...observed.keys()] : [...configured, ...observed.keys()];
  return [...new Set(visible)]
    .filter(room => platform !== "歐博" || /^[BQ]/.test(room))
    .map(room => {
      const table = observed.get(room);
      const fresh = table?.fresh ?? Boolean(table && source.isRoomFresh(room));
      const records = table ? source.getTableByRoom(room)?.history || [] : [];
      const road = records.map(record => record.result);
      const latest = records.at(-1);
      const tracked = tracker.get(room);
      const analysis = tracked && latest?.eventKey === tracked.eventKey ? tracked : null;
      const counts = { "莊": 0, "閒": 0, "和": 0 };
      for (const result of road) counts[result] += 1;
      return {
        room,
        status: fresh ? records.length ? "live" : "new-shoe" : table ? "stale" : "waiting",
        shoe: table?.shoeId ?? table?.shoe ?? null,
        round: records.at(-1)?.roundIndex ?? null,
        countdownMs: fresh && table.countdownEndsAt
          ? Math.max(0, table.countdownEndsAt - Date.now()) : null,
        road,
        counts,
        prediction: fresh ? analysis?.prediction ?? null : null,
        nextRound: fresh ? analysis?.nextRound ?? null : null,
        correct: tracked?.correct ?? null,
        incorrect: tracked?.incorrect ?? null,
        totalCorrect: tracked?.totalCorrect ?? null,
        totalIncorrect: tracked?.totalIncorrect ?? null,
      };
    });
}

function roomsForPlatform(platform) {
  const configured = rooms.get(platform);
  const source = sources.get(platform);
  const observed = new Set(source.getSnapshot().tables.map((table) => table.room));
  if (platform === "T9" || (platform === "DG" && observed.size)) return [...observed].filter(room => source.isRoomFresh(room));
  if (!observed.size) return configured;
  return configured.filter((room) => observed.has(room) && source.isRoomFresh(room));
}

function roomIsObservedWhenSourceOnline(platform, room) {
  const source = sources.get(platform);
  const observed = new Set(source.getSnapshot().tables.map((table) => table.room));
  if (platform === "T9") return observed.has(room);
  if (platform === "DG" && !observed.size) return DG_ROOMS.includes(room);
  return !observed.size || observed.has(room);
}

function roomPrompt(platform) {
  return baccaratRoomFlex(platform, roomsForPlatform(platform));
}

function abVariantPrompt() {
  return baccaratPromptFlex({
    title: "歐博百家樂選擇玩法",
    lines: [],
    quickReply: quickReply(Object.keys(AB_BACCARAT_VARIANTS).map((text) => ({ label: text, text }))),
  });
}

function abRoomPrompt(variant) {
  const configured = AB_BACCARAT_VARIANTS[variant];
  const fresh = configured.filter((room) => abSource.isRoomFresh(room));
  return baccaratRoomFlex("歐博", fresh.length ? fresh : configured, quickReply([
    { label: "返回玩法", text: "歐博百家樂" },
  ]), variant);
}

function roomStatsFor(session) {
  const source = sources.get(session.platform);
  return source.getRoomStats(session.room);
}

function analysisMessage(options, eventHistory) {
  const message = baccaratAnalysisFlex(options);
  const { session } = options;
  if (session.deliveryChannel !== "web") return message;

  const history = eventHistory
    ?? sources.get(session.platform)?.getTableByRoom(session.room)?.history
    ?? [];
  message.baccaratRoad = history
    .map((record) => typeof record === "string" ? record : record.result)
    .filter((result) => ["莊", "閒", "和"].includes(result));
  return message;
}

function liveDataIsFresh(session) {
  const source = sources.get(session.platform);
  return source.isRoomFresh(session.room);
}

function liveSyncPrompt(session) {
  if (session.platform === "歐博") {
    return baccaratPromptFlex({
      title: "歐博等待即時桌況",
      lines: [
        `${session.room} 尚未收到最新桌況。`,
        "歐博中繼送達新資料後，這裡會自動更新。",
      ],
      quickReply: quickReply([
        { label: "返回房號", text: "返回房號" },
        { label: "返回玩法", text: "歐博百家樂" },
      ]),
    });
  }
  return baccaratPromptFlex({
    title: `${session.platform} 即時資料同步中`,
    lines: [
      `${session.room} 目前尚未收到新的即時桌況`,
      "系統不會使用上一局或逾時資料產生推薦",
      "收到新資料後才會自動回傳本房分析",
    ],
    quickReply: restartQuickReply(),
  });
}

function waitForFreshLiveData(userId, session) {
  const waiting = {
    ...session,
    history: [],
    lastPrediction: null,
    lastBet: 0,
    lastPredictionMeta: null,
    lastLiveEventKey: null,
    lastLiveGameNo: null,
    lastLiveShoeKey: null,
    lastLiveRoundIndex: null,
    waitingForFreshData: true,
  };
  updateAfterRound(userId, waiting);
  return waiting;
}

function liveResultOptions() {
  return {
    autoResult: true,
    quickReply: restartQuickReply(),
  };
}

function bindLiveCursor(session, record = {}) {
  session.lastLiveEventKey = record.eventKey || null;
  session.lastLiveGameNo = record.gameNo || null;
  session.lastLiveShoeKey = record.shoeKey || null;
  session.lastLiveRoundIndex = Number.isInteger(Number(record.roundIndex))
    ? Number(record.roundIndex)
    : null;
  return session;
}

function hydrateLiveHistory(session) {
  const source = sources.get(session.platform);
  const table = source.getTableByRoom(session.room);
  if (!table?.history.length) return session;
  session.history = table.history.slice(-50).map((record) => record.result);
  return bindLiveCursor(session, table.history[table.history.length - 1]);
}

function cloneSession(session) {
  return {
    ...session,
    history: Array.isArray(session.history) ? [...session.history] : [],
    results: { ...(session.results || {}) },
    lastBetMeta: session.lastBetMeta ? { ...session.lastBetMeta } : null,
    lastPredictionMeta: session.lastPredictionMeta
      ? { ...session.lastPredictionMeta }
      : null,
    lastSettlement: session.lastSettlement ? { ...session.lastSettlement } : null,
    predictionAudit: Array.isArray(session.predictionAudit)
      ? session.predictionAudit.map((record) => ({
        ...record,
        stateBefore: record.stateBefore ? {
          ...record.stateBefore,
          results: { ...(record.stateBefore.results || {}) },
          lastSettlement: record.stateBefore.lastSettlement
            ? { ...record.stateBefore.lastSettlement }
            : null,
        } : null,
      }))
      : [],
  };
}

function hydrateFromLiveEvent(session, event) {
  if (!Array.isArray(event.history) || !event.history.length) {
    return hydrateLiveHistory(session);
  }
  session.history = event.history
    .map((record) => (typeof record === "string" ? record : record?.result))
    .filter((result) => result === "莊" || result === "閒" || result === "和")
    .slice(-50);
  return bindLiveCursor(session, event);
}

function roomStatsFromEvent(event, fallbackSession) {
  if (!Array.isArray(event.history) || !event.history.length) {
    return roomStatsFor(fallbackSession);
  }
  const stats = { banker: 0, player: 0, tie: 0, total: 0 };
  event.history.forEach((record) => {
    const result = typeof record === "string" ? record : record?.result;
    if (result === "莊") stats.banker += 1;
    if (result === "閒") stats.player += 1;
    if (result === "和") stats.tie += 1;
  });
  stats.total = stats.banker + stats.player + stats.tie;
  return stats;
}

function isSameActiveSession(expected) {
  if (!hasActiveSession(expected.userId)) return false;
  const current = getSession(expected.userId);
  return current.sessionEpoch === expected.sessionEpoch
    && current.platform === expected.platform
    && current.room === expected.room
    && current.step === "playing";
}

function isExpectedNextEvent(session, event) {
  if (event.isContinuous !== true) return false;
  if (session.lastLiveEventKey && event.previousEventKey) {
    return session.lastLiveEventKey === event.previousEventKey;
  }
  return Boolean(
    session.lastLiveGameNo
    && event.previousGameNo
    && session.lastLiveGameNo === event.previousGameNo
  );
}

function resyncNotice(reason) {
  if (reason === "shoe_changed") return "新牌靴已同步，未跨靴計算過倒";
  if (reason === "round_gap") return "缺漏局已略過，本次未計算過倒";
  if (reason === "snapshot_recalculated") return "路單修正已同步，既有統計已重新計算";
  if (reason === "snapshot_reset") return "路單修正已同步，舊版統計已安全重置";
  return "最新路單已同步，本次未計算過倒";
}

function captureSettlementState(session) {
  return {
    results: { ...(session.results || {}) },
    bankroll: session.bankroll,
    tianmenLevel: session.tianmenLevel,
    lastSettlement: session.lastSettlement ? { ...session.lastSettlement } : null,
  };
}

function restoreSettlementState(session, state = {}) {
  session.results = { ...(state.results || {}) };
  if (!session.fundingPaused) session.bankroll = state.bankroll;
  session.tianmenLevel = state.tianmenLevel;
  session.lastSettlement = state.lastSettlement ? { ...state.lastSettlement } : null;
  return session;
}

function appendPredictionAudit(session, event, issued = {}, stateBefore = null) {
  const previous = Array.isArray(session.predictionAudit) ? session.predictionAudit : [];
  session.predictionAudit = [...previous, {
    platform: session.platform,
    room: session.room,
    eventKey: event.eventKey || null,
    shoeKey: event.shoeKey || null,
    roundIndex: Number(event.roundIndex) || null,
    prediction: issued.prediction || null,
    bet: Number(issued.bet) || 0,
    modelVersion: issued.meta?.modelVersion || null,
    confidence: Number(issued.meta?.confidence) || null,
    actual: event.result,
    verdict: session.lastSettlement?.verdict || null,
    stateBefore: stateBefore ? {
      ...stateBefore,
      results: { ...(stateBefore.results || {}) },
      lastSettlement: stateBefore.lastSettlement
        ? { ...stateBefore.lastSettlement }
        : null,
    } : null,
    settledAt: event.updatedAt || new Date().toISOString(),
  }].slice(-100);
  return session;
}

function reconcileReplacement(session, event) {
  const replacementFromRoundIndex = Number(event.replacementFromRoundIndex);
  const replacedShoeKey = String(event.replacedShoeKey || "");
  if (
    event.resyncReason !== "snapshot_replaced"
    || !Number.isInteger(replacementFromRoundIndex)
    || !replacedShoeKey
  ) return null;

  const audits = Array.isArray(session.predictionAudit) ? session.predictionAudit : [];
  const generationAudits = audits.filter((record) => (
    record.platform === session.platform
    && record.room === session.room
    && record.shoeKey === replacedShoeKey
  ));
  if (!generationAudits.length) return null;
  const affected = generationAudits.filter((record) => (
    Number(record.roundIndex) >= replacementFromRoundIndex
  ));

  const firstState = affected[0]?.stateBefore;
  if (affected.length && !firstState) {
    session.results = { pass: 0, fail: 0, tie: 0, observe: 0 };
    if (!session.fundingPaused) session.bankroll = session.mode === "自由配注" ? null : session.startBankroll;
    session.tianmenLevel = 1;
    session.lastSettlement = null;
    session.predictionAudit = [];
    return "snapshot_reset";
  }

  if (affected.length) restoreSettlementState(session, firstState);
  const replacementRecords = new Map(
    (Array.isArray(event.history) ? event.history : [])
      .filter((record) => Number.isInteger(Number(record?.roundIndex)))
      .map((record) => [Number(record.roundIndex), record]),
  );
  const affectedSet = new Set(affected);
  const generationSet = new Set(generationAudits);
  const reconciledAt = event.updatedAt || new Date().toISOString();
  const nextAudit = [];
  for (const record of audits) {
    if (!generationSet.has(record)) {
      nextAudit.push(record);
      continue;
    }
    const replacement = replacementRecords.get(Number(record.roundIndex));
    if (!affectedSet.has(record)) {
      if (!replacement) {
        nextAudit.push(record);
        continue;
      }
      nextAudit.push({
        ...record,
        eventKey: replacement.eventKey || record.eventKey,
        shoeKey: replacement.shoeKey || event.shoeKey || record.shoeKey,
        reconciledAt,
      });
      continue;
    }
    if (!replacement) continue;
    const stateBefore = captureSettlementState(session);
    session.lastPrediction = record.prediction;
    session.lastBet = Number(record.bet) || 0;
    session.lastPredictionMeta = {
      modelVersion: record.modelVersion || null,
      confidence: Number(record.confidence) || null,
    };
    applyResult(session, replacement.result);
    nextAudit.push({
      ...record,
      eventKey: replacement.eventKey || record.eventKey,
      shoeKey: replacement.shoeKey || event.shoeKey || record.shoeKey,
      actual: replacement.result,
      verdict: session.lastSettlement?.verdict || null,
      stateBefore,
      reconciledAt,
    });
  }
  session.predictionAudit = nextAudit.slice(-100);
  return "snapshot_recalculated";
}

async function deliverLiveAnalysis(originalSession, analysis, event, notice = null) {
  if (!isSameActiveSession(originalSession)) return false;
  const message = analysisMessage({
    session: analysis.session,
    prediction: analysis.prediction,
    bet: analysis.bet,
    reason: getReason(analysis.session),
    roomStats: roomStatsFromEvent(event, analysis.session),
    notice,
    compact: originalSession.deliveryChannel !== "web",
    ...liveResultOptions(),
  }, event.history);
  if (originalSession.deliveryChannel === "web") {
    webChannel.publish(originalSession.userId, [message]);
  } else {
    await pushLineStrict(originalSession.userId, message);
  }
  if (!isSameActiveSession(originalSession)) return false;
  if (analysis.session.fundingAnalysisClosed) await resetStoredSession(originalSession.userId);
  else updateAfterRound(originalSession.userId, analysis.session);
  return true;
}

async function deliverLiveDecision(originalSession, analysis, event, notice = null) {
  return deliverLiveAnalysis(originalSession, analysis, event, notice);
}

async function settleLiveResult(platform, event, targetIdentity = null) {
  const targets = listActiveSessions().filter((session) => (
    (
      !targetIdentity
      || (
        session.userId === targetIdentity.userId
        && session.sessionEpoch === targetIdentity.sessionEpoch
      )
    )
    &&
    session.platform === platform
    && session.room === event.room
    && session.step === "playing"
    && (session.lastPrediction || session.waitingForFreshData)
    && (!event.eventKey || session.lastLiveEventKey !== event.eventKey)
  ));

  const deliveries = await Promise.allSettled(targets.map(async (session) => {
    const candidate = cloneSession(session);
    if (candidate.waitingForFreshData) {
      candidate.waitingForFreshData = false;
      const analysis = firstAnalysis(hydrateFromLiveEvent(candidate, event));
      return deliverLiveDecision(session, analysis, event);
    }
    if (!isExpectedNextEvent(session, event)) {
      const reconciliation = reconcileReplacement(candidate, event);
      const analysis = firstAnalysis(hydrateFromLiveEvent(candidate, event), false);
      return deliverLiveDecision(
        session,
        analysis,
        event,
        resyncNotice(reconciliation || event.resyncReason),
      );
    }

    const issued = {
      prediction: candidate.lastPrediction,
      bet: candidate.lastBet,
      meta: candidate.lastPredictionMeta,
    };
    const stateBefore = captureSettlementState(candidate);
    const analysis = nextAnalysis(candidate, event.result);
    appendPredictionAudit(analysis.session, event, issued, stateBefore);
    bindLiveCursor(analysis.session, event);
    return deliverLiveDecision(session, analysis, event);
  }));
  deliveries
    .filter((delivery) => delivery.status === "rejected")
    .forEach((delivery) => {
      console.error("[Baccarat] Live analysis delivery failed:", delivery.reason?.message || delivery.reason);
    });
  return deliveries.filter((delivery) => delivery.status === "fulfilled" && delivery.value).length;
}

function queueLiveResult(platform, event) {
  const targets = listActiveSessions().filter((session) => (
    session.platform === platform
    && session.room === event.room
    && session.step === "playing"
    && (session.lastPrediction || session.waitingForFreshData)
    && (!event.eventKey || session.lastLiveEventKey !== event.eventKey)
  ));
  const queuedDeliveries = targets.map((target) => {
    const targetIdentity = {
      userId: target.userId,
      sessionEpoch: target.sessionEpoch,
    };
    const key = `${platform}:${event.room || event.tableId || "unknown"}:${target.userId}:${target.sessionEpoch}`;
    const previous = liveSettlementQueues.get(key) || Promise.resolve();
    const queued = previous
      .catch(() => {})
      .then(() => settleLiveResult(platform, event, targetIdentity));
    liveSettlementQueues.set(key, queued);
    const clear = () => {
      if (liveSettlementQueues.get(key) === queued) liveSettlementQueues.delete(key);
    };
    queued.then(clear, clear);
    return queued;
  });
  return Promise.allSettled(queuedDeliveries);
}

function reconciliationEventFor(session) {
  const source = sources.get(session.platform);
  if (!source.isRoomFresh(session.room)) return null;
  const table = source.getTableByRoom(session.room);
  const history = Array.isArray(table?.history) ? table.history : [];
  const latest = history[history.length - 1];
  if (!latest?.eventKey || latest.eventKey === session.lastLiveEventKey) return null;

  let cursorIndex = history.findIndex((record) => (
    session.lastLiveEventKey && record.eventKey === session.lastLiveEventKey
  ));
  if (cursorIndex < 0 && session.lastLiveGameNo) {
    cursorIndex = history.findIndex((record) => (
      record.gameNo === session.lastLiveGameNo
      && (!session.lastLiveShoeKey || record.shoeKey === session.lastLiveShoeKey)
    ));
  }
  const previous = history[history.length - 2] || null;
  const isContinuous = cursorIndex === history.length - 2;
  return {
    room: table.room || session.room,
    tableId: table.tableId,
    gameNo: latest.gameNo,
    result: latest.result,
    updatedAt: table.updatedAt || latest.updatedAt || new Date().toISOString(),
    eventKey: latest.eventKey,
    shoeKey: latest.shoeKey,
    roundIndex: latest.roundIndex,
    previousGameNo: previous?.gameNo || null,
    previousEventKey: previous?.eventKey || null,
    isContinuous,
    resyncReason: isContinuous ? null : "round_gap",
    history: history.map((record) => ({ ...record })),
  };
}

function queueTargetLiveResult(session, event) {
  const targetIdentity = { userId: session.userId, sessionEpoch: session.sessionEpoch };
  const key = `${session.platform}:${event.room || event.tableId || "unknown"}:${session.userId}:${session.sessionEpoch}`;
  const previous = liveSettlementQueues.get(key) || Promise.resolve();
  const queued = previous
    .catch(() => {})
    .then(() => settleLiveResult(session.platform, event, targetIdentity));
  liveSettlementQueues.set(key, queued);
  const clear = () => {
    if (liveSettlementQueues.get(key) === queued) liveSettlementQueues.delete(key);
  };
  queued.then(clear, clear);
  return queued;
}

async function reconcileActiveBaccaratSession(userId) {
  const session = listActiveSessions().find((candidate) => (
    candidate.userId === userId
    && candidate.step === "playing"
    && (candidate.lastPrediction || candidate.waitingForFreshData)
  ));
  if (!session) return { active: false, advanced: false };
  const event = reconciliationEventFor(session);
  if (!event) return { active: true, advanced: false };
  const delivered = await queueTargetLiveResult(session, event);
  return { active: true, advanced: Number(delivered) > 0 };
}

async function resetBaccaratSession(userId) {
  const active = listActiveSessions().find((session) => session.userId === userId);
  const epoch = active?.sessionEpoch || null;
  const existingBarrier = cancellationBarriers.get(userId);
  const deliveryQueues = epoch
    ? [...liveSettlementQueues.entries()]
      .filter(([key]) => key.endsWith(`:${userId}:${epoch}`))
      .map(([, queue]) => queue)
    : [];
  const barriers = [
    ...(existingBarrier ? [existingBarrier] : []),
    ...deliveryQueues,
  ];
  const deliveryBarrier = barriers.length
    ? Promise.allSettled(barriers)
    : Promise.resolve([]);
  if (barriers.length) {
    cancellationBarriers.set(userId, deliveryBarrier);
    deliveryBarrier.then(() => {
      if (cancellationBarriers.get(userId) === deliveryBarrier) {
        cancellationBarriers.delete(userId);
      }
    });
  }
  const persistence = resetStoredSession(userId);
  const [persistenceResult] = await Promise.allSettled([
    persistence,
    deliveryBarrier,
  ]);
  if (persistenceResult.status === "rejected") throw persistenceResult.reason;
  return persistenceResult.value;
}

for (const [platform, source] of sources) {
  source.onEmptyShoe(room => multiTableTrackers.get(platform).resetAtEmptyShoe(room));
  source.onResult((event) => {
    multiTableTrackers.get(platform).update(
      event.room, event.history, event.resyncReason === "snapshot_replaced",
    );
    queueLiveResult(platform, event).catch((error) => {
      console.error(`[${platform}] Auto settlement failed:`, error.message);
    });
  });
}

function capitalPrompt(mode = "", currency = "TWD") {
  const minimum = getTianmenRequirements(0, currency).minBankroll;
  const tianmenLines = mode === "天門"
    ? [`天門五關最低本金：${formatMoney(minimum, currency)}`, "本金不足時不會開始推薦，請重新設定足夠本金。"]
    : [];
  return baccaratPromptFlex({
    title: "請輸入本金",
    lines: [
      `使用幣別：${currencyFor(currency).label}；最低下注：${formatMoney(currencyFor(currency).minBet, currency)}`,
      ...tianmenLines,
      "本金只能輸入整數，不可為 0、負數、小數或文字。",
      mode === "天門" ? `範例：${minimum}、${minimum * 2}` : currency === "MYR" ? "範例：100、300" : "範例：1000、3000",
    ],
  });
}

function maxBetPrompt(capital, currency = "TWD") {
  return baccaratPromptFlex({
    title: "請輸入單注上限",
    lines: [`目前本金：${formatMoney(capital, currency)}`, `最低下注：${formatMoney(currencyFor(currency).minBet, currency)}`, "單注上限只能輸入整數，AI建議金額不會超過此上限。"],
  });
}

function modePrompt(session) {
  return baccaratPromptFlex({
    title: "請選擇分析模式",
    lines: [
      `平台／房號：${session.platform} ${session.room}`,
      `使用幣別：${currencyFor(session.currency).label}`,
      `模式：${MODES.join("、")}`,
      "自由配注可直接開始，不需輸入本金與單注上限。",
    ],
    quickReply: modeQuickReply(),
  });
}

function currencyPrompt(deliveryChannel) {
  return baccaratPromptFlex({
    title: "請選擇幣別",
    lines: ["台幣 TWD：最低下注 NT$ 50", "令吉 MYR：最低下注 RM 10", "請依遊戲帳戶使用的幣別選擇，本金與配注皆以所選幣別計算。"],
    quickReply: currencyQuickReply(),
    actions: deliveryChannel === "line" ? ["台幣 TWD", "令吉 MYR"] : [],
  });
}

async function handleBaccaratMessage(event) {
  const userId = event.source.userId;
  const value = event.message.text.trim();
  const token = event.replyToken;
  const deliveryChannel = String(token || "").startsWith("web:") ? "web" : "line";

  if (value === "返回首頁") {
    await resetBaccaratSession(userId);
    return false;
  }

  if (!isMtEntryEnabled() && !isCancel(value) && !COMMANDS.includes(value)
    && (/^(?:MT(?:\d{1,2}A?)?|B\d{2}(?:A|-L)?)$/i.test(value)
      || (hasActiveSession(userId) && getSession(userId).platform === "MT"))) {
    await resetBaccaratSession(userId);
    return reply(token, baccaratPromptFlex({
      title: MT_PAUSE_REASON,
      lines: [MT_PAUSE_REASON],
      quickReply: platformQuickReply(),
    }));
  }

  if (value === "重新開始") {
    const platform = hasActiveSession(userId) ? getSession(userId).platform : null;
    await resetBaccaratSession(userId);
    if (!platform) return reply(token, baccaratPlatformFlex(platformQuickReply()));
    setPlatform(userId, platform);
    if (platform === "歐博") {
      setSession(userId, { step: "abVariant", deliveryChannel });
      return reply(token, abVariantPrompt());
    }
    return reply(token, roomPrompt(platform));
  }

  if (isCancel(value)) {
    await resetBaccaratSession(userId);
    return false;
  }

  if (COMMANDS.includes(value)) {
    await resetBaccaratSession(userId);
    setDeliveryChannel(userId, deliveryChannel);
    return reply(token, baccaratPlatformFlex(platformQuickReply()));
  }

  let session = getSession(userId);
  if (session.deliveryChannel !== deliveryChannel) {
    session = setDeliveryChannel(userId, deliveryChannel);
  }

  if (value === "返回房號" && session.platform) {
    const { platform, abVariant = Object.keys(AB_BACCARAT_VARIANTS).find((variant) => AB_BACCARAT_VARIANTS[variant].includes(session.room)) } = session;
    await resetBaccaratSession(userId);
    if (platform === "歐博" && Object.hasOwn(AB_BACCARAT_VARIANTS, abVariant)) {
      setSession(userId, { platform, step: "room", abVariant, deliveryChannel });
      return reply(token, abRoomPrompt(abVariant));
    }
    setPlatform(userId, platform);
    if (platform === "歐博") {
      setSession(userId, { step: "abVariant", deliveryChannel });
      return reply(token, abVariantPrompt());
    }
    return reply(token, roomPrompt(platform));
  }

  if (session.step === "platform") {
    const platform = value.toUpperCase();
    if (!PLATFORMS.includes(platform)) {
      return reply(token, baccaratPromptFlex({
        title: "請選擇平台",
        lines: ["請選擇 DG、MT、歐博或 T9。"],
        quickReply: platformQuickReply(),
      }));
    }
    setPlatform(userId, platform);
    if (platform === "歐博") {
      setSession(userId, { step: "abVariant", deliveryChannel });
      return reply(token, abVariantPrompt());
    }
    return reply(token, roomPrompt(platform));
  }

  if (session.platform === "歐博") {
    if (abMenuCommands.includes(value)) {
      await resetBaccaratSession(userId);
      setSession(userId, { platform: "歐博", step: "abVariant", deliveryChannel });
      return reply(token, abVariantPrompt());
    }

    if (["abGame", "abVariant", "room"].includes(session.step) && Object.hasOwn(AB_BACCARAT_VARIANTS, value)) {
      setSession(userId, { abVariant: value, step: "room" });
      return reply(token, abRoomPrompt(value));
    }
  }

  if (session.step === "room") {
    const room = normalizeRoom(session.platform, value);
    if (session.platform === "歐博") {
      const allowed = AB_BACCARAT_VARIANTS[session.abVariant];
      if (!allowed) return reply(token, abVariantPrompt());
      if (!allowed.includes(room)) return reply(token, abRoomPrompt(session.abVariant));
    }
    if (!validateRoom(session.platform, room)) {
      return reply(token, baccaratPromptFlex({
        title: "房號格式不正確",
        lines: ["房號格式不正確，請選擇下方按鈕或輸入正確房號。"],
      }));
    }
    if (session.platform !== "歐博" && !roomIsObservedWhenSourceOnline(session.platform, room)) {
      return reply(token, baccaratPromptFlex({
        title: "此房目前沒有即時資料",
        lines: [
          `${session.platform} ${room} 目前未出現在即時桌況中`,
          "系統不會讓您進入無資料房間或使用舊資料推薦",
          "請返回房號並選擇目前可用房間",
        ],
        quickReply: restartQuickReply(),
      }));
    }
    setRoom(userId, room);
    return reply(token, currencyPrompt(deliveryChannel));
  }

  if (session.step === "currency") {
    const currency = parseCurrency(value);
    if (!currency) return reply(token, currencyPrompt(deliveryChannel));
    const updated = setSession(userId, { currency, step: "mode" });
    return reply(token, modePrompt(updated));
  }

  if (session.step === "capital") {
    const capital = parseMoney(value);
    if (!capital) {
      return reply(token, baccaratPromptFlex({
        title: "本金格式不正確",
        lines: ["請輸入正整數本金。", "範例：1000、3000"],
      }));
    }
    const minimum = getTianmenRequirements(capital, session.currency).minBankroll;
    if (session.mode === "天門" && capital < minimum) {
      const shortage = minimum - capital;
      return reply(token, baccaratPromptFlex({
        title: "天門本金不足",
        lines: [
          `天門五關最低本金：${formatMoney(minimum, session.currency)}`,
          `目前本金：${formatMoney(capital, session.currency)}，尚差 ${formatMoney(shortage, session.currency)}`,
          "本金不足時不會產生推薦，請重新輸入本金。",
        ],
      }));
    }
    setCapital(userId, capital);
    return reply(token, maxBetPrompt(capital, session.currency));
  }

  if (session.step === "maxBet") {
    const maxBet = parseMoney(value);
    if (!maxBet) {
      return reply(token, baccaratPromptFlex({
        title: "單注上限格式不正確",
        lines: ["請輸入正整數單注上限。"],
      }));
    }
    if (!validateMaxBet(session.capital, maxBet)) {
      return reply(token, baccaratPromptFlex({
        title: "單注上限不正確",
        lines: ["單注上限不可超過本金，且必須大於 0。"],
      }));
    }
    if (session.mode === "天門") {
      const requirements = getTianmenRequirements(session.capital, session.currency);
      if (maxBet < requirements.requiredMaxBet) {
        return reply(token, baccaratPromptFlex({
          title: "天門單注上限不足",
          lines: [
            `依目前本金，單注上限至少需為 ${formatMoney(requirements.requiredMaxBet, session.currency)}`,
            `目前設定：${formatMoney(maxBet, session.currency)}`,
            "此門檻用於完整執行天門五關，請重新輸入單注上限。",
          ],
        }));
      }
    }
    const updated = setMaxBet(userId, maxBet);
    if (!liveDataIsFresh(updated)) {
      const waiting = waitForFreshLiveData(userId, updated);
      return reply(token, liveSyncPrompt(waiting));
    }
    const first = firstAnalysis(hydrateLiveHistory(updated));
    first.session.waitingForFreshData = false;
    updateAfterRound(userId, first.session);
    return reply(token, analysisMessage({
      session: first.session,
      prediction: first.prediction,
      bet: first.bet,
      reason: getReason(first.session),
      roomStats: roomStatsFor(first.session),
      compact: !String(token || "").startsWith("web:"),
      ...liveResultOptions(),
    }));
  }

  if (session.step === "mode") {
    if (!isMode(value)) {
      return reply(token, baccaratPromptFlex({
        title: "請選擇分析模式",
        lines: [`可用模式：${MODES.join("、")}`],
        quickReply: modeQuickReply(),
      }));
    }
    const updated = setMode(userId, value);
    if (updated.mode !== "自由配注") {
      return reply(token, capitalPrompt(updated.mode, updated.currency));
    }
    if (!liveDataIsFresh(updated)) {
      const waiting = waitForFreshLiveData(userId, updated);
      return reply(token, liveSyncPrompt(waiting));
    }
    const first = firstAnalysis(hydrateLiveHistory(updated));
    first.session.waitingForFreshData = false;
    updateAfterRound(userId, first.session);
    return reply(token, analysisMessage({
      session: first.session,
      prediction: first.prediction,
      bet: first.bet,
      reason: getReason(first.session),
      roomStats: roomStatsFor(first.session),
      compact: !String(token || "").startsWith("web:"),
      ...liveResultOptions(),
    }));
  }

  if (session.step === "playing") {
    if (PLATFORMS.includes(session.platform) && isResult(value)) {
      return reply(token, baccaratPromptFlex({
        title: `${session.platform} 已啟用自動結算`,
        lines: ["不需要自行回報莊、閒或和，系統會依此房即時開獎自動更新。"],
        quickReply: restartQuickReply(),
      }));
    }
    if (!isResult(value)) {
      return reply(token, baccaratPromptFlex({
        title: "本房自動結算中",
        lines: ["AI 會自動同步開獎，無需手動輸入；請使用下方按鈕操作。"],
        quickReply: resultQuickReply(),
      }));
    }
    const result = nextAnalysis(session, value);
    if (result.session.fundingAnalysisClosed) await resetStoredSession(userId);
    else updateAfterRound(userId, result.session);
    return reply(token, analysisMessage({
      session: result.session,
      prediction: result.prediction,
      bet: result.bet,
      reason: getReason(result.session),
      roomStats: roomStatsFor(result.session),
      ...liveResultOptions(),
    }));
  }

  return false;
}

function isBaccaratCommand(value) {
  if (validateRoom("DG", normalizeRoom("DG", value))) return true;
  return [
    ...COMMANDS,
    ...PLATFORMS,
    ...MT_ROOMS,
    ...AB_ROOMS,
    ...abMenuCommands,
    ...Object.keys(AB_BACCARAT_VARIANTS),
    ...MODES,
    "台幣 TWD",
    "令吉 MYR",
    "TWD",
    "MYR",
    "台幣",
    "令吉",
    "RM",
    "閒",
    "和",
    "莊",
    "重新開始",
    "返回房號",
    "返回首頁",
  ].includes(String(value || "").trim());
}

function activeBaccaratPlatform(userId) {
  return hasActiveSession(userId) ? getSession(userId).platform : null;
}

module.exports = {
  handleBaccaratMessage,
  multiTableOverview,
  isBaccaratCommand,
  hasActiveBaccaratSession: hasActiveSession,
  activeBaccaratPlatform,
  reconcileActiveBaccaratSession,
  resetBaccaratSession,
};
