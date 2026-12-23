const { loadHistory } = require("./repository");
const supabase = require("../../services/supabase");

const analysisCache = new Map();
const analysisInFlight = new Map();
const ANALYSIS_KEY_PREFIX = "lottery539:analysis:joint-history-v1:";
const RECENT_DRAW_COUNT = 5;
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
  const recentKeys = [];
  let drawDate = target;
  for (let index = 0; index < RECENT_DRAW_COUNT; index += 1) {
    drawDate = previousDrawDate(drawDate);
    recentKeys.push(dateKey(drawDate));
  }
  const recent = recentKeys.map(key => byDate.get(key));
  const draws = recent.filter(Boolean);
  const recentSets = recent.map(record => new Set(record?.numbers));
  const historyKeys = [...byDate.keys()].sort().reverse().slice(0, HISTORY_WINDOW);
  const historyDraws = historyKeys.map(key => ({
    numbers: new Set(byDate.get(key).numbers),
    recent: recentKeys.includes(key),
  }));
  const windows = historyKeys.flatMap((key, index) => {
    const previous = previousDrawDate(new Date(key + "T12:00:00Z"));
    return historyKeys[index + 1] === dateKey(previous)
      && historyKeys[index + 2] === dateKey(previousDrawDate(previous)) ? [index] : [];
  });
  const observed = new Set(historyDraws.flatMap(draw => [...draw.numbers]));
  const candidates = [...observed].sort().map(number => ({
    number,
    frequency: historyDraws.filter(draw => draw.numbers.has(number)).length,
    streak: longestRun(recentSets.map(draw => draw.has(number))),
  }));
  const streaks = candidates.filter(item => item.streak >= 2).sort((a, b) => b.streak - a.streak);
  const secondDraw = nextAvailableDrawDate(addDrawDateDays(target, 1));
  const thirdDraw = nextAvailableDrawDate(addDrawDateDays(secondDraw, 1));
  const shared = {
    streaks,
    historyCount: historyDraws.length,
    recentDrawCount: draws.length,
    recentHistory: draws.slice(0, 3),
    threeDrawDates: [target, secondDraw, thirdDraw].map(formatDate),
  };

  if (historyDraws.length < MIN_HISTORY) {
    return { ...shared, jointPairs: [], single: "", pair: [], five: [], threeDrawPicks: [], twoOfOne: [], threeOfOne: [] };
  }

  const ranked = [...candidates].sort((a, b) =>
    b.frequency + streakBonus(b) - a.frequency - streakBonus(a) || b.streak - a.streak
  );
  const { pairs, triples } = scoreGroups(candidates, historyDraws, windows);
  const pair = bestGroup(pairs, "jointScore");
  const two = bestGroup(pairs, "exactOneScore", { excluded: pair, used: pair.numbers });
  const three = bestGroup(triples, "exactOneScore", { used: [...pair.numbers, ...two.numbers] });
  const five = ranked.slice(0, 5).map(item => item.number);
  const threeDraw = bestGroup(triples, "windowScore", {
    excluded: three, used: [...pair.numbers, ...two.numbers, ...three.numbers, ...five],
  });
  const jointPairs = pairs.filter(group => group.recentJoint >= 2)
    .sort((a, b) => b.recentJoint - a.recentJoint || b.jointScore - a.jointScore)
    .slice(0, 3).map(({ numbers, recentJoint }) => ({ numbers, count: recentJoint }));

  return {
    ...shared, jointPairs,
    pair: pair.numbers,
    single: ranked[0].number,
    five,
    threeDrawPicks: threeDraw.numbers,
    twoOfOne: two.numbers,
    threeOfOne: three.numbers,
  };
}

function streakBonus({ streak }) {
  return Math.max(streak - 1, 0) * 2;
}

function scoreGroups(candidates, history, windows) {
  const pairs = [];
  const triples = [];
  for (let first = 0; first < candidates.length - 1; first += 1) {
    for (let second = first + 1; second < candidates.length; second += 1) {
      const pair = [candidates[first], candidates[second]];
      pairs.push(scoreGroup(pair, history, []));
      for (const third of candidates.slice(second + 1)) {
        triples.push(scoreGroup([...pair, third], history, windows));
      }
    }
  }
  return { pairs, triples };
}

function scoreGroup(members, history, windows) {
  const numbers = members.map(item => item.number);
  let joint = 0;
  let recentJoint = 0;
  let exactOneScore = 0;
  const covered = history.map(draw => {
    const hits = numbers.reduce((total, number) => total + Number(draw.numbers.has(number)), 0);
    if (hits === 1) exactOneScore += draw.recent ? 2 : 1;
    if (hits === members.length) {
      joint += 1;
      if (draw.recent) recentJoint += 1;
    }
    return hits > 0;
  });
  const boost = members.reduce((total, member) => total + streakBonus(member), 0);
  return {
    numbers, recentJoint,
    jointScore: joint + 2 * Math.max(recentJoint - 1, 0) + boost,
    exactOneScore: exactOneScore + boost,
    windowScore: windows.filter(index => covered[index] || covered[index + 1] || covered[index + 2]).length,
    boost,
  };
}

function bestGroup(groups, metric, { excluded, used = [] } = {}) {
  const usedNumbers = new Set(used);
  let best;
  let bestOverlap = 0;
  for (const group of groups) {
    if (group === excluded) continue;
    const overlap = group.numbers.filter(number => usedNumbers.has(number)).length;
    const tiedScore = best && group[metric] === best[metric];
    const betterTie = tiedScore && (overlap < bestOverlap || (overlap === bestOverlap && group.boost > best.boost));
    if (!best || group[metric] > best[metric] || betterTie) {
      best = group;
      bestOverlap = overlap;
    }
  }
  return best;
}

function cloneAnalysis(analysis) {
  return {
    ...analysis,
    streaks: analysis.streaks.map(item => ({ ...item })),
    jointPairs: analysis.jointPairs.map(item => ({ ...item, numbers: [...item.numbers] })),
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
  return value?.historyCount === HISTORY_WINDOW
    && value.recentDrawCount === RECENT_DRAW_COUNT
    && Array.isArray(value.streaks)
    && Array.isArray(value.jointPairs)
    && value.pair?.length === 2
    && value.twoOfOne?.length === 2
    && value.threeOfOne?.length === 3
    && value.five?.length === 5
    && value.threeDrawPicks?.length === 3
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
