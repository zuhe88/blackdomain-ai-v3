const { RESULTS, MODES, DG_ROOMS, MT_ROOMS, AB_ROOMS } = require("./constants");

function normalizeRoom(platform, room) {
  if (!room) return null;
  const value = String(room).trim().toUpperCase().replace(/\s+/g, "");

  if (platform === "DG") {
    const match = value.match(/^(EB|S)-?(\d{1,2})$/);
    if (match) return match[1] + match[2].padStart(2, "0");
    return value;
  }

  if (platform === "MT") {
    const match = value.match(/^B?(\d{1,2})(A)?$/);
    if (match) return `B${match[1].padStart(2, "0")}${match[2] || ""}`;
  }

  return value;
}

function validateRoom(platform, room) {
  if (platform === "DG") return DG_ROOMS.includes(room) || /^EB(?!00)\d{2}$/.test(room);
  if (platform === "MT") return MT_ROOMS.includes(room);
  if (platform === "歐博") return AB_ROOMS.includes(room);
  if (platform === "T9") return /^[1-9]\d{0,7}$/.test(room);
  return false;
}

function parseMoney(value) {
  if (value === undefined || value === null) return null;
  const raw = String(value).replace(/,/g, "").trim();
  if (!/^\d+$/.test(raw)) return null;
  const money = parseInt(raw, 10);
  return Number.isInteger(money) && money > 0 ? money : null;
}

function validateMaxBet(capital, maxBet) {
  return maxBet > 0 && maxBet <= capital;
}

function isResult(value) {
  return RESULTS.includes(String(value || "").trim());
}

function isMode(value) {
  return MODES.includes(String(value || "").trim());
}

function isCancel(value) {
  return ["返回首頁", "首頁", "主選單", "選單", "取消", "退出"].includes(String(value || "").trim());
}

module.exports = {
  normalizeRoom,
  validateRoom,
  parseMoney,
  validateMaxBet,
  isResult,
  isMode,
  isCancel,
};
