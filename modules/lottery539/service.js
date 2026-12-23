const { loadHistory } = require("./repository");
const supabase = require("../../services/supabase");

const analysisCache = new Map();
const analysisInFlight = new Map();
const ANALYSIS_KEY_PREFIX = "lottery539:analysis:recent-streak-v1:";
const RECENT_DRAW_COUNT = 5;

function taiwanParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
  };
}

function addTaiwanDays(parts, days) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0, 0));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function addDrawDateDays(date, days) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days, 12, 0, 0));
}

function nextAvailableDrawDate(date) {
  let drawDate = date;
  while (drawDate.getUTCDay() === 0) {
    drawDate = addDrawDateDays(drawDate, 1);
  }
  return drawDate;
}

function targetDate(now = new Date()) {
  const parts = taiwanParts(now);
  const shouldUseNextDraw = parts.hour > 20 || (parts.hour === 20 && parts.minute >= 30);
  const target = addTaiwanDays(parts, shouldUseNextDraw ? 1 : 0);
  return nextAvailableDrawDate(new Date(Date.UTC(target.year, target.month - 1, target.day, 12, 0, 0)));
}

function formatDate(date) {
  const value = date instanceof Date ? date : targetDate();
  return `${value.getUTCFullYear()}/${value.getUTCMonth() + 1}/${value.getUTCDate()}`;
}

function dateKey(date = targetDate()) {
  const value = date instanceof Date ? date : targetDate();
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, "0");
  const day = String(value.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function taiwanNowText() {
  return new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });
}

function historyBefore(records, cacheKey) {
  const byDate = new Map();
  for (const record of records) {
    const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(record.date.trim());
    if (!parts) continue;
    const [, year, month, day] = parts;
    const key = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
    const date = new Date(key + "T12:00:00Z");
    if (!Number.isFinite(date.getTime()) || dateKey(date) !== key || key >= cacheKey) continue;
    if (!byDate.has(key)) byDate.set(key, { date: formatDate(date), numbers: record.numbers });
  }
  return byDate;
}

function previousDrawDate(date) {
  const previous = addDrawDateDays(date, -1);
  return previous.getUTCDay() === 0 ? addDrawDateDays(previous, -1) : previous;
}

function longestRun(results) {
  let current = 0;
  let longest = 0;
  for (const hit of results) {
    current = hit ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

function trendAnalysis(history, cacheKey) {
  const byDate = historyBefore(history, cacheKey);
  const target = new Date(cacheKey + "T12:00:00Z");
  const recent = [];
  let drawDate = target;
  for (let index = 0; index < RECENT_DRAW_COUNT; index += 1) {
    drawDate = previousDrawDate(drawDate);
    recent.push(byDate.get(dateKey(drawDate)));
  }
  const draws = recent.filter(Boolean);
  const recentSets = recent.map(record => new Set(record?.numbers));
  const observed = new Set(draws.flatMap(record => record.numbers));
  const ranked = [...observed].map(number => ({
    number,
    streak: longestRun(recentSets.map(draw => draw.has(number))),
  })).filter(item => item.streak >= 2)
    .sort((a, b) => b.streak - a.streak || a.number.localeCompare(b.number));
  const secondDraw = nextAvailableDrawDate(addDrawDateDays(target, 1));
  const thirdDraw = nextAvailableDrawDate(addDrawDateDays(secondDraw, 1));
  const groups = rankGroups([...ranked].sort((a, b) => a.number.localeCompare(b.number)), recentSets);
  return {
    streaks: ranked,
    recentDrawCount: draws.length,
    recentHistory: draws.slice(0, 3),
    pair: groups.pair?.numbers || [],
    single: ranked[0]?.number || "",
    five: ranked.slice(0, 5).map(item => item.number),
    threeDrawPicks: ranked.slice(0, 3).map(item => item.number),
    threeDrawDates: [target, secondDraw, thirdDraw].map(formatDate),
    twoOfOne: groups.two?.numbers || [],
    threeOfOne: groups.three?.numbers || [],
  };
}

function rankGroups(candidates, recent) {
  const result = {};
  candidates.forEach((first, index) => {
    for (const [offset, second] of candidates.slice(index + 1).entries()) {
      const pair = [first, second];
      result.pair = betterGroup(result.pair, pair, 2, recent);
      result.two = betterGroup(result.two, pair, 1, recent);
      for (const third of candidates.slice(index + offset + 2)) {
        result.three = betterGroup(result.three, [...pair, third], 1, recent);
      }
    }
  });
  return result;
}

function betterGroup(best, members, requiredHits, recent) {
  const numbers = members.map(item => item.number);
  const hits = draw => numbers.filter(number => draw.has(number)).length === requiredHits;
  const streak = longestRun(recent.map(hits));
  const groupScore = Math.max(streak - 1, 0);
  const memberScore = members.reduce((score, item) => score + item.streak, 0);
  // Prefer evidence for the whole group, then the strength of its individual numbers.
  return !best || groupScore > best.groupScore || (groupScore === best.groupScore && memberScore > best.memberScore)
    ? { numbers, groupScore, memberScore }
    : best;
}

function cloneAnalysis(analysis) {
  return {
    ...analysis,
    streaks: analysis.streaks.map(item => ({ ...item })),
    pair: [...analysis.pair],
    five: [...analysis.five],
    threeDrawPicks: [...analysis.threeDrawPicks],
    threeDrawDates: [...analysis.threeDrawDates],
    twoOfOne: [...analysis.twoOfOne],
    threeOfOne: [...analysis.threeOfOne],
    recentHistory: (analysis.recentHistory || []).map((record) => ({
      ...record,
      numbers: [...record.numbers],
    })),
  };
}

function isCompleteAnalysis(value) {
  return value?.recentDrawCount === RECENT_DRAW_COUNT
    && Array.isArray(value.streaks)
    && Array.isArray(value.pair)
    && Array.isArray(value.twoOfOne)
    && Array.isArray(value.threeOfOne)
    && Array.isArray(value.five)
    && Array.isArray(value.threeDrawPicks)
    && value.threeDrawDates?.length === 3;
}

async function loadPersistedAnalysis(cacheKey) {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("lottery_settings")
    .select("value")
    .eq("key", `${ANALYSIS_KEY_PREFIX}${cacheKey}`)
    .maybeSingle();
  if (error) {
    console.error("[539 AI] persisted analysis read failed:", error.message);
    return null;
  }
  return isCompleteAnalysis(data?.value) ? data.value : null;
}

async function persistAnalysis(cacheKey, analysis) {
  if (!supabase || !isCompleteAnalysis(analysis)) return;
  const { error } = await supabase
    .from("lottery_settings")
    .upsert({
      key: `${ANALYSIS_KEY_PREFIX}${cacheKey}`,
      value: analysis,
      updated_at: new Date().toISOString(),
      updated_by: "lottery539-ai",
    }, { onConflict: "key" });
  if (error) console.error("[539 AI] persisted analysis write failed:", error.message);
}

async function computeAnalysis(cacheKey) {
  const history = await loadHistory();
  const analysis = {
    date: formatDate(new Date(cacheKey + "T12:00:00Z")),
    ...trendAnalysis(history, cacheKey),
    updatedAt: taiwanNowText(),
  };
  if (isCompleteAnalysis(analysis)) {
    analysisCache.set(cacheKey, analysis);
    await persistAnalysis(cacheKey, analysis);
  }
  return analysis;
}

async function buildAnalysis() {
  const cacheKey = dateKey(targetDate());
  const cached = analysisCache.get(cacheKey);
  if (cached) return cloneAnalysis(cached);

  const persisted = await loadPersistedAnalysis(cacheKey);
  if (persisted) {
    analysisCache.set(cacheKey, persisted);
    return cloneAnalysis(persisted);
  }

  let pending = analysisInFlight.get(cacheKey);
  if (!pending) {
    pending = computeAnalysis(cacheKey).finally(() => analysisInFlight.delete(cacheKey));
    analysisInFlight.set(cacheKey, pending);
  }
  return cloneAnalysis(await pending);
}

module.exports = {
  targetDate,
  formatDate,
  trendAnalysis,
  buildAnalysis,
};
