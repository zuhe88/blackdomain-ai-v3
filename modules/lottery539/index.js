const { reply, quickReply } = require("../../services/line");
const { updateSession } = require("../../utils/sessionStore");
const { bubble, card, note, text, COLORS } = require("../../ui/flex/premium");
const { buildAnalysis, formatDate, targetDate } = require("./service");

const COMMANDS = ["539", "539AI", "今彩539", "🎯 539AI", "AI今日預測", "重新分析"];

function is539Command(text) {
  return COMMANDS.includes(String(text || "").trim());
}

function lotteryQuickReply() {
  return quickReply([
    { label: "重新分析", text: "重新分析" },
    { label: "返回首頁", text: "首頁" },
  ]);
}

function menuQuickReply() {
  return quickReply([
    { label: "AI今日預測", text: "AI今日預測" },
    { label: "返回首頁", text: "首頁" },
  ]);
}

function menuFlex() {
  return bubble({
    altText: "539AI",
    title: "539AI",
    subtitle: "BLACKDOMAIN 539 AI",
    quickReply: menuQuickReply(),
    footer: "BLACKDOMAIN 539 AI",
    contents: [
      card("🔥 AI今日預測", "依歷史開獎整理 2 星組合與座車單號", "AI今日預測"),
      card("🏠 返回首頁", "回到 BLACKDOMAIN AI 首頁", "首頁"),
    ],
  });
}

function predictionPanel(analysis, hasHistory) {
  return {
    type: "box",
    layout: "vertical",
    spacing: "md",
    paddingAll: "18px",
    backgroundColor: "#1B1F26",
    cornerRadius: "20px",
    borderColor: "#75674F",
    borderWidth: "1px",
    contents: [
      {
        type: "box",
        layout: "horizontal",
        alignItems: "center",
        contents: [
          text("預測日期", { size: "sm", weight: "bold", color: COLORS.gold, flex: 1, wrap: false }),
          {
            type: "box",
            layout: "vertical",
            flex: 0,
            paddingStart: "10px",
            paddingEnd: "10px",
            paddingTop: "5px",
            paddingBottom: "5px",
            backgroundColor: "#292722",
            cornerRadius: "12px",
            contents: [text(analysis.date, { size: "xxs", color: COLORS.blueSoft, wrap: false })],
          },
        ],
      },
      text("推薦 2 星號碼", { size: "sm", weight: "bold", color: COLORS.gold, align: "center" }),
      text(hasHistory ? analysis.pair.join("  ") : "資料不足", {
        size: hasHistory ? "xxl" : "xl",
        weight: "bold",
        color: COLORS.white,
        align: "center",
        adjustMode: "shrink-to-fit",
        wrap: false,
      }),
      text("座車單號", { size: "sm", weight: "bold", color: COLORS.gold, align: "center" }),
      text(hasHistory ? analysis.single : "資料不足", { size: "xxl", weight: "bold", color: COLORS.white, align: "center" }),
      text("歷史統計", { size: "xs", weight: "bold", color: COLORS.gold }),
      text(hasHistory
        ? "近 " + analysis.historyCount + " 期｜2 星同開 " + analysis.pairCount + " 期｜單號開出 " + analysis.singleCount + " 期"
        : "有效歷史開獎需至少 20 期，目前 " + analysis.historyCount + " 期。", {
        size: "xxs",
        color: COLORS.muted,
        align: "center",
      }),
    ],
  };
}

function recentDrawPanel(record, index) {
  if (!record) return null;
  return {
    type: "box",
    layout: "vertical",
    spacing: "sm",
    paddingAll: "14px",
    backgroundColor: "#171B21",
    cornerRadius: "18px",
    borderColor: "#30353E",
    borderWidth: "1px",
    contents: [
      {
        type: "box",
        layout: "horizontal",
        contents: [
          text("近期開獎 " + (index + 1), { size: "xs", weight: "bold", color: COLORS.gold, flex: 1, wrap: false }),
          text(record.date, { size: "xxs", color: COLORS.muted, align: "end", flex: 1, wrap: false }),
        ],
      },
      text(record.numbers.join("  ·  "), {
        size: "md",
        weight: "bold",
        color: COLORS.gray,
        align: "center",
        adjustMode: "shrink-to-fit",
        wrap: false,
      }),
    ],
  };
}

function analysisFlex(title, analysis) {
  const hasHistory = analysis.source !== "missing-history";
  return bubble({
    altText: "539AI",
    title,
    subtitle: "BLACKDOMAIN 539 AI",
    quickReply: lotteryQuickReply(),
    footer: "BLACKDOMAIN 539 AI",
    contents: [
      predictionPanel(analysis, hasHistory),
      ...analysis.recentHistory.map(recentDrawPanel),
      text(`最後更新 ${analysis.updatedAt}`, { size: "xxs", color: COLORS.muted, align: "center" }),
      note("歷史出現次數僅供參考。每期獨立開獎。"),
    ],
  });
}

async function handle539Message(event) {
  const text = event.message.text.trim();
  const userId = event.source.userId || "";

  if (["539", "539AI", "今彩539", "🎯 539AI"].includes(text)) {
    updateSession("539", userId, {
      currentPage: "539AI",
      date: formatDate(targetDate()),
      lastUpdated: Date.now(),
    });
    return reply(event.replyToken, menuFlex());
  }

  const analysis = await buildAnalysis();
  updateSession("539", userId, {
    currentPage: "AI今日預測",
    date: analysis.date,
    pair: analysis.pair,
    single: analysis.single,
    lastUpdated: Date.now(),
  });
  return reply(event.replyToken, analysisFlex("AI今日預測", analysis));
}

module.exports = {
  is539Command,
  handle539Message,
};
