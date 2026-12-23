const { loadHistory } = require("./repository");
const { NUMBER_MIN, NUMBER_MAX } = require("./constants");
const supabase = require("../../services/supabase");

const analysisCache = new Map();
const analysisInFlight = new Map();
const ANALYSIS_KEY_PREFIX = "lottery539:analysis:rank-v3:";
const HISTORY_WINDOW = 60;
const MIN_HISTORY = 20;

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
  return [...byDate.keys()].sort().reverse().slice(0, HISTORY_WINDOW).map(key => byDate.get(key));
}

function statisticalAnalysis(history, cacheKey) {
  const draws = historyBefore(history, cacheKey);
  const shared = {
    historyCount: draws.length,
    recentHistory: draws.slice(0, 3),
  };
  if (draws.length < MIN_HISTORY) {
    return { ...shared, pair: [], single: "", twoOfOne: [], threeOfOne: [], source: "missing-history" };
  }

  const singles = new Map();
  const pairs = new Map();
  draws.forEach(({ numbers }, index) => {
    const ordered = [...numbers].sort();
    const recent = index < 15 ? 1 : 0;
    ordered.forEach((number, position) => {
      tally(singles, number, recent);
      for (const partner of ordered.slice(position + 1)) tally(pairs, number + " " + partner, recent);
    });
  });
  const [single, singleStats] = topRank(singles);
  const [pair, pairStats] = topRank(pairs);
  const { two, three } = bestSingleHitGroups(draws);
  return {
    ...shared,
    pair: pair.split(" "),
    single,
    twoOfOne: two.numbers,
    threeOfOne: three.numbers,
    pairCount: pairStats.count,
    singleCount: singleStats.count,
    twoOfOneCount: two.count,
    threeOfOneCount: three.count,
    source: "history",
  };
}

function bestSingleHitGroups(draws) {
  const numbers = Array.from({ length: NUMBER_MAX - NUMBER_MIN + 1 }, (_, index) =>
    String(NUMBER_MIN + index).padStart(2, "0")
  );
  const drawnNumbers = draws.map(draw => new Set(draw.numbers));
  let two = { count: -1, recent: 0 };
  let three = { count: -1, recent: 0 };
  for (let first = 0; first < numbers.length - 1; first += 1) {
    for (let second = first + 1; second < numbers.length; second += 1) {
      const pair = [numbers[first], numbers[second]];
      two = withBetterSingleHitCount(two, pair, drawnNumbers);
      for (const third of numbers.slice(second + 1)) {
        three = withBetterSingleHitCount(three, [...pair, third], drawnNumbers);
      }
    }
  }
  return { two, three };
}

function withBetterSingleHitCount(best, numbers, draws) {
  let count = 0;
  let recent = 0;
  draws.forEach((draw, index) => {
    const hits = numbers.reduce((sum, number) => sum + Number(draw.has(number)), 0);
    if (hits !== 1) return;
    count += 1;
    if (index < 15) recent += 1;
  });
  return count > best.count || (count === best.count && recent > best.recent)
    ? { count, recent, numbers }
    : best;
}

function tally(counts, number, recent) {
  const stats = counts.get(number) || { count: 0, recent: 0 };
  stats.count += 1;
  stats.recent += recent;
  counts.set(number, stats);
}

function topRank(counts) {
  return [...counts].sort(([left, a], [right, b]) =>
    b.count - a.count || b.recent - a.recent || left.localeCompare(right)
  )[0];
}

function cloneAnalysis(analysis) {
  return {
    ...analysis,
    pair: [...analysis.pair],
    twoOfOne: [...analysis.twoOfOne],
    threeOfOne: [...analysis.threeOfOne],
    recentHistory: (analysis.recentHistory || []).map((record) => ({
      ...record,
      numbers: [...record.numbers],
    })),
  };
}

function isCompleteAnalysis(value) {
  return value?.source === "history"
    && Array.isArray(value.pair) && value.pair.length === 2
    && Array.isArray(value.twoOfOne) && value.twoOfOne.length === 2
    && Array.isArray(value.threeOfOne) && value.threeOfOne.length === 3
    && /^\d{2}$/.test(value.single)
    && value.historyCount >= MIN_HISTORY;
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
    ...statisticalAnalysis(history, cacheKey),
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
  statisticalAnalysis,
  buildAnalysis,
};
