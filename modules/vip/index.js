const { lineClient, pushLine, pushLineStrict, quickReply, reply } = require("../../services/line");
const { adminLineUserIds, isAdminLineUserId } = require("../../config/admin");
const { getSession, updateSession } = require("../../utils/sessionStore");
const { bubble, button, infoLine, metric, note, text, uriButton } = require("../../ui/flex/premium");
const { COMMANDS, ADMIN_COMMANDS, STATUSES } = require("./constants");
const { validateAccount3A } = require("./validator");
const electronic = require("../electronic");
const {
  areAllElectronicGamesEnabled,
  setAllElectronicGamesEnabled,
} = require("../electronic/availability");
const {
  STATUS,
  findVipUserByLineUserId,
  findVipUserBy3AAccount,
  findActiveRequestByLineUserId,
  findActiveRequestBy3AAccount,
  submitVipRequest,
  approveVip,
  extendVip,
  reduceVip,
  cancelVip,
  listPendingRequests,
  listVipUsers,
  logAiUsage,
  getGlobalAiAccessState,
  setGlobalAiAccess,
  normalizeAccount3A,
} = require("./repository");

const AI_FEATURES = "百家樂AI / ATG AI / 彩票AI / 體育AI";
const { isLineWebsiteOnlyMode, setLineWebsiteOnlyMode } = require("../../config/lineWebsiteMode");
const { changeVipBinding } = require("./bindingAdmin");
const lineTransfer = require("./lineTransfer");

function parseBindCommand(value) {
  const match = String(value || "").trim().match(/^綁定(?:\s*3A(?=$|[\s:：]))?[\s:：]*(.*)$/i);
  return match ? { account: match[1].trim() } : null;
}

function isVipCommand(text) {
  const value = String(text || "").trim();
  return (
    COMMANDS.includes(value) ||
    Boolean(parseBindCommand(value)) ||
    value === "申請轉移LINE" || value.startsWith("申請轉移LINE ") ||
    ADMIN_COMMANDS.some((cmd) => value === cmd || value.startsWith(`${cmd} `))
  );
}

function hasActiveVipSession(userId) {
  const session = getSession("vip", userId) || {};
  return Boolean(session.binding3A);
}

function vipQuickReply(isAdmin = false) {
  const items = [
    { label: "刷新VIP", text: "VIP" },
    { label: "綁定3A", text: "綁定" },
    { label: "更換LINE", text: "申請轉移LINE" },
    { label: "返回首頁", text: "首頁" },
  ];
  if (isAdmin) items.unshift({ label: "管理指令", text: "管理指令" });
  return quickReply(items);
}

function adminQuickReply() {
  return quickReply([
    { label: "開啟LINE預測", text: "開啟LINE預測" },
    { label: "僅用網站", text: "僅用網站" },
    { label: "查詢預測模式", text: "查詢預測模式" },
    { label: "全部開放", text: "全部開放權限" },
    { label: "恢復權限", text: "恢復原權限" },
    { label: "開放電子", text: "開放全部電子遊戲" },
    { label: "僅賽特2", text: "僅開放賽特2" },
    { label: "產生體驗序號", text: "產生體驗序號" },
    { label: "待審核", text: "待審核" },
    { label: "會員列表", text: "會員列表" },
    { label: "VIP中心", text: "VIP" },
  ]);
}

async function getLineName(userId) {
  try {
    if (!userId || !lineClient.getProfile) return "未取得";
    const profile = await lineClient.getProfile(userId);
    return profile?.displayName || "未取得";
  } catch (error) {
    return "未取得";
  }
}

function formatDate(value, permanent = false) {
  if (!value) return permanent ? "永久" : "—";
  return new Date(value).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });
}

function formatDateTime(value, permanent = false) {
  if (!value) return permanent ? "永久" : "—";
  return new Date(value)
    .toLocaleString("zh-TW", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(/-/g, "/");
}

function daysLeft(value, permanent = false) {
  if (!value) return permanent ? "永久" : "—";
  const diff = new Date(value).getTime() - Date.now();
  return String(Math.max(0, Math.ceil(diff / 86400000)));
}

function remainingTimeText(value, permanent = false) {
  if (!value) return permanent ? "永久" : "—";
  const diff = Math.max(0, new Date(value).getTime() - Date.now());
  if (diff < 86400000) return `${Math.ceil(diff / 60000)}分鐘`;
  return `${Math.ceil(diff / 86400000)}天`;
}

function parseVipDuration(value, defaultDays = 30) {
  const raw = String(value ?? defaultDays).trim().toLowerCase();
  if (raw === "永久") return { ok: true, permanent: true, amount: 0, unit: "permanent", label: "永久" };
  const match = raw.match(/^(\d+)(分鐘|分|m|天|日|d)?$/i);
  if (!match) return { ok: false, error: "時間格式不正確，請輸入例如 30分鐘、7天或永久。" };
  const amount = Number(match[1]);
  const suffix = String(match[2] || "天").toLowerCase();
  const unit = ["分鐘", "分", "m"].includes(suffix) ? "minutes" : "days";
  if (!Number.isSafeInteger(amount) || amount < 0 || (unit === "minutes" && amount === 0)) {
    return { ok: false, error: "開通分鐘必須大於 0。" };
  }
  return {
    ok: true,
    permanent: false,
    amount,
    unit,
    label: `${amount}${unit === "minutes" ? "分鐘" : "天"}`,
  };
}

async function pushVipUpdateOrError(user, message) {
  if (!user?.lineUserId) {
    return { ok: false, error: "找不到此會員的 LINE User ID，無法推送通知。" };
  }
  try {
    await pushLineStrict(user.lineUserId, message, { requireLineDelivery: true });
    return { ok: true };
  } catch (error) {
    console.error("[VIP push failed]", {
      lineUserId: user.lineUserId,
      account3A: user.account3A,
      error: error?.message || error,
    });
    return {
      ok: false,
      error: "會員資料已更新，但 LINE 通知推送失敗，請確認 line_user_id 是否正確或 LINE Bot 是否有權限推送。",
    };
  }
}

function vipUpdateFlex({ title, status, account3A, daysText, expiresAt, remainText, noteText }) {
  return bubble({
    altText: title,
    title,
    subtitle: "BLACKDOMAIN VIP",
    quickReply: vipQuickReply(false),
    footer: "BLACKDOMAIN VIP",
    contents: [
      metric("會員狀態", status, "黑域AI會員通知"),
      infoLine("3A帳號", account3A || "未綁定"),
      infoLine("異動時間", daysText || "—"),
      infoLine("目前到期", expiresAt || "—"),
      infoLine("剩餘時間", remainText || "—"),
      note(noteText || "請輸入「黑域AI」開始使用。"),
      button("開啟黑域AI", "黑域AI"),
    ],
  });
}

async function notifyVipOpened(user, amount, permanent = false, unit = "days") {
  const numericAmount = Number(amount);
  if (!permanent && (!Number.isFinite(numericAmount) || numericAmount <= 0)) {
    return pushVipUpdateOrError(
      user,
      vipUpdateFlex({
        title: "黑域AI綁定已審核",
        status: "已綁定",
        account3A: user.account3A,
        daysText: "+0天",
        expiresAt: "—",
        remainText: "—",
        noteText: "AI權限尚未開通，請聯絡管理員。",
      })
    );
  }

  return pushVipUpdateOrError(
    user,
    vipUpdateFlex({
      title: "黑域AI會員已更新",
      status: "已開通",
      account3A: user.account3A,
      daysText: permanent ? "永久" : `+${amount}${unit === "minutes" ? "分鐘" : "天"}`,
      expiresAt: formatDateTime(user.expiresAt, permanent),
      remainText: remainingTimeText(user.expiresAt, permanent),
      noteText: "請輸入「黑域AI」開始使用。",
    })
  );
}

async function notifyVipReduced(user, days) {
  return pushVipUpdateOrError(
    user,
    vipUpdateFlex({
      title: "黑域AI會員天數已調整",
      status: "已調整",
      account3A: user.account3A,
      daysText: `-${days}天`,
      expiresAt: formatDateTime(user.expiresAt),
      remainText: `${daysLeft(user.expiresAt)}天`,
      noteText: "會員期限已同步更新。",
    })
  );
}

async function notifyVipCancelled(user) {
  return pushVipUpdateOrError(
    user,
    vipUpdateFlex({
      title: "黑域AI會員權限已關閉",
      status: "已關閉",
      account3A: user.account3A,
      daysText: "—",
      expiresAt: "—",
      remainText: "—",
      noteText: "如需重新開通，請聯絡管理員。",
    })
  );
}

function vipStatusText(user) {
  if (!user?.account3A) return STATUSES.UNBOUND;
  if (user.vipStatus === STATUS.CANCELLED) return STATUSES.CANCELLED;
  if (user.vipStatus === STATUS.APPROVED && user.expiresAt && new Date(user.expiresAt).getTime() <= Date.now()) return STATUSES.EXPIRED;
  if (user.vipStatus === STATUS.APPROVED) return STATUSES.ACTIVE;
  return STATUSES.PENDING;
}

function hasAiPermission(user) {
  if (!user?.account3A) return false;
  if (user.isAdmin) return true;
  if (user.vipStatus !== STATUS.APPROVED) return false;
  if (user.aiPermission !== true) return false;
  if (!user.expiresAt) return true;
  return new Date(user.expiresAt).getTime() > Date.now();
}

async function checkVipAccess(userId) {
  if (String(userId || "").startsWith("webmember_")) return require("../../services/webMembers").access(userId);
  if (isAdminLineUserId(userId)) return { allowed: true, isAdmin: true, user: null };
  if (await lineTransfer.isLineRevoked(userId)) return { allowed: false, isAdmin: false, user: null, transferred: true };
  const [user, globalAccess] = await Promise.all([
    findVipUserByLineUserId(userId, { strict: true }),
    getGlobalAiAccessState({ strict: true }),
  ]);
  return {
    allowed: globalAccess.enabled || hasAiPermission(user),
    isAdmin: false,
    globalAccess: globalAccess.enabled,
    user,
  };
}

function simpleFlex({ title, subtitle = "BLACKDOMAIN VIP", rows = [], quickReply: qr = vipQuickReply(false), footer = "BLACKDOMAIN VIP" }) {
  return bubble({
    altText: title,
    title,
    subtitle,
    quickReply: qr,
    footer,
    contents: rows.map(([label, value]) => infoLine(label, value)),
  });
}

function accessDeniedFlex() {
  return bubble({
    altText: "需要開通權限",
    title: "需要開通權限",
    subtitle: "BLACKDOMAIN AI",
    footer: "BLACKDOMAIN AI",
    contents: [
      metric("開通權限", "請聯絡管理員", "LINE：@893jrweh"),
      uriButton("聯絡管理員", "https://line.me/ti/p/@893jrweh"),
    ],
  });
}

function bindPromptFlex() {
  return bubble({
    altText: "綁定3A帳號",
    title: "綁定3A帳號",
    subtitle: "BLACKDOMAIN VIP",
    quickReply: quickReply([{ label: "取消", text: "取消" }]),
    footer: "BLACKDOMAIN VIP",
    contents: [
      metric("請輸入", "您的3A帳號", "範例：abc123"),
      note("LINE User ID 只作為身分識別，不會顯示為會員ID。"),
    ],
  });
}

function invalidAccountFlex(error) {
  return bubble({
    altText: "3A帳號格式不正確",
    title: "帳號格式不正確",
    subtitle: "BLACKDOMAIN VIP",
    quickReply: quickReply([{ label: "取消", text: "取消" }]),
    footer: "BLACKDOMAIN VIP",
    contents: [
      metric("正確格式", "半形英文與數字", "可使用純英文、純數字或英文加數字"),
      infoLine("範例", "abc123"),
      note(error),
    ],
  });
}

function bindSuccessFlex(account3A) {
  return bubble({
    altText: "已收到綁定申請",
    title: "已收到綁定申請",
    subtitle: "BLACKDOMAIN VIP",
    quickReply: vipQuickReply(false),
    footer: "BLACKDOMAIN VIP",
    contents: [
      metric("3A帳號", account3A, "狀態：待審核"),
      infoLine("申請結果", "已收到您的3A帳號綁定申請。"),
      infoLine("下一步", "請等待管理員審核。"),
      button("查看VIP中心", "VIP"),
    ],
  });
}

function alreadyBoundFlex(account3A) {
  return simpleFlex({
    title: "已綁定3A帳號",
    rows: [
      ["狀態", "您已綁定 3A帳號"],
      ["3A帳號", account3A || "未取得"],
      ["提醒", "如需更換帳號，請聯繫管理員。"],
    ],
  });
}

function pendingBindFlex(account3A) {
  return simpleFlex({
    title: "綁定申請待審核",
    rows: [
      ["狀態", "您已有綁定申請待審核。"],
      ["3A帳號", account3A || "未取得"],
      ["提醒", "請等待管理員審核。"],
    ],
  });
}

function accountTakenFlex() {
  return simpleFlex({
    title: "3A帳號無法申請",
    rows: [["提醒", "此 3A帳號已被綁定或申請中，請聯繫管理員確認。"], ["更換LINE", "同一3A帳號換LINE，請用新LINE私訊：申請轉移LINE 3A帳號"]],
  });
}

function clipboardButton(label, clipboardText) {
  return {
    type: "box",
    layout: "vertical",
    margin: "sm",
    paddingAll: "12px",
    backgroundColor: "#20252D",
    cornerRadius: "18px",
    borderColor: "#DEC398",
    borderWidth: "1px",
    action: { type: "clipboard", label, clipboardText },
    contents: [text(label, { size: "sm", weight: "bold", color: "#FFFFFF", align: "center" })],
  };
}

async function notifyAdminsBind({ lineUserId, lineName, account3A }) {
  const message = bubble({
    altText: "新的綁定申請",
    title: "新的綁定申請",
    subtitle: "BLACKDOMAIN ADMIN",
    footer: "BLACKDOMAIN VIP ADMIN",
    quickReply: adminQuickReply(),
    contents: [
      infoLine("LINE名稱", lineName || "未取得"),
      infoLine("LINE User ID", lineUserId),
      infoLine("3A帳號", account3A),
      infoLine("狀態", "待審核"),
      clipboardButton("複製綁定格式", `綁定 ${account3A}`),
    ],
  });
  await Promise.all(adminLineUserIds().map((adminId) => pushLine(adminId, message, { requireLineDelivery: true })));
}

function vipCenterFlex(user, isAdmin = false, globalAccessEnabled = false) {
  if (String(user?.lineUserId || "").startsWith("webmember_")) {
    return bubble({
      altText: "網站會員權限", title: "網站會員權限", subtitle: "BLACKDOMAIN OFA",
      quickReply: quickReply([{ label: "刷新權限", text: "VIP" }, { label: "返回首頁", text: "首頁" }]),
      contents: [
        metric("VIP狀態", vipStatusText(user), "OFA 網站會員"),
        infoLine("會員類型", "OFA 網站會員"),
        infoLine("OFA帳號", user.account3A),
        infoLine("AI權限", hasAiPermission(user) ? AI_FEATURES : "尚未開通"),
        infoLine("到期時間", formatDateTime(user.expiresAt)),
        infoLine("剩餘時間", remainingTimeText(user.expiresAt)),
        infoLine("最後更新時間", new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })),
        note("延長期限或重設 AI 專用密碼，請聯絡提供服務的管理員。"),
        button("返回首頁", "首頁"),
      ],
    });
  }
  if (isAdmin) {
    return bubble({
      altText: "VIP中心",
      title: "VIP中心",
      subtitle: "BLACKDOMAIN VIP",
      quickReply: vipQuickReply(true),
      footer: "BLACKDOMAIN VIP",
      contents: [
        metric("VIP狀態", "管理員", "永久VIP"),
        infoLine("LINE名稱", user?.lineName || "未取得"),
        infoLine("3A帳號", "管理員"),
        infoLine("AI權限", "無限制"),
        infoLine("到期時間", "永久"),
        infoLine("剩餘時間", "永久"),
        infoLine("最後更新時間", new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })),
        button("管理指令", "管理指令"),
      ],
    });
  }

  if (globalAccessEnabled) {
    return bubble({
      altText: "免費權限",
      title: "免費權限",
      subtitle: "BLACKDOMAIN AI",
      quickReply: vipQuickReply(false),
      footer: "BLACKDOMAIN FREE ACCESS",
      contents: [
        metric("權限狀態", "免費權限", "管理員已臨時開放全部 AI"),
        infoLine("LINE名稱", user.lineName || "未取得"),
        infoLine("3A帳號", user.account3A || "未綁定"),
        infoLine("AI權限", AI_FEATURES),
        infoLine("有效期間", "全線開放期間"),
        infoLine("原會員權限", "完整保留，恢復後自動套用"),
        button("返回首頁", "首頁"),
      ],
    });
  }

  const status = vipStatusText(user);
  const permission = hasAiPermission(user) ? AI_FEATURES : user.account3A ? "尚未開通" : "尚未綁定3A帳號";
  const isPermanentVip = user.account3A && user.vipStatus === STATUS.APPROVED && user.aiPermission === true && !user.expiresAt;

  return bubble({
    altText: "VIP中心",
    title: "VIP中心",
    subtitle: "BLACKDOMAIN VIP",
    quickReply: vipQuickReply(false),
    footer: "BLACKDOMAIN VIP",
    contents: [
      metric("VIP狀態", status, "3A帳號綁定與AI權限"),
      infoLine("LINE名稱", user.lineName || "未取得"),
      infoLine("3A帳號", user.account3A || "未綁定"),
      infoLine("AI權限", permission),
      infoLine("到期時間", formatDateTime(user.expiresAt, isPermanentVip)),
      infoLine("剩餘時間", remainingTimeText(user.expiresAt, isPermanentVip)),
      infoLine("最後更新時間", new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false })),
      button("綁定3A帳號", "綁定"),
      button("聯繫管理員", "聯繫管理員", "secondary"),
    ],
  });
}

function adminHelpFlex(globalAccessEnabled = false, electronicAllEnabled = areAllElectronicGamesEnabled()) {
  return bubble({
    altText: "管理員功能",
    title: "管理員功能",
    subtitle: "BLACKDOMAIN ADMIN",
    quickReply: adminQuickReply(),
    footer: "BLACKDOMAIN VIP ADMIN",
    contents: [
      infoLine("全線權限", globalAccessEnabled ? "臨時開放中" : "依會員原設定"),
      infoLine("預測模式", isLineWebsiteOnlyMode() ? "僅用網站" : "LINE 與網站皆可使用"),
      infoLine("LINE額度用完", "點選「僅用網站」暫停 LINE 預測與推播，網站持續開放"),
      button("開啟LINE預測", "開啟LINE預測"),
      button("僅用網站", "僅用網站", "secondary"),
      infoLine("全部開放權限", "所有使用者暫時可使用全部 AI"),
      infoLine("恢復原權限", "回到每位會員原本的權限狀態"),
      infoLine("電子遊戲", electronicAllEnabled ? "全部遊戲開放中" : "目前僅開放戰神賽特2"),
      infoLine("開放全部電子遊戲", "開啟賽特1、賽特2、古神巴風特、虎小妹、赤三國"),
      infoLine("僅開放賽特2", "關閉其他電子遊戲並取消相關等待"),
      infoLine("待審核", "列出所有 pending"),
      infoLine("查會員", "查會員 abc123"),
      infoLine("產生體驗序號", "在官方 LINE 私訊產生一次性序號，兌換後可體驗 10 分鐘"),
      infoLine("OFA網站會員", "傳送「網站會員」或「OFA會員」取得獨立會員管理入口"),
      infoLine("開通", "開通 abc123 30分鐘 / 7天 / 永久"),
      infoLine("取消VIP", "取消VIP abc123"),
      infoLine("延長VIP", "延長VIP abc123 30分鐘 / 7天"),
      infoLine("扣天數", "扣天數 abc123 10"),
      infoLine("永久VIP", "永久VIP abc123"),
      infoLine("會員列表", "列出所有會員"),
      infoLine("解除綁定", "解除綁定 舊帳號（移除原權限，可重新申請）"),
      infoLine("更換綁定", "更換綁定 舊帳號 新帳號（保留權限與到期日）"),
      infoLine("換LINE", "新LINE輸入：申請轉移LINE 3A帳號；管理員輸入：待轉移LINE"),
      infoLine("審核轉移", "查轉移LINE 申請編號；核對本人後：核准轉移LINE 申請編號 3A帳號"),
      infoLine("拒絕轉移", "拒絕轉移LINE 申請編號 3A帳號"),
      infoLine("更新房間數據", "強制重掃電子房間與統計"),
      button("全部開放權限", "全部開放權限"),
      button("恢復原權限", "恢復原權限", "secondary"),
      button("開放全部電子遊戲", "開放全部電子遊戲"),
      button("僅開放賽特2", "僅開放賽特2", "secondary"),
    ],
  });
}

function adminResultFlex(title, rows, success = true) {
  return bubble({
    altText: title,
    title,
    subtitle: "BLACKDOMAIN VIP ADMIN",
    quickReply: adminQuickReply(),
    footer: "BLACKDOMAIN VIP ADMIN",
    contents: [
      metric("處理結果", success ? "完成" : "未完成", success ? "管理員操作完成" : "請確認資料"),
      ...rows.map(([label, value]) => infoLine(label, value)),
      button("管理指令", "管理指令", "secondary"),
    ],
  });
}

function memberRows(members) {
  if (!members.length) return [["資料", "目前沒有資料"]];
  return members.slice(0, 10).map((member, index) => [
    `#${index + 1}`,
    `${member.account3A || "未綁定"} / ${vipStatusText(member)} / ${member.lineName || "未取得"}`,
  ]);
}

async function handleAdminCommand(event) {
  const userId = event.source.userId || "";
  const text = event.message.text.trim();
  if (!isAdminLineUserId(userId)) {
    return reply(event.replyToken, adminResultFlex("權限不足", [["狀態", "無權限使用此功能。"]], false));
  }

  if (text === "網站會員" || text === "OFA會員") {
    const base = String(process.env.PUBLIC_SITE_URL || "https://blackdomain-ai-v3-production.up.railway.app").replace(/\/$/, "");
    return reply(event.replyToken, bubble({
      altText: "OFA網站會員管理", title: "OFA網站會員管理", subtitle: "BLACKDOMAIN ADMIN",
      contents: [
        note("請先在同一個瀏覽器完成管理員網站登入，再開啟管理後台。"),
        infoLine("LINE 直接開通", "私訊「新增網站會員 member123 7天」，系統產生 AI 專用密碼。"),
        infoLine("網站開通", "輸入網站帳號、AI 專用密碼和開通時間後儲存。"),
        infoLine("延長／停用", "填相同 OFA 帳號，更新期限或狀態；密碼留空保留原密碼。"),
        infoLine("重設密碼", "填相同 OFA 帳號與新的 AI 專用密碼，儲存後請會員重新登入。"),
        uriButton("開啟會員管理", `${base}/portal/admin/web-members`),
        uriButton("網站會員登入網址", `${base}/portal/member-login`),
      ],
    }));
  }

  if (text === "管理指令" || text === "管理員指令") {
    const state = await getGlobalAiAccessState({ force: true });
    return reply(event.replyToken, adminHelpFlex(state.enabled, areAllElectronicGamesEnabled()));
  }

  const bindingParts = text.split(/\s+/).filter(Boolean);
  if (["待轉移LINE", "查轉移LINE", "核准轉移LINE", "拒絕轉移LINE"].includes(bindingParts[0])) {
    const command = bindingParts[0];
    const reviewing = command === "核准轉移LINE" || command === "拒絕轉移LINE";
    const expected = reviewing ? 3 : command === "查轉移LINE" ? 2 : 1;
    if (bindingParts.length !== expected) return reply(event.replyToken, adminResultFlex("指令格式", [["用法", reviewing ? `${command} 申請編號 3A帳號` : `${command}${expected === 2 ? " 申請編號" : ""}`]], false));
    if (!reviewing) {
      const result = await lineTransfer.listTransfers(userId, bindingParts[1]);
      const rows = result.ok ? result.rows.flatMap(r => [
        ["申請編號", r.id], ["3A／狀態", `${r.three_a_account}／${r.status}`],
        ["原LINE", `${r.old_line_name || "未取得"} (${r.old_line_user_id})`],
        ["新LINE", `${r.new_line_name || "未取得"} (${r.new_line_user_id})`],
      ]) : [["原因", result.error]];
      rows.push(["提醒", "請先核對原會員本人與新LINE；僅知道3A帳號不代表本人。核准會保留原到期日並停用舊LINE。"]);
      return reply(event.replyToken, adminResultFlex(command, rows, result.ok));
    }
    const result = await lineTransfer.reviewTransfer(bindingParts[1], bindingParts[2], userId, command === "核准轉移LINE");
    let cleanupFailed = false;
    if (result.ok && result.status === "approved") {
      const ids = [result.oldLineUserId, result.newLineUserId];
      const cleanup = await Promise.allSettled(ids.map(async id => {
        require("../../services/webChannel").disconnectUser(id);
        require("../../utils/sessionStore").clearUser(id);
        await Promise.all([
          Promise.resolve().then(() => electronic.resetElectronicSession(id)),
          Promise.resolve().then(() => require("../baccarat").resetBaccaratSession(id)),
          Promise.resolve().then(() => require("../mb").resetMbSession(id)),
        ]);
      }));
      cleanupFailed = cleanup.some(r => r.status === "rejected");
    }
    return reply(event.replyToken, adminResultFlex(command, [["處理結果", result.ok ? (result.status === "approved" ? "已轉移，原3A帳號、權限及到期日保留。請新LINE輸入VIP確認，再重新登入網站。" : "已拒絕，原權限未變更。") : result.error], ...(cleanupFailed ? [["提醒", "舊LINE已停用，部分分析狀態清理失敗，請返回首頁再進入。"]] : [])], result.ok));
  }
  if (["解除綁定", "更換綁定"].includes(bindingParts[0])) {
    const unlink = bindingParts[0] === "解除綁定";
    if (bindingParts.length !== (unlink ? 2 : 3)) {
      return reply(event.replyToken, adminResultFlex("指令格式", [["用法", unlink ? "解除綁定 舊帳號" : "更換綁定 舊帳號 新帳號"]], false));
    }
    const result = await changeVipBinding(bindingParts[1], unlink ? null : bindingParts[2], userId);
    let cleanupFailed = false;
    if (result.ok) {
      require("../../utils/sessionStore").clearUser(result.lineUserId);
      const cleanup = await Promise.allSettled([
        Promise.resolve().then(() => electronic.resetElectronicSession(result.lineUserId)),
        Promise.resolve().then(() => require("../baccarat").resetBaccaratSession(result.lineUserId)),
        Promise.resolve().then(() => require("../mb").resetMbSession(result.lineUserId)),
      ]);
      cleanupFailed = cleanup.some((outcome) => outcome.status === "rejected");
    }
    return reply(event.replyToken, adminResultFlex(bindingParts[0], [
      ["原帳號", bindingParts[1]],
      ...(!unlink ? [["新帳號", bindingParts[2]]] : []),
      ...(cleanupFailed ? [["提醒", "綁定已更新，但部分分析狀態清理失敗，請會員返回首頁。"]] : []),
      ["處理結果", result.ok
        ? (unlink ? "已解除綁定並移除原會員權限。會員可輸入「綁定」重新申請。" : "已更換綁定，原會員權限與到期日保留，請重新進入分析。")
        : result.error],
    ], result.ok));
  }

  if (["開啟LINE預測", "僅用網站", "查詢預測模式"].includes(text)) {
    const result = text === "查詢預測模式"
      ? { ok: true }
      : await setLineWebsiteOnlyMode(text === "僅用網站", userId);
    return reply(event.replyToken, adminResultFlex(text, [
      ["預測模式", isLineWebsiteOnlyMode() ? "僅用網站" : "LINE 與網站皆可使用"],
      ["網站版", "持續開放"],
      ["處理結果", result.ok ? (text === "查詢預測模式" ? "目前模式" : "已更新並永久保存") : result.error],
    ], result.ok));
  }

  if (text === "開放全部電子遊戲" || text === "僅開放賽特2") {
    const enabled = text === "開放全部電子遊戲";
    const result = await setAllElectronicGamesEnabled(enabled, userId);
    if (result.ok) electronic.enforceGameAvailability();
    return reply(event.replyToken, adminResultFlex(text, [
      ["電子遊戲狀態", result.ok ? (enabled ? "全部開放" : "僅開放戰神賽特2") : "設定失敗"],
      ["已套用遊戲", enabled ? "賽特1、賽特2、古神巴風特、虎小妹、赤三國" : "戰神賽特2"],
      ["處理結果", result.ok ? (result.changed ? "已更新並永久保存" : "目前已是此設定") : result.error || "設定失敗"],
    ], result.ok));
  }

  if (text === "全部開放權限" || text === "恢復原權限") {
    const enabled = text === "全部開放權限";
    const result = await setGlobalAiAccess(enabled, userId);
    const stateText = enabled ? "所有使用者已可使用全部 AI" : "已恢復每位會員原本的權限";
    return reply(event.replyToken, adminResultFlex(text, [
      ["全線狀態", result.ok ? (enabled ? "臨時開放中" : "已恢復原設定") : "設定失敗"],
      ["會員資料", "個別 VIP、到期日與權限均未修改"],
      ["結果", result.ok ? (result.changed ? stateText : `目前已是此狀態：${stateText}`) : result.error || "失敗"],
    ], result.ok));
  }

  const [command, rawAccount3A, ...valueParts] = text.split(/\s+/).filter(Boolean);
  const value = valueParts.join("");
  const account3A = normalizeAccount3A(rawAccount3A);
  if (command === "待審核") return reply(event.replyToken, adminResultFlex("待審核", memberRows(await listPendingRequests())));
  if (command === "會員列表") return reply(event.replyToken, adminResultFlex("會員列表", memberRows(await listVipUsers())));
  if (!account3A) {
    const state = await getGlobalAiAccessState({ force: true });
    return reply(event.replyToken, adminHelpFlex(state.enabled, areAllElectronicGamesEnabled()));
  }

  if (command === "查會員") {
    const user = await findVipUserBy3AAccount(account3A);
    return reply(event.replyToken, adminResultFlex("查會員", [
      ["LINE名稱", user.lineName || "未取得"],
      ["3A帳號", user.account3A || account3A],
      ["VIP狀態", vipStatusText(user)],
      ["AI權限", hasAiPermission(user) ? "已開通" : "尚未開通"],
      ["到期", formatDate(user.expiresAt, user.vipStatus === STATUS.APPROVED && !user.expiresAt)],
      ["剩餘時間", remainingTimeText(user.expiresAt, user.vipStatus === STATUS.APPROVED && !user.expiresAt)],
      ["LINE User ID", user.lineUserId || "未綁定"],
    ]));
  }

  if (command === "開通") {
    const duration = parseVipDuration(value, 30);
    if (!duration.ok) {
      return reply(event.replyToken, adminResultFlex("開通VIP", [
        ["3A帳號", account3A],
        ["狀態", duration.error],
      ], false));
    }
    const result = await approveVip({
      account3A,
      days: duration.unit === "days" ? duration.amount : undefined,
      minutes: duration.unit === "minutes" ? duration.amount : undefined,
      permanent: duration.permanent,
      adminLineUserId: userId,
    });
    let notifyResult = { ok: true };
    if (result.ok) notifyResult = await notifyVipOpened(
      result.user,
      duration.amount,
      duration.permanent,
      duration.unit,
    );
    return reply(event.replyToken, adminResultFlex("開通VIP", [
      ["3A帳號", account3A],
      ["開通時間", duration.label],
      ["到期時間", result.ok ? formatDateTime(result.user.expiresAt, duration.permanent) : "—"],
      ["狀態", result.ok && notifyResult.ok ? (duration.amount === 0 && !duration.permanent ? "已審核綁定，AI權限未開通" : "已開通並通知會員") : result.error || notifyResult.error || "失敗"],
    ], result.ok && notifyResult.ok));
  }

  if (command === "永久VIP") {
    const result = await approveVip({ account3A, permanent: true, adminLineUserId: userId });
    let notifyResult = { ok: true };
    if (result.ok) notifyResult = await notifyVipOpened(result.user, "永久", true);
    return reply(event.replyToken, adminResultFlex("永久VIP", [
      ["3A帳號", account3A],
      ["狀態", result.ok && notifyResult.ok ? "已設為永久VIP並通知會員" : result.error || notifyResult.error || "失敗"],
    ], result.ok && notifyResult.ok));
  }

  if (command === "延長VIP") {
    const duration = parseVipDuration(value, 30);
    if (!duration.ok || duration.permanent || duration.amount <= 0) {
      return reply(event.replyToken, adminResultFlex("延長VIP", [
        ["3A帳號", account3A],
        ["狀態", duration.error || "延長時間必須大於 0；永久權限請使用「永久VIP 帳號」。"],
      ], false));
    }
    const result = await extendVip(account3A, duration.amount, userId, duration.unit);
    let notifyResult = { ok: true };
    if (result.ok) notifyResult = await notifyVipOpened(result.user, duration.amount, false, duration.unit);
    return reply(event.replyToken, adminResultFlex("延長VIP", [
      ["3A帳號", account3A],
      ["增加時間", duration.label],
      ["到期時間", result.ok ? formatDateTime(result.user.expiresAt) : "—"],
      ["狀態", result.ok && notifyResult.ok ? "已延長並通知會員" : result.error || notifyResult.error || "失敗"],
    ], result.ok && notifyResult.ok));
  }

  if (command === "扣天數" || command === "減少VIP") {
    const days = parseInt(value || "1", 10);
    const result = await reduceVip(account3A, days, userId);
    let notifyResult = { ok: true };
    if (result.ok) notifyResult = await notifyVipReduced(result.user, days);
    return reply(event.replyToken, adminResultFlex("扣天數", [
      ["3A帳號", account3A],
      ["扣除天數", `${days}天`],
      ["狀態", result.ok && notifyResult.ok ? "已調整並通知會員" : result.error || notifyResult.error || "失敗"],
    ], result.ok && notifyResult.ok));
  }

  if (command === "取消VIP") {
    const result = await cancelVip(account3A, userId);
    let notifyResult = { ok: true };
    if (result.ok) notifyResult = await notifyVipCancelled(result.user);
    return reply(event.replyToken, adminResultFlex("取消VIP", [
      ["3A帳號", account3A],
      ["狀態", result.ok && notifyResult.ok ? "已取消並通知會員" : result.error || notifyResult.error || "失敗"],
    ], result.ok && notifyResult.ok));
  }

  return reply(event.replyToken, adminHelpFlex(false, areAllElectronicGamesEnabled()));
}

async function handleBindCommand(event, account = "") {
  const lineUserId = event.source.userId || "";
  const existingUser = await findVipUserByLineUserId(lineUserId);
  if (existingUser.account3A) {
    updateSession("vip", lineUserId, { binding3A: false, lastUpdated: Date.now() });
    return reply(event.replyToken, alreadyBoundFlex(existingUser.account3A));
  }

  const existingRequest = await findActiveRequestByLineUserId(lineUserId);
  if (existingRequest?.status === STATUS.PENDING) {
    updateSession("vip", lineUserId, { binding3A: false, lastUpdated: Date.now() });
    return reply(event.replyToken, pendingBindFlex(existingRequest.account3A));
  }
  if (existingRequest?.status === STATUS.APPROVED) {
    updateSession("vip", lineUserId, { binding3A: false, lastUpdated: Date.now() });
    return reply(event.replyToken, alreadyBoundFlex(existingRequest.account3A));
  }

  updateSession("vip", lineUserId, { binding3A: true, lastUpdated: Date.now() });
  if (account) return handleBindInput({ ...event, message: { ...event.message, text: account } });
  return reply(event.replyToken, bindPromptFlex());
}

async function handleBindInput(event) {
  const lineUserId = event.source.userId || "";
  const validation = validateAccount3A(event.message.text);
  if (!validation.ok) {
    updateSession("vip", lineUserId, { binding3A: true, lastUpdated: Date.now() });
    return reply(event.replyToken, invalidAccountFlex(validation.error));
  }
  const account3A = validation.value;

  const accountUser = await findVipUserBy3AAccount(account3A);
  if (accountUser.account3A) {
    updateSession("vip", lineUserId, { binding3A: false, lastUpdated: Date.now() });
    return reply(event.replyToken, accountTakenFlex());
  }

  const accountRequest = await findActiveRequestBy3AAccount(account3A);
  if (accountRequest) {
    updateSession("vip", lineUserId, { binding3A: false, lastUpdated: Date.now() });
    return reply(event.replyToken, accountTakenFlex());
  }

  const lineName = await getLineName(lineUserId);
  const result = await submitVipRequest({ lineUserId, lineName, account3A });
  updateSession("vip", lineUserId, { binding3A: false, account3A, vipStatus: STATUS.PENDING, lastUpdated: Date.now() });

  if (!result.ok) {
    if (result.code === "INVALID_ACCOUNT") {
      updateSession("vip", lineUserId, { binding3A: true, lastUpdated: Date.now() });
      return reply(event.replyToken, invalidAccountFlex(result.error));
    }
    if (result.code === "LINE_ALREADY_BOUND") return reply(event.replyToken, alreadyBoundFlex(result.user?.account3A || result.request?.account3A));
    if (result.code === "LINE_PENDING") return reply(event.replyToken, pendingBindFlex(result.request?.account3A));
    if (result.code === "ACCOUNT_TAKEN" || result.code === "DUPLICATE") return reply(event.replyToken, accountTakenFlex());
    return reply(event.replyToken, simpleFlex({ title: "綁定失敗", rows: [["原因", result.error || "系統忙碌中，請稍後再試。"]] }));
  }

  await notifyAdminsBind({ lineUserId, lineName, account3A });
  return reply(event.replyToken, bindSuccessFlex(account3A));
}

async function handleVipMessage(event) {
  const lineUserId = event.source.userId || "";
  const text = event.message.text.trim();
  const session = getSession("vip", lineUserId) || {};

  if (text === "申請轉移LINE" || text.startsWith("申請轉移LINE ")) {
    if (String(event.replyToken || "").startsWith("web:") || event.source.type === "group" || event.source.type === "room") return reply(event.replyToken, simpleFlex({ title: "轉移LINE", rows: [["操作方式", "請用新的LINE私訊官方帳號：申請轉移LINE 3A帳號"]] }));
    const parts = text.split(/\s+/);
    const result = parts.length === 2 ? await lineTransfer.requestTransfer(parts[1], lineUserId, await getLineName(lineUserId)) : { ok: false, error: "請輸入：申請轉移LINE 3A帳號" };
    updateSession("vip", lineUserId, { binding3A: false });
    return reply(event.replyToken, simpleFlex({ title: "轉移LINE申請", rows: result.ok ? [["申請編號", result.id], ["下一步", "請將申請編號交給管理員核對本人，24小時內核准。核准前原權限不變，請勿解除綁定。"]] : [["原因", result.error]] }));
  }
  if (ADMIN_COMMANDS.some((cmd) => text === cmd || text.startsWith(`${cmd} `))) return handleAdminCommand(event);
  const bindCommand = parseBindCommand(text);
  if (String(lineUserId).startsWith("webmember_") && bindCommand) {
    return reply(event.replyToken, simpleFlex({ title: "網站會員", rows: [["帳號管理", "網站會員帳號由管理員維護，無需綁定 LINE。"]] }));
  }
  if (bindCommand) return handleBindCommand(event, bindCommand.account);
  if (session.binding3A) return handleBindInput(event);

  const isAdmin = isAdminLineUserId(lineUserId);
  const globalAccess = isAdmin || String(lineUserId).startsWith("webmember_") ? { enabled: false } : await getGlobalAiAccessState();
  const user = isAdmin
    ? { lineName: await getLineName(lineUserId), account3A: "管理員", vipStatus: STATUS.APPROVED, aiPermission: true, expiresAt: null, isAdmin: true }
    : await findVipUserByLineUserId(lineUserId);

  updateSession("vip", lineUserId, {
    vipStatus: isAdmin ? "管理員" : vipStatusText(user),
    account3A: isAdmin ? "管理員" : user.account3A || "未綁定",
    aiPermission: isAdmin ? "無限制" : hasAiPermission(user),
    expiresAt: isAdmin ? "永久" : user.expiresAt || null,
    daysLeft: isAdmin ? "永久" : remainingTimeText(user.expiresAt),
    lastUpdated: Date.now(),
  });

  return reply(event.replyToken, vipCenterFlex(user, isAdmin, globalAccess.enabled));
}

module.exports = {
  isVipCommand,
  hasActiveVipSession,
  handleVipMessage,
  checkVipAccess,
  findVipUserByLineUserId,
  findVipUserBy3AAccount,
  accessDeniedFlex,
  logAiUsage,
};
