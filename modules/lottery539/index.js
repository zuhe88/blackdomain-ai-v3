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
      card("🔥 AI今日預測", "近期連開、聯開與歷史選號", "AI今日預測"),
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

function predictionPanel(analysis) {
  const patternText = { size: "xs", color: COLORS.muted, wrap: true };
  const streaks = analysis.streaks.map(item => item.number + "（連 " + item.streak + " 期）").join("、");
  const jointPairs = analysis.jointPairs.map(item => item.numbers.join("＋") + "（同開 " + item.count + " 期）").join("、");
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
      numberPanel("推薦 5 碼", analysis.five.join("  "), "歷史頻率搭配近期連開"),
      numberPanel("三期內可用", analysis.threeDrawPicks.join("  "), analysis.threeDrawDates.join("、")),
      text("近 5 期連開", { size: "xs", weight: "bold", color: COLORS.gold }),
      text((analysis.recentDrawCount < 5 ? "近 5 期有 " + analysis.recentDrawCount + " 期資料｜" : "")
        + (streaks || "未見號碼連續開出"), patternText),
      ...(jointPairs ? [
        text("近 5 期聯開", { size: "xs", weight: "bold", color: COLORS.gold }),
        text(jointPairs, patternText),
      ] : []),
      text("歷史樣本", { size: "xs", weight: "bold", color: COLORS.gold }),
      text(analysis.historyCount < 20
        ? "只有 " + analysis.historyCount + " 期有效資料，至少需要 20 期。"
        : "採用近 " + analysis.historyCount + " 期，分別依各區命中條件排名。", patternText),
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
  return bubble({
    altText: "539AI",
    title,
    subtitle: "BLACKDOMAIN 539 AI",
    quickReply: lotteryQuickReply(),
    footer: "BLACKDOMAIN 539 AI",
    contents: [
      predictionPanel(analysis),
      ...analysis.recentHistory.map(recentDrawPanel),
      text(`最後更新 ${analysis.updatedAt}`, { size: "xxs", color: COLORS.muted, align: "center" }),
      note("歷史訊號供參考。每期獨立開獎。"),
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
