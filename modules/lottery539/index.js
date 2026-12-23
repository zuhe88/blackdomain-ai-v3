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
      card("🔥 AI今日預測", "孤支、二中一、三中一與 2 星", "AI今日預測"),
      card("🏠 返回首頁", "回到 BLACKDOMAIN AI 首頁", "首頁"),
    ],
  });
}

function numberPanel(label, numbers, hint, featured = false) {
  return {
    type: "box", layout: "vertical", flex: 1, spacing: "xs", paddingAll: "10px",
    cornerRadius: "12px", backgroundColor: featured ? "#30271B" : "#22252D",
    contents: [
      text(label, { size: "sm", weight: "bold", color: COLORS.gold, align: "center" }),
      text(numbers || "資料不足", {
        size: featured ? "3xl" : "xl", weight: "bold", color: COLORS.white,
        align: "center", adjustMode: "shrink-to-fit", wrap: false,
      }),
      text(hint, { size: "xxs", color: COLORS.muted, align: "center" }),
    ],
  };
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
      numberPanel("孤支", analysis.single, "單號", true),
      {
        type: "box", layout: "horizontal", spacing: "sm",
        contents: [
          numberPanel("二中一", analysis.twoOfOne.join("  "), "預測其中剛好開出一碼"),
          numberPanel("三中一", analysis.threeOfOne.join("  "), "預測其中剛好開出一碼"),
        ],
      },
      numberPanel("推薦 2 星號碼", analysis.pair.join("  "), "兩碼同時開出"),
      text("歷史統計", { size: "xs", weight: "bold", color: COLORS.gold }),
      text(hasHistory
        ? "近 " + analysis.historyCount + " 期｜孤支 " + analysis.singleCount + " 期｜二中一 " + analysis.twoOfOneCount
          + " 期｜三中一 " + analysis.threeOfOneCount + " 期｜2 星同開 " + analysis.pairCount + " 期"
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
    twoOfOne: analysis.twoOfOne,
    threeOfOne: analysis.threeOfOne,
    lastUpdated: Date.now(),
  });
  return reply(event.replyToken, analysisFlex("AI今日預測", analysis));
}

module.exports = {
  is539Command,
  handle539Message,
};
