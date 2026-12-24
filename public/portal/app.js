const view=document.querySelector("#view");
function renderOfaAccessNotice(expired){view.innerHTML=`<section class="screen access-expired-screen"><article class="access-expired-card"><div class="expiry-halo"><span>!</span></div><p class="eyebrow">OFA 網站會員</p><h1>${expired?"會員權限已到期":"需要開通權限"}</h1><p class="expiry-summary">請透過原本聯絡管道，向提供服務的管理員申請${expired?"續約":"開通"}。</p><div class="expiry-status"><i></i><div><b>分析服務未開放</b><span>權限恢復後即可重新使用網站分析</span></div></div><div class="expiry-actions"><button type="button" data-go="/portal/vip/status">查看會員狀態</button><button type="button" data-go="/portal/">返回首頁</button></div><small>OFA 會員無需綁定 LINE。</small></article></section>`;requestAnimationFrame(()=>view.focus({preventScroll:true}));}
const connection=document.querySelector("#connection");
const loading=document.querySelector("#loading");
const toasts=document.querySelector("#toasts");
const installButton=document.querySelector("#installApp");
const installDialog=document.querySelector("#installDialog");
const installInstructions=document.querySelector("#installInstructions");
const installClose=document.querySelector("#installClose");
const installConfirm=document.querySelector("#installConfirm");
const adminMonitorButton=document.querySelector("#adminMonitor");
const logoutButton=document.querySelector("#logoutButton");
const PORTAL_BUILD="20261114.03";
const hashSession=new URLSearchParams(location.hash.replace(/^#/,"")).get("session")||"";
let portalSessionToken=hashSession;
try{portalSessionToken=hashSession||localStorage.getItem("blackdomain_session")||sessionStorage.getItem("blackdomain_session")||"";if(hashSession)localStorage.setItem("blackdomain_session",hashSession)}catch{try{portalSessionToken=hashSession||sessionStorage.getItem("blackdomain_session")||"";if(hashSession)sessionStorage.setItem("blackdomain_session",hashSession)}catch{}}
if(hashSession)history.replaceState({},"",location.pathname+location.search);
const nativeFetch=window.fetch.bind(window);
window.fetch=(input,options={})=>{const url=typeof input==="string"?input:input?.url||"";if(!portalSessionToken||!url.startsWith("/api/"))return nativeFetch(input,options);const headers=new Headers(options.headers||(typeof input!=="string"?input.headers:undefined));headers.set("authorization",`Bearer ${portalSessionToken}`);return nativeFetch(input,{...options,headers});};
function clearPortalSession(){portalSessionToken="";try{localStorage.removeItem("blackdomain_session")}catch{}try{sessionStorage.removeItem("blackdomain_session")}catch{}}
function eventStreamUrl(){return portalSessionToken?`/api/web/events?session=${encodeURIComponent(portalSessionToken)}`:"/api/web/events";}
let deferredInstallPrompt=null;

const categories={
  baccarat:{name:"百家樂",subtitle:"AI 牌路分析",image:"/images/electronic/dg-baccarat.png",items:[
    {id:"dg",name:"DG",subtitle:"DG 百家樂 AI",image:"/images/electronic/dg-logo-transparent.png",command:"DG"},
    {id:"mt",name:"MT",subtitle:"MT 百家樂 AI",image:"/images/electronic/mt-logo-transparent.png",command:"MT",disabled:true,disabledLabel:"MT休息中"},
    {id:"t9",name:"T9",subtitle:"T9 百家樂 AI",image:"/images/electronic/t9-baccarat.png?v=20261114.03",command:"T9"},
    {id:"ab",name:"歐博",subtitle:"歐博百家樂 AI",image:"/images/electronic/allbet-logo-transparent.png",command:"歐博"},
  ]},
  atg:{name:"ATG",subtitle:"AI 電子選房",image:"/images/electronic/seth2-hd.webp",items:[
    {id:"set1",name:"賽特1",fullName:"戰神賽特1",subtitle:"AI 智能選房",image:"/images/electronic/seth1-hd.webp",command:"戰神賽特1"},
    {id:"set2",name:"賽特2",fullName:"戰神賽特2",subtitle:"AI 智能選房",image:"/images/electronic/seth2-hd.webp",command:"戰神賽特2"},
    {id:"baphomet",name:"古神",fullName:"古神巴風特",subtitle:"AI 智能選房",image:"/images/electronic/baphomet-hd.webp",command:"古神巴風特"},
    {id:"tiger",name:"虎小妹",subtitle:"AI 智能選房",image:"/images/electronic/tiger-girl-hd.webp",command:"虎小妹"},
    {id:"red3",name:"赤三國",subtitle:"AI 智能選房",image:"/images/electronic/red-three-kingdoms-hd.webp",command:"赤三國"},
  ]},
  lottery:{name:"彩票",subtitle:"AI 彩票預測",image:"/images/electronic/mb-marble-hd.webp",items:[
    {id:"mb",name:"MB 彈珠",subtitle:"AI 彈珠預測",image:"/images/electronic/mb-marble-hd.webp",command:"MB彈珠"},
    {id:"539",name:"今彩 539",subtitle:"AI 號碼分析",image:"/images/electronic/lottery539-hd.webp",command:"539"},
  ]},
  sports:{name:"體育",subtitle:"AI 賽事分析",image:"/images/electronic/mlb.png",items:[
    {id:"mlb",name:"MLB",subtitle:"美國職棒分析",image:"/images/electronic/mlb.png",command:"MLB"},
    {id:"nba",name:"NBA",subtitle:"美國職籃分析",image:"/images/electronic/nba.png",command:"NBA"},
    {id:"cpbl",name:"CPBL",subtitle:"中華職棒分析",image:"/images/electronic/cpbl.png",command:"CPBL"},
  ]},
  vip:{name:"VIP",subtitle:"會員權限",image:"/brand/blackdomain-ai-logo.png",items:[
    {id:"status",name:"會員權限",subtitle:"查看目前權限與到期狀態",image:"/brand/blackdomain-ai-logo.png",command:"VIP"},
  ]},
};
const categoryOrder=["baccarat","atg","lottery","sports"];
const mbTracks=[
  {id:"casino",name:"賭城賽車",image:"/images/mb/casino-track.webp"},
  {id:"snow",name:"雪地賽車",image:"/images/mb/snow-track.webp"},
  {id:"sports",name:"運動賽車",image:"/images/mb/sports-track.webp"},
  {id:"ocean",name:"海洋賽車",image:"/images/mb/ocean-track.webp"},
];
const mbCounts=[3,4,5,6];
let mbSelection={track:null,count:null};
let memberProfile={};
let overviewInFlight=false;
let overviewCheckedAt=0;
let overviewData=null;
let authenticated=false;
let accessAllowed=false;
let isAdmin=false;
let resumeBaccaratSession=false;
let resumeBaccaratPlatform=null;
let restoredMessages=[];
let currentPath="/portal/";
let activeOperation=null;
let electronicRecoveryInFlight=false;
let routeRevision=0;
let allElectronicGamesEnabled=true;
let adminMonitorTimer=null;
let accessExpired=false;
let accessExpiresAt=null;
let accessExpiryTimer=null;

function escapeHtml(value){const element=document.createElement("div");element.textContent=String(value??"");return element.innerHTML;}
function normalizePath(pathname){const path=String(pathname||"").replace(/\/+$/,"");return path.startsWith("/portal")?path||"/portal":"/portal";}
function pathParts(pathname=location.pathname){return normalizePath(pathname).split("/").filter(Boolean).slice(1);}
function setConnection(state,text){connection.dataset.state=state;connection.querySelector("span").textContent=text;}
function setAccessIndicator(){setConnection(accessAllowed?"access-granted":"access-denied",accessAllowed?"已開通":"未開通");}
function applyMtAvailability(enabled){const item=categories.baccarat.items.find(entry=>entry.id==="mt");item.disabled=enabled!==true;item.disabledLabel=item.disabled?"MT休息中":"";}
function applyElectronicAvailability(enabled){allElectronicGamesEnabled=Boolean(enabled);categories.atg.items.forEach(item=>{item.disabled=item.id!=="set2"&&!allElectronicGamesEnabled;item.disabledLabel=item.disabled?"暫停開放":"";});}
function clearAccessExpiryTimer(){if(accessExpiryTimer)clearTimeout(accessExpiryTimer);accessExpiryTimer=null;}
function scheduleAccessExpiry(){clearAccessExpiryTimer();const deadline=Date.parse(accessExpiresAt||"");if(!accessAllowed||!Number.isFinite(deadline))return;const arm=()=>{const remaining=deadline-Date.now();if(remaining<=0){expireAccessImmediately();return;}accessExpiryTimer=setTimeout(arm,Math.min(remaining,2_147_000_000));};arm();}
function renderAccessExpired(){if(memberProfile.accountPlatform==="OFA")return renderOfaAccessNotice(true);view.innerHTML=`<section class="screen access-expired-screen"><article class="access-expired-card"><div class="expiry-halo"><span>!</span></div><p class="eyebrow">會員權限</p><h1>會員權限已到期</h1><p class="expiry-summary">為保護您的使用權益，目前進行中的 AI 分析與房間監控已安全停止。</p><div class="expiry-status"><i></i><div><b>分析服務已停止</b><span>不會繼續產生分析結果或監控通知</span></div></div><div class="expiry-actions"><a href="https://line.me/ti/p/@893jrweh" target="_blank" rel="noopener noreferrer">聯絡管理員續約</a><button type="button" data-go="/portal/vip/status">查看會員狀態</button></div><small>管理員 LINE：@893jrweh</small></article></section>`;requestAnimationFrame(()=>view.focus({preventScroll:true}));}
function expireAccessImmediately(){if(accessExpired&&document.querySelector(".access-expired-screen"))return;const wasAnalyzing=Boolean(activeOperation||resumeBaccaratSession);accessAllowed=false;accessExpired=true;accessExpiresAt=null;clearAccessExpiryTimer();routeRevision+=1;activeOperation=null;resumeBaccaratSession=false;resumeBaccaratPlatform=null;restoredMessages=[];loading.hidden=true;if(adminMonitorTimer){clearInterval(adminMonitorTimer);adminMonitorTimer=null;}setAccessIndicator();renderAccessExpired();fetch("/api/web/stop",{method:"POST",headers:{"content-type":"application/json","x-blackdomain-portal":"1"},body:"{}",keepalive:true}).catch(error=>console.error("Portal expiry stop failed",error));toast("會員權限已到期",wasAnalyzing?"目前分析與監控已安全停止":"AI 分析服務已停止");}
function applyRuntimeAccess(value,{rerender=false}={}){const previousProfile=JSON.stringify(memberProfile);memberProfile=value.memberProfile||{};const headerAccount=document.querySelector("#headerAccount");if(headerAccount)headerAccount.textContent=memberProfile.account|| (value.isAdmin?"管理員":"會員帳號");const previousAccess=accessAllowed;const previousElectronic=allElectronicGamesEnabled;const previousMtDisabled=itemFor("baccarat","mt").disabled;const previousAdmin=isAdmin;accessAllowed=Boolean(value.accessAllowed);accessExpired=Boolean(value.accessExpired);accessExpiresAt=value.accessExpiresAt||null;isAdmin=Boolean(value.isAdmin);adminMonitorButton.hidden=!isAdmin;if(rerender&&previousProfile!==JSON.stringify(memberProfile)&&normalizePath(location.pathname)==="/portal")renderHome();applyElectronicAvailability(value.allElectronicGamesEnabled!==false);applyMtAvailability(value.mtEntryEnabled);setAccessIndicator();scheduleAccessExpiry();if(rerender&&previousAccess&&!accessAllowed&&accessExpired){expireAccessImmediately();return;}if(rerender&&(previousAccess!==accessAllowed||previousElectronic!==allElectronicGamesEnabled||previousMtDisabled!==itemFor("baccarat","mt").disabled||previousAdmin!==isAdmin)){routeRevision+=1;activeOperation=null;renderRoute();}}
function toast(title,detail){const item=document.createElement("div");item.className="toast";item.innerHTML=`<b>${escapeHtml(title)}</b><span>${escapeHtml(detail)}</span>`;toasts.append(item);setTimeout(()=>item.remove(),4000);}
function isStandaloneApp(){return matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;}
function isIosDevice(){return /iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);}
function setInstallVisibility(){installButton.hidden=isStandaloneApp()||(!deferredInstallPrompt&&!isIosDevice());}
let installReturnFocus=null;
function closeInstallDialog(){installDialog.hidden=true;installReturnFocus?.focus();}
function showInstallHelp(){installReturnFocus=document.activeElement;const ios=isIosDevice();installInstructions.innerHTML=ios?`<ol><li>點擊 Safari 下方的「分享」圖示</li><li>選擇「加入主畫面」</li><li>確認名稱後點擊「新增」</li></ol><p>安裝後請從桌面的黑域AI圖示開啟。</p>`:`<ol><li>開啟瀏覽器選單</li><li>選擇「安裝應用程式」或「加到主畫面」</li><li>完成後從桌面開啟黑域AI</li></ol>`;installDialog.hidden=false;installClose.focus();}
async function installPwa(){if(!deferredInstallPrompt){showInstallHelp();return;}const prompt=deferredInstallPrompt;deferredInstallPrompt=null;await prompt.prompt();const choice=await prompt.userChoice;if(choice.outcome==="accepted")toast("正在安裝黑域AI","完成後可從桌面直接開啟");setInstallVisibility();}
function renderOffline(){setConnection("offline","網路中斷");view.innerHTML=`<section class="screen offline-screen"><article><img src="/portal/icons/icon-192.png" alt="黑域AI"><p>黑域AI</p><h1>目前沒有網路連線</h1><span>為避免顯示舊房況與舊分析，離線時不提供分析資料。</span><button type="button" onclick="location.reload()">重新連線</button></article></section>`;}
function navigate(path,{replace=false}={}){if(adminMonitorTimer){clearInterval(adminMonitorTimer);adminMonitorTimer=null;}const normalized=normalizePath(path);if(replace)history.replaceState({},"",normalized);else history.pushState({},"",normalized);currentPath=normalized;activeOperation=null;routeRevision+=1;renderRoute();}
let homeStopInFlight=false;
async function stopMonitoringAndGoHome(){if(homeStopInFlight)return;homeStopInFlight=true;loading.hidden=false;try{const response=await fetch("/api/web/stop",{method:"POST",headers:{"content-type":"application/json","x-blackdomain-portal":"1"},body:"{}"});if(response.status===401){authenticated=false;renderLogin();return;}if(!response.ok)throw new Error(`HTTP ${response.status}`);resumeBaccaratSession=false;restoredMessages=[];navigate("/portal/");}catch(error){console.error("Portal monitoring stop failed",error);toast("尚未停止監控","連線異常，請再按一次首頁。");}finally{loading.hidden=true;homeStopInFlight=false;}}
function backTo(path){navigate(path);}
function pageHeader(title,subtitle,backPath){return `<div class="page-heading">${backPath?`<button class="back-button" data-go="${backPath}">← 返回</button>`:"<p class=\"eyebrow\">黑域AI</p>"}<h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>`;}
function homeGameList(item){if(!Array.isArray(item.items))return "";return `<div class="home-game-list" aria-label="包含遊戲">${item.items.map(game=>`<small${game.disabled?' class="is-maintenance"':""}>${escapeHtml(game.fullName||game.name)}${game.disabled?`・${escapeHtml(game.disabledLabel||"維護中")}`:""}</small>`).join("")}</div>`;}
function card(item,path,{home=false,showConnection=false}={}){const disabledLabel=item.disabledLabel||(item.id==="horse"?"維護中":"暫停開放");return `<button class="selection-card${item.disabled?" is-disabled":""}${home?" home-category-card":""}" ${item.disabled?'disabled aria-disabled="true"':`data-go="${path}"`}><div class="image-frame">${item.image?`<img ${item.id==="t9"?'class="t9-platform-logo"':""} src="${item.image}" alt="${escapeHtml(item.name)}" loading="${home?"eager":"lazy"}" onerror="this.closest('.image-frame').classList.add('image-error');this.remove()">`:""}${item.disabled?`<b class="maintenance-badge">${escapeHtml(disabledLabel)}</b>`:""}</div><div class="selection-copy"><div><h2>${escapeHtml(item.name)}</h2><p>${escapeHtml(item.disabled?disabledLabel:item.subtitle)}</p>${home?homeGameList(item):""}${showConnection?'<small class="platform-connection" data-provider="'+escapeHtml(item.id)+'" role="status">● 連線確認中</small>':""}</div><span>${item.disabled?disabledLabel:"進入分析"}</span></div></button>`;}
function directAnalysisPath(categoryKey,item){if(categoryKey==="atg")return `/portal/${categoryKey}/${item.id}/recommend`;if(["baccarat","lottery","sports"].includes(categoryKey))return `/portal/${categoryKey}/${item.id}/analyze`;return `/portal/${categoryKey}/${item.id}`;}
function renderHome(){
  const resumeItem=resumeBaccaratSession&&categories.baccarat.items.find(item=>item.command===resumeBaccaratPlatform&&!item.disabled);
  const descriptions={baccarat:"房間選擇、配注管理與分析紀錄。",atg:"AI 房間推薦與即時房間資訊。",lottery:"彩票資料整理、號碼分類與分析資訊。",sports:"賽事資訊、對戰資料與分析內容。"};
  const names={baccarat:"百家樂分析",atg:"電子遊戲分析",lottery:"彩票分析",sports:"體育數據"};
  view.innerHTML=`<section class="screen home-screen home-dashboard">${PortalUI.hero()}<div class="ui-settings-list"><a href="https://sn058.3a1788.bet/" target="_blank" rel="noopener noreferrer"><span><b>登入 3A</b><small>在新分頁開啟 3A 登入入口</small></span>${PortalUI.icon("arrow")}</a><a href="/portal/turbo/install.html"><span><b>電子加速器</b><small>查看 Chrome／Edge 安裝步驟與本金控管用法</small></span>${PortalUI.icon("arrow")}</a></div><section class="ui-stats" aria-label="系統與會員摘要">${PortalUI.stat("系統運作狀態","確認中","正在取得服務狀態","activity").replace('class="ui-stat"','class="ui-stat" id="overviewService"')}${PortalUI.stat("數據更新時間","暫無資料","ATG 電子資料・台灣時間","clock").replace('class="ui-stat"','class="ui-stat" id="overviewData"')}${PortalUI.stat("已開通功能",memberProfile.features?.length?`${memberProfile.features.length} 項功能`:"尚未開通","以目前會員權限為準","atg")}${PortalUI.stat("會員有效期限",PortalUI.expiry(memberProfile),"會員資格與使用權限","vip")}</section>${resumeItem?`<div class="ui-resume"><span>你有一個進行中的百家樂分析</span><button data-go="/portal/baccarat/${escapeHtml(resumeItem.id)}/analyze">繼續 ${escapeHtml(resumeBaccaratPlatform)} 分析 →</button></div>`:""}<header class="ui-section-header" id="homeFeatures"><div><p class="eyebrow">你的分析工具</p><h2>分析功能</h2><p>選擇需要的工具，開始查看資料。</p></div><span>依會員權限開放</span></header><section class="ui-feature-grid" aria-label="分析功能">${categoryOrder.map(key=>PortalUI.feature(key,names[key],descriptions[key],categories[key].items,accessAllowed)).join("")}</section>${PortalUI.member(memberProfile,accessAllowed,accessExpired)}<p class="home-footnote">分析內容供參考，請以平台實際資料為準。</p></section>`;
  refreshOverview();
}
function renderSettings(){view.innerHTML=`<section class="screen ui-settings">${pageHeader("帳號設定","查看帳號資訊與網站使用方式","/portal/")}${PortalUI.member(memberProfile,accessAllowed,accessExpired)}<section class="ui-settings-list" aria-label="使用說明"><a href="/assistant/"><span><b>手機與懸浮助手</b><small>查看 Android、iPhone 安裝與操作教學</small></span>${PortalUI.icon("arrow")}</a><button type="button" data-install-help><span><b>安裝黑域AI</b><small>從手機桌面快速開啟分析系統</small></span>${PortalUI.icon("arrow")}</button><button data-go="/portal/vip/status"><span><b>會員與帳號綁定</b><small>依現有會員流程管理使用權限</small></span>${PortalUI.icon("arrow")}</button></section></section>`;}
function renderMore(){view.innerHTML=`<section class="screen ui-settings">${pageHeader("更多功能","會員資訊與其他分析工具","/portal/")}<div class="ui-more-grid">${[["sports","/portal/sports","體育數據"],["vip","/portal/vip/status","會員權限"],["settings","/portal/settings","帳號設定"]].map(([icon,path,name])=>`<button data-go="${path}">${PortalUI.icon(icon)}${name}</button>`).join("")}<a class="ui-text-button" href="/assistant/">手機使用教學 ${PortalUI.icon("arrow")}</a></div></section>`;}
function paintOverview(){if(!overviewData)return;const service=document.querySelector("#overviewService");const target=document.querySelector("#overviewData");if(service){service.querySelector("strong").textContent=overviewData.online?"服務可連線":"無法取得";service.querySelector("small").textContent=overviewData.online?"網站服務已回應・資料狀態另行確認":"暫時無法確認服務狀態";service.dataset.tone=overviewData.online?"success":"warning";}if(target){const summary=PortalUI.sourceSummary(overviewData.games);target.querySelector("strong").textContent=overviewData.failed?"無法取得":PortalUI.date(summary.latest);target.querySelector("small").textContent=overviewData.failed?"電子資料狀態讀取失敗":`ATG 電子・${summary.label}・台灣時間`;target.dataset.tone=overviewData.failed?"warning":summary.tone;}}
async function refreshOverview(){if(!authenticated||document.hidden||!document.querySelector("#overviewData"))return;if(overviewInFlight)return;if(Date.now()-overviewCheckedAt<30000){paintOverview();return;}overviewInFlight=true;const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10000);try{const results=await Promise.allSettled([fetch("/health",{cache:"no-store",signal:controller.signal}).then(r=>{if(!r.ok)throw new Error("service");return r.json();}),fetch("/api/electronic/status",{cache:"no-store",signal:controller.signal}).then(r=>{if(!r.ok)throw new Error("data");return r.json();})]);overviewData={online:results[0].status==="fulfilled"&&results[0].value.ok===true,games:results[1].status==="fulfilled"?results[1].value.games:[],failed:results[1].status!=="fulfilled"};overviewCheckedAt=Date.now();paintOverview();}finally{clearTimeout(timer);overviewInFlight=false;}}
setInterval(refreshOverview,30000);

function multiTableBigRoad(road) {
  const cells = new Map();
  let column = 0;
  let row = 0;
  let startColumn = 0;
  let previous = null;
  let leadingTies = 0;
  for (const result of road) {
    if (result === "和") {
      if (previous) cells.get(`${column}:${row}`).ties += 1;
      else leadingTies += 1;
      continue;
    }
    if (previous && result !== previous) {
      startColumn += 1;
      while (cells.has(`${startColumn}:0`)) startColumn += 1;
      column = startColumn;
      row = 0;
    } else if (previous) {
      if (column === startColumn && row < 5 && !cells.has(`${column}:${row + 1}`)) row += 1;
      else column += 1;
    }
    cells.set(`${column}:${row}`, { result, ties: leadingTies });
    leadingTies = 0;
    previous = result;
  }
  if (!cells.size && leadingTies) cells.set("0:0", { result: "和", ties: leadingTies });
  return Array.from({length: Math.max(14, ...[...cells.keys()].map(key => Number(key.split(":")[0]) + 1)) * 6}, (_, index) => {
    const cell = cells.get(`${Math.floor(index / 6)}:${index % 6}`);
    if (!cell) return '<span></span>';
    const color = {"莊":"banker","閒":"player","和":"tie"}[cell.result];
    return `<span><b class="${color}" aria-label="${cell.result}${cell.ties ? `，和 ${cell.ties}` : ""}">${cell.ties || ""}</b></span>`;
  }).join("");
}

function multiTableCard(table, recommended) {
  const labels = {live:"即時", "new-shoe":"等待開獎", stale:"資料延遲", waiting:"等待桌況"};
  const road = Array.isArray(table.road) ? table.road : [];
  const predictionLabel = table.prediction ? `第 ${escapeHtml(table.nextRound)} 局預測` : "預測待更新";
  const predictionSide = table.prediction === "莊" ? "banker" : table.prediction === "閒" ? "player" : "observe";
  const streak = count => Number.isInteger(count) ? count : "—";
  return `<article class="multi-table-card${recommended ? " is-recommended" : ""}" data-room="${escapeHtml(table.room)}">
    <header><h2>${escapeHtml(table.room)}${recommended ? ' <span class="multi-table-recommended"><span aria-hidden="true">👍</span> 推薦</span>' : ""}</h2><span>${table.round == null ? "" : `已開 ${escapeHtml(table.round)} 局 · `}${labels[table.status] || labels.waiting}<span class="multi-table-countdown" hidden></span></span></header>
    <div class="multi-table-roads">
      ${baccaratBeadRoad(road)}
      ${road.length ? `<section class="multi-table-big-road"><b>大路</b><div class="multi-table-road-scroll" tabindex="0" aria-label="大路，可左右滑動"><div class="multi-table-big-grid">${multiTableBigRoad(road)}</div></div></section>` : '<p class="multi-table-empty">暫無路單</p>'}
    </div>
    <div class="multi-table-counts">
      ${["莊","閒","和"].map(side => `<span>${side} ${road.length || table.status === "new-shoe" ? escapeHtml(table.counts[side]) : "—"}</span>`).join("")}
      <span>總 ${table.status === "new-shoe" ? 0 : road.length || "—"}</span>
    </div>
    <footer>
      <div class="multi-table-prediction">
        <span>${predictionLabel}</span>
        ${table.prediction ? `<b class="${predictionSide}">${escapeHtml(table.prediction)}</b>` : ""}
      </div>
      <div class="multi-table-streaks">
        <div class="multi-table-current">
          <span class="multi-table-score-label">目前連續</span>
        <span class="multi-table-streak correct">連對 <b>${streak(table.correct)}</b> 關</span>
        <span class="multi-table-streak incorrect">連錯 <b>${streak(table.incorrect)}</b> 關</span>
        </div>
        <div class="multi-table-totals">
          <span class="multi-table-score-label">本靴累計</span>
          <span class="multi-table-streak correct">總對 <b>${streak(table.totalCorrect)}</b> 次</span>
          <span class="multi-table-streak incorrect">總錯 <b>${streak(table.totalIncorrect)}</b> 次</span>
        </div>
      </div>
    </footer>
  </article>`;
}

function currentWinningStreak(table) {
  if (table.status !== "live" || !["莊", "閒"].includes(table.prediction)) return 0;
  return Number.isInteger(table.correct) && table.correct > 0 ? table.correct : 0;
}

function renderMultiTable(itemId) {
  const item = itemFor("baccarat", itemId);
  if (!item || item.disabled) return navigate("/portal/baccarat", {replace:true});
  view.innerHTML = `<section class="screen multi-table-screen">
    ${pageHeader(`${item.name} 多桌`, "", "/portal/baccarat")}
    <p class="multi-table-status" role="status">正在同步桌況…</p>
    <div class="multi-table-grid"></div>
  </section>`;
  const screen = view.querySelector(".multi-table-screen");
  const status = screen.querySelector(".multi-table-status");
  const grid = screen.querySelector(".multi-table-grid");
  let lastResponse = "";
  let deadlines = new Map();
  function updateCountdowns() {
    if (!screen.isConnected) {
      clearInterval(countdownTimer);
      return;
    }
    const now = performance.now();
    for (const card of grid.children) {
      const label = card.querySelector(".multi-table-countdown");
      const deadline = deadlines.get(card.dataset.room);
      const seconds = Math.max(0, Math.ceil(((deadline ?? now) - now) / 1000));
      label.hidden = seconds === 0;
      const text = seconds ? ` · ${seconds} 秒` : "";
      if (label.textContent !== text) label.textContent = text;
    }
  }
  const countdownTimer = setInterval(updateCountdowns, 100);
  async function refresh() {
    if (!screen.isConnected) return;
    try {
      const { response, data } = await withSyncDeadline(8000, async signal => {
        const response = await fetch(`/api/web/baccarat/multi?platform=${encodeURIComponent(itemId)}`, { cache:"no-store", signal });
        return { response, data:await response.json() };
      });
      if (!screen.isConnected) return;
      if (!response.ok) {
        grid.replaceChildren();
        lastResponse = "";
        throw new Error(data.error || "無法同步桌況");
      }
      const now = performance.now();
      deadlines = new Map(data.tables.map(table => [table.room, now + (table.countdownMs ?? 0)]));
      const serialized = JSON.stringify(data.tables.map(({ countdownMs, ...table }) => table));
      if (serialized !== lastResponse) {
        const scrollers = ".bead-road-scroll, .multi-table-road-scroll";
        const offsets = new Map([...grid.children].map(card => [card.dataset.room,
          [...card.querySelectorAll(scrollers)].map(road => road.scrollLeft),
        ]));
        const orderedTables = [...data.tables].sort((left, right) =>
          currentWinningStreak(right) - currentWinningStreak(left)
        );
        const longest = orderedTables.length ? currentWinningStreak(orderedTables[0]) : 0;
        const isRecommended = table => longest >= 2 && currentWinningStreak(table) === longest;
        grid.innerHTML = orderedTables.map(table => multiTableCard(table, isRecommended(table))).join("");
        for (const card of grid.children) {
          card.querySelectorAll(scrollers).forEach((road, index) => {
            road.scrollLeft = offsets.get(card.dataset.room)?.[index] ?? 0;
          });
        }
        lastResponse = serialized;
      }
      updateCountdowns();
      status.textContent = data.tables.length ? "依目前連對排序，連對至少 2 關且排名第一的即時房間會標示推薦。" : "目前沒有桌況";
    } catch (error) {
      if (screen.isConnected) {
        grid.replaceChildren();
        lastResponse = "";
        status.textContent = error.name === "AbortError" ? "桌況同步逾時，稍後重試" : error.message;
      }
    } finally {
      if (screen.isConnected) setTimeout(refresh, 3000);
    }
  }
  refresh();
}

function electronicTurboCard() {
  return `<a class="selection-card electronic-turbo-card" href="/portal/turbo/install.html">
    <div class="image-frame"><img src="/portal/turbo/accelerator-cover.webp" alt="" loading="lazy"></div>
    <div class="selection-copy"><div><h2>電子加速器</h2><p>動畫加速・本金控管</p></div><span>下載與教學</span></div>
  </a>`;
}
function renderCategory(categoryKey){const category=categories[categoryKey];if(!category)return navigate("/portal/",{replace:true});view.innerHTML=`<section class="screen category-screen">${pageHeader(({baccarat:"百家樂分析",atg:"電子遊戲分析",lottery:"彩票分析",sports:"體育數據"})[categoryKey]||category.name,`點選項目後立即開始分析`,"/portal/")}<div class="selection-grid">${category.items.map(item=>categoryKey==="baccarat"&&!item.disabled?`<div class="baccarat-platform-options">${card(item,directAnalysisPath(categoryKey,item),{showConnection:true})}${actionButton("多桌",`/portal/baccarat/${item.id}/multi`,false)}</div>`:card(item,directAnalysisPath(categoryKey,item),{showConnection:categoryKey==="baccarat"})).join("")}${categoryKey==="atg"?electronicTurboCard():""}</div></section>`;if(categoryKey==="baccarat")void refreshBaccaratConnections(view.querySelector(".category-screen"));}
async function refreshBaccaratConnections(screen) {
  if (!screen?.isConnected) return;
  const labels = screen.querySelectorAll(".platform-connection");
  const states = { healthy: "● 已連線", stale: "● 資料延遲", offline: "● 尚未連線" };
  let providers = [];
  try {
    providers = await withSyncDeadline(5000, async signal => {
      const response = await fetch("/api/connections", { cache:"no-store", signal });
      return response.ok ? (await response.json()).providers : [];
    });
  } catch {
    // A failed request cannot determine the provider's connection state.
  }
  for (const label of labels) {
    const provider = providers?.find(item => item.id === label.dataset.provider);
    label.dataset.state = provider?.state || "";
    label.textContent = states[provider?.state] || "● 狀態暫不可用";
  }
  if (screen.isConnected) setTimeout(() => refreshBaccaratConnections(screen), 5000);
}
function actionButton(label,path,primary=true,description=""){return `<button class="action-card${primary?" primary":""}" data-go="${escapeHtml(path)}"><span><b>${escapeHtml(label)}</b>${description?`<small>${escapeHtml(description)}</small>`:""}</span><i>進入</i></button>`;}
async function initializeGame(categoryKey,item){if(categoryKey==="baccarat"){await send("百家樂",{showBusy:false,silent:true});return send(item.command,{showBusy:true,silent:false});}if(categoryKey==="atg")return send(item.command,{showBusy:false,silent:true});return null;}
function itemFor(categoryKey,itemId){return categories[categoryKey]?.items.find(entry=>entry.id===itemId)||null;}
function set2QuickResultsMarkup(categoryKey,item){return categoryKey==="atg"&&item.id==="set2"&&isAdmin?'<section class="set2-quick-results"><button class="action-card" type="button" aria-pressed="false">開啟快速顯示</button><p role="status"></p><ul></ul></section>':"";}
function startSet2QuickResults(panel) {
  const toggle = panel.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const results = panel.querySelector("ul");
  let currentRun = 0;

  async function refresh(run) {
    if (!panel.isConnected || run !== currentRun) return;
    try {
      const response = await fetch("/api/web/admin/set2/results", {
        cache: "no-store", signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error("Result feed unavailable");
      const data = await response.json();
      if (!panel.isConnected || run !== currentRun) return;
      const money = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
      results.replaceChildren(...data.results.map(result => {
        const row = document.createElement("li");
        const room = result.roomNumber ? "第 " + result.roomNumber + " 房｜" : "";
        row.textContent = new Date(result.capturedAt).toLocaleTimeString("zh-TW", { timeZone: "Asia/Taipei" })
          + "｜" + room + "派彩 " + money.format(result.totalWinnings);
        return row;
      }));
      status.textContent = data.results.length ? "最近收到的結果" : "等待賽特 2 轉發結果";
    } catch {
      if (!panel.isConnected || run !== currentRun) return;
      results.replaceChildren();
      status.textContent = "暫時無法取得轉發結果";
    }
    if (panel.isConnected && run === currentRun) setTimeout(() => refresh(run), 2000);
  }

  toggle.addEventListener("click", () => {
    const enabled = toggle.getAttribute("aria-pressed") !== "true";
    toggle.setAttribute("aria-pressed", String(enabled));
    toggle.textContent = enabled ? "關閉快速顯示" : "開啟快速顯示";
    currentRun++;
    results.replaceChildren();
    status.textContent = enabled ? "正在取得轉發結果…" : "";
    if (enabled) void refresh(currentRun);
  });
}

function renderGame(categoryKey,itemId){const item=itemFor(categoryKey,itemId);if(!item||item.disabled)return navigate(`/portal/${categoryKey}`,{replace:true});activeOperation={categoryKey,item,mode:"menu"};let actions="";if(categoryKey==="atg")actions=actionButton("AI推薦房",`/portal/${categoryKey}/${itemId}/recommend`,true,"由 AI 分析目前房間數據");else if(categoryKey==="baccarat")actions=actionButton("進入百家樂分析",`/portal/${categoryKey}/${itemId}/analyze`,true,"依步驟設定房間、本金與配注模式");else actions=actionButton(`開始${item.name}分析`,`/portal/${categoryKey}/${itemId}/analyze`,true,"取得目前最新分析資料");view.innerHTML=`<section class="screen operation-screen">${pageHeader(item.fullName||item.name,item.subtitle,`/portal/${categoryKey}`)}<article class="game-identity"><div class="game-image">${item.image?`<img src="${item.image}" alt="${escapeHtml(item.name)}" onerror="this.closest('.game-image').classList.add('image-error');this.remove()">`:""}</div><div><p>目前選擇</p><h2>${escapeHtml(item.fullName||item.name)}</h2><span>${escapeHtml(item.subtitle)}</span></div></article><div class="operation-panel"><h2>開始分析</h2><p>AI 將依照最新房況資料推薦合適房間</p><div class="operation-actions">${actions}</div>${set2QuickResultsMarkup(categoryKey,item)}</div></section>`;const quickResults=view.querySelector(".set2-quick-results");if(quickResults)startSet2QuickResults(quickResults);if(categoryKey==="atg")initializeGame(categoryKey,item);}
function analysisCopy(mode){if(mode==="recommend")return ["AI推薦房","正在同步平台資料並分析房間數據"];return ["AI分析","依照畫面步驟完成設定並取得結果"];}
function analysisFlowSteps(categoryKey,item){if(categoryKey==="baccarat")return ["選擇房號","本金與配注","自動分析"];if(categoryKey==="atg")return["同步房況","篩選房間","推薦結果"];if(categoryKey==="lottery"&&item?.id==="539")return["同步開獎","統計歷史","推薦號碼"];if(categoryKey==="sports")return["同步賽事","AI分析","分析結果"];return["同步資料","AI分析","分析結果"];}
function analysisStepHeader(labels,active,id="analysisStepper"){return `<div class="mb-stepper analysis-flow"${id?` id="${id}"`:""} aria-label="分析步驟">${labels.map((label,index)=>`<div class="${index+1===active?"active":index+1<active?"done":""}"><i>${index+1<active?"✓":index+1}</i><span>${label}</span></div>`).join("")}</div>`;}
function setAnalysisFlowStep(active){document.querySelectorAll("#analysisStepper>div").forEach((step,index)=>{step.classList.toggle("active",index+1===active);step.classList.toggle("done",index+1<active);step.querySelector("i").textContent=index+1<active?"✓":String(index+1);});}
function mbStepHeader(active){return analysisStepHeader(["選擇賽道","選擇碼數","開始分析"],active,"");}
function renderMbShell(content,backPath="/portal/lottery/mb"){view.innerHTML=`<section class="screen analysis-screen mb-analysis-screen">${pageHeader("MB彈珠分析","依序完成設定後開始分析",backPath)}${content}</section>`;requestAnimationFrame(()=>scrollTo({top:0,behavior:"instant"}));}
function renderMbTrackPicker(){mbSelection={track:null,count:null};renderMbShell(`${mbStepHeader(1)}<div class="mb-section-heading"><div><p>步驟一</p><h2>選擇賽道</h2></div><span>4 個即時賽道</span></div><div class="mb-track-grid">${mbTracks.map(track=>`<button class="mb-track-card" data-mb-track="${track.id}"><span class="mb-track-image"><img src="${track.image}" alt="${track.name}" loading="eager"></span><span class="mb-track-copy"><b>${track.name}</b><small>選擇此賽道</small><i>進入</i></span></button>`).join("")}</div>`);}
function renderMbCountPicker(trackId){const track=mbTracks.find(entry=>entry.id===trackId);if(!track)return renderMbTrackPicker();mbSelection={track,count:null};renderMbShell(`${mbStepHeader(2)}<article class="mb-selected-track"><img src="${track.image}" alt="${track.name}"><div><p>目前賽道</p><h2>${track.name}</h2><button data-mb-back="tracks">重新選擇賽道</button></div></article><div class="mb-section-heading"><div><p>步驟二</p><h2>選擇推薦碼數</h2></div><span>3 至 6 碼</span></div><div class="mb-count-grid">${mbCounts.map(count=>`<button data-mb-count="${count}"><strong>${count}<small>碼</small></strong><span>冠、亞、季軍各推薦 ${count} 碼</span><i>選擇</i></button>`).join("")}</div>`);}
function renderMbConfirmation(count){const track=mbSelection.track;if(!track||!mbCounts.includes(Number(count)))return renderMbTrackPicker();mbSelection.count=Number(count);renderMbShell(`${mbStepHeader(3)}<div class="mb-section-heading"><div><p>步驟三</p><h2>確認分析設定</h2></div><span>準備完成</span></div><article class="mb-confirm-card"><img src="${track.image}" alt="${track.name}"><div class="mb-confirm-summary"><div><span>賽道</span><strong>${track.name}</strong></div><div><span>推薦碼數</span><strong>${mbSelection.count} 碼</strong></div></div><button class="mb-start-button" data-mb-start>開始分析</button><button class="mb-secondary-button" data-mb-back="counts">返回選擇碼數</button></article>`);}
function startMbAnalysis(){const {track,count}=mbSelection;if(!track||!count)return renderMbTrackPicker();renderMbShell(`${mbStepHeader(3)}<div id="analysisStage" class="analysis-stage"><div class="analysis-progress"><div class="scan-orbit"><span>MB</span></div><h2>正在分析 ${track.name}</h2><p>正在同步最新賽果並計算冠、亞、季軍推薦號碼。</p><div class="progress-line"><i></i></div></div></div><div id="result"></div>`);send(`MB ${track.name} ${count}碼`,{showBusy:false});}
async function startElectronicRecommendation(item){const revision=routeRevision;await send(item.command,{showBusy:false,silent:true});if(revision!==routeRevision||activeOperation?.categoryKey!=="atg"||activeOperation?.mode!=="recommend")return;await send("AI推薦房",{showBusy:false});}
function restartElectronicRecommendation(){if(activeOperation?.categoryKey!=="atg"||!["recommend","recommend-timeout"].includes(activeOperation?.mode))return false;navigate(currentPath,{replace:true});return true;}
function renderAnalysis(categoryKey,itemId,mode){const item=itemFor(categoryKey,itemId);if(!item||item.disabled)return navigate(`/portal/${categoryKey}`,{replace:true});activeOperation={categoryKey,item,mode,startedAt:Date.now()};if(categoryKey==="lottery"&&item.id==="mb")return renderMbTrackPicker();const [title,subtitle]=analysisCopy(mode);const initialStep=categoryKey==="baccarat"?1:2;view.innerHTML=`<section class="screen analysis-screen">${pageHeader(title,`${item.fullName||item.name}・${subtitle}`,itemId==="ab"?"/portal/baccarat":`/portal/${categoryKey}/${itemId}`)}${categoryKey==="baccarat"?actionButton("多桌",`/portal/baccarat/${itemId}/multi`,false):""}${set2QuickResultsMarkup(categoryKey,item)}${analysisStepHeader(analysisFlowSteps(categoryKey,item),initialStep)}<div id="analysisStage" class="analysis-stage"><div class="analysis-progress"><div class="scan-orbit"><span>AI</span></div><h2>正在分析</h2><p>平台資料同步完成後將自動顯示結果，請勿重複點擊。</p><div class="progress-line"><i></i></div></div></div><div id="result"></div></section>`;const quickResults=view.querySelector(".set2-quick-results");if(quickResults)startSet2QuickResults(quickResults);if(categoryKey==="baccarat"&&resumeBaccaratSession&&resumeBaccaratPlatform===item.command){resumeBaccaratSession=false;const latest=[...restoredMessages].reverse().find(entry=>(entry.messages||[]).some(messageBelongsToActiveOperation))?.messages||[];if(latest.length)renderResults(latest,{enforceScope:true});else{setAnalysisFlowStep(3);document.querySelector("#analysisStage h2").textContent="監控已恢復";document.querySelector("#analysisStage p").textContent="下一局開獎後會自動更新分析。";}}else if(categoryKey==="baccarat")initializeGame(categoryKey,item);else if(categoryKey==="atg"&&mode==="recommend")startElectronicRecommendation(item);else send(item.command,{showBusy:false});}
function renderVip(){const item=categories.vip.items[0];activeOperation={categoryKey:"vip",item,mode:"status"};view.innerHTML=`<section class="screen operation-screen vip-center-screen">${pageHeader("VIP會員權限","查看會員資格、有效期限與可使用功能","/portal/")}<div id="result"><section class="result-view"><div class="vip-skeleton"><div></div><div></div><div></div><p>正在讀取會員資料…</p></div></section></div></section>`;send("VIP",{showBusy:false});}
function healthStateLabel(state){return({healthy:"正常",degraded:"部分異常",stale:"資料逾時",offline:"未連線",maintenance:"維護中"})[state]||"未知";}
function adminProviderHelp(providerId){
  switch(providerId){
    case "mt": return '<p>?????????????????????????????? MT ?????</p><a class="access-contact" href="http://127.0.0.1:43128/" target="_blank" rel="noopener noreferrer">?? MT ????</a>';
    case "ab": return '<p>??????????? Chrome ? 3A ?????????</p><a class="access-contact" href="/api/ab/status">????????</a>';
    case "dg": return '<p>DG ??????????????????????????????</p>';
    case "electronic": return '<p>??????????? ATG ????????????</p>';
    default: return "";
  }
}
function adminProviderMarkup(provider){const metrics=provider.metrics||{};const metricItems=Object.entries(metrics).map(([key,value])=>`<div><span>${escapeHtml(({tables:"房桌",roomsWithHistory:"有效牌桌",tracks:"賽道",tracksWithHistory:"有效賽道"})[key]||key)}</span><strong>${escapeHtml(value)}</strong></div>`).join("");const games=Array.isArray(provider.games)?`<div class="admin-game-list">${provider.games.map(game=>`<div><b>${escapeHtml(game.gameName)}</b><span class="health-pill ${game.state}">${healthStateLabel(game.state)}</span><small>${escapeHtml(game.tables)} 房・${escapeHtml(game.emptyRooms)} 空房・${escapeHtml(game.pagesCovered)} 頁</small></div>`).join("")}</div>`:"";return `<article class="admin-provider"><header><div><p>${escapeHtml(provider.id)}</p><h2>${escapeHtml(provider.label)}</h2></div><span class="health-pill ${provider.state}">${healthStateLabel(provider.state)}</span></header>${metricItems?`<div class="admin-metrics">${metricItems}</div>`:""}${games}<footer>最後資料：${provider.lastUpdatedAt?escapeHtml(new Date(provider.lastUpdatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false})):"尚未收到"}${Number.isFinite(provider.ageSeconds)?`・${escapeHtml(provider.ageSeconds)} 秒前`:""}</footer>${adminProviderHelp(provider.id)}</article>`;}
function featureMemberLabel(record){return record.member?.account3A||record.member?.lineName||record.member?.lineUserId||"未知會員";}
function featureRecordMarkup(record){const delivered=record.notificationSucceeded===true;const tracking=record.stillTracking===true;const pad=record.gameName==="戰神賽特2"||record.gameName==="虎小妹"?4:3;return `<article class="feature-audit-row"><div class="feature-audit-main"><time>${escapeHtml(new Date(record.triggeredAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}))}</time><strong>${escapeHtml(record.gameName)}・${escapeHtml(String(record.roomNumber).padStart(pad,"0"))} 房</strong><small>${escapeHtml(featureMemberLabel(record))}${record.member?.lineName&&record.member?.account3A?`・${escapeHtml(record.member.lineName)}`:""}</small></div><div class="feature-audit-money"><span>實際開獎金額（精確）</span><strong>${escapeHtml(Number(record.winnings||0).toLocaleString("zh-TW",{maximumFractionDigits:2}))}</strong></div><div class="feature-audit-status"><span class="audit-pill success">遊戲封包</span><span class="audit-pill ${delivered?"success":"failed"}">${delivered?"通知成功":"通知失敗"}</span><span class="audit-pill ${tracking?"tracking":"stopped"}">${tracking?"仍在追蹤":"已停止追蹤"}</span>${!delivered&&record.notificationError?`<small>${escapeHtml(record.notificationError)}</small>`:""}</div></article>`;}
function featureAuditMarkup(records){return `<section class="feature-audit"><header><div><p>特色遊戲紀錄</p><h2>特色遊戲紀錄</h2></div><span>最近 ${escapeHtml(records.length)} 筆</span></header>${records.length?`<div class="feature-audit-list">${records.map(featureRecordMarkup).join("")}</div>`:`<div class="feature-audit-empty"><b>目前尚無觸發紀錄</b><span>偵測到特色遊戲並通知會員後，紀錄會顯示在這裡。</span></div>`}</section>`;}
function adminDirectWatchPanel(){return `<article class="admin-watch-panel"><header><div><p>指定房間監控</p><h2>指定房間精準偵測</h2></div><span>管理員專用</span></header><form class="admin-direct-watch-form"><label><span>遊戲</span><select name="gameName"><option>戰神賽特2</option><option>戰神賽特1</option><option>古神巴風特</option><option>虎小妹</option><option>赤三國</option></select></label><label><span>房號</span><input name="roomNumber" inputmode="numeric" pattern="[0-9]*" placeholder="例如 1165" required></label><div class="admin-watch-actions"><button type="submit" value="watch">開始偵測</button><button type="submit" value="search" class="secondary">搜尋紀錄</button></div></form><p id="adminDirectWatchStatus">尚未指定房間</p><small class="admin-watch-note">僅接收遊戲封包的精確結果；房間統計差額不會觸發通知。</small><div id="adminRoomSearchResult"></div></article>`;}
async function refreshAdminMonitor(){if(!isAdmin||normalizePath(location.pathname)!=="/portal/admin/monitor")return;const target=document.querySelector("#adminMonitorContent");if(!target)return;try{const response=await fetch("/api/web/admin/monitor",{cache:"no-store"});if(response.status===403)return navigate("/portal/",{replace:true});if(!response.ok)throw new Error(`HTTP ${response.status}`);const data=await response.json();const featureRecords=Array.isArray(data.featureRecords)?data.featureRecords:[];const watchStatus=document.querySelector("#adminDirectWatchStatus");if(watchStatus)watchStatus.textContent=data.adminWatch?`偵測中：${data.adminWatch.gameName} ${String(data.adminWatch.roomNumber).padStart(data.adminWatch.gameName==="戰神賽特2"||data.adminWatch.gameName==="虎小妹"?4:3,"0")} 房｜有效 6 小時`:"尚未指定房間";target.innerHTML=`<div class="admin-overview"><div><span>系統狀態</span><strong class="${data.service.state}">${healthStateLabel(data.service.state)}</strong></div><div><span>網站分析</span><strong>主要服務</strong></div><div><span>LINE分析</span><strong>${data.delivery.lineWebsiteOnlyMode?"暫停・導向網站":"啟用"}</strong></div><div><span>服務運行</span><strong>${Math.floor(data.service.uptimeSeconds/3600)} 小時</strong></div></div><div class="admin-provider-grid">${data.providers.map(adminProviderMarkup).join("")}</div>${featureAuditMarkup(featureRecords)}<p class="admin-updated">管理員專用・更新時間 ${escapeHtml(new Date(data.generatedAt).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false}))}</p>`;}catch(error){target.innerHTML=`<div class="admin-monitor-error"><b>監控資料讀取失敗</b><span>系統會自動重新連線。</span></div>`;}}
function renderAdminMonitor(){if(!isAdmin)return navigate("/portal/",{replace:true});activeOperation={categoryKey:"admin",mode:"monitor"};view.innerHTML=`<section class="screen admin-monitor-screen">${pageHeader("系統監控中心","僅管理員可查看","/portal/")}<p><a class="access-contact" href="/portal/admin/web-members">網站會員管理（免 LINE）</a></p>${adminDirectWatchPanel()}<div id="adminMonitorContent"><div class="vip-skeleton"><div></div><div></div><p>正在讀取系統狀態…</p></div></div></section>`;refreshAdminMonitor();adminMonitorTimer=setInterval(refreshAdminMonitor,10000);}
function renderAccessDenied(categoryKey){if(memberProfile.accountPlatform==="OFA")return renderOfaAccessNotice(false);const back=categories[categoryKey]?`/portal/${categoryKey}`:"/portal/";view.innerHTML=`<section class="screen access-screen">${pageHeader("需要開通權限","黑域AI",back)}<article class="access-card"><div class="access-lock">VIP</div><h2>請聯絡管理員</h2><p>LINE：@893jrweh</p><a href="https://line.me/ti/p/@893jrweh" class="access-contact">聯絡管理員</a></article></section>`;}
function updateMobileDock(categoryKey){document.body.classList.toggle("is-authenticated",authenticated);const key=categoryKey||"home";document.querySelectorAll("[data-nav]").forEach(button=>{const active=button.dataset.nav===key||(button.dataset.nav==="more"&&["sports","vip","settings","more","admin"].includes(key));button.classList.toggle("active",active);if(active)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");});const title=document.querySelector("#currentPage");if(title)title.textContent=({home:"系統首頁",baccarat:"百家樂分析",atg:"電子遊戲分析",lottery:"彩票分析",sports:"體育數據",vip:"會員權限",settings:"帳號設定",more:"更多功能",admin:"系統監控"})[key]||"分析工作台";document.querySelectorAll(".account-menu[open]").forEach(menu=>menu.removeAttribute("open"));}
function renderRoute(){if(!authenticated)return renderLogin();const [categoryKey,itemId,mode]=pathParts();updateMobileDock(categoryKey);if(!categoryKey)return renderHome();if(categoryKey==="settings")return renderSettings();if(categoryKey==="more")return renderMore();if(categoryKey==="admin")return renderAdminMonitor();if(categoryKey==="vip")return renderVip();if(!itemId)return renderCategory(categoryKey);if(!accessAllowed)return accessExpired?renderAccessExpired():renderAccessDenied(categoryKey);if(categoryKey==="atg"&&mode==="custom")return navigate(`/portal/${categoryKey}/${itemId}`,{replace:true});if(categoryKey==="baccarat"&&mode==="multi")return renderMultiTable(itemId);if(categoryKey==="baccarat"&&itemId==="ab"&&mode!=="analyze")return navigate("/portal/baccarat/ab/analyze",{replace:true});if(mode)return renderAnalysis(categoryKey,itemId,mode);renderGame(categoryKey,itemId);requestAnimationFrame(()=>{view.focus({preventScroll:true});scrollTo({top:0,behavior:"instant"});});}
let trialAnchorHandled = false;
function renderLogin() {
  document.body.classList.remove("is-authenticated");
  const loginPath = "/portal/member-login" + (new URLSearchParams(location.search).get("embed") === "1" ? "?embed=1" : "");
  view.innerHTML = `<section class="screen login-screen portal-entry">
    <article class="login-panel">
      <h1>黑域 AI 會員登入</h1>
      <p class="login-copy">使用管理員提供的帳號與 AI 專用密碼登入。</p>
      <a class="login-cta login-official portal-entry-login" href="${loginPath}"><b>帳密登入</b><i aria-hidden="true">›</i></a>
      <section class="portal-trial" id="trial-entry" aria-labelledby="trial-heading">
        <h2 id="trial-heading" tabindex="-1">免費體驗序號</h2>
        <p id="trial-help">輸入序號即可開始 10 分鐘免費體驗。</p>
        <form id="portalTrialForm">
          <label for="portalTrialCode">輸入體驗序號</label>
          <div class="portal-trial-fields">
            <input id="portalTrialCode" name="code" type="text" maxlength="32" pattern="[A-Fa-f0-9]{32}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="trial-help" required>
            <button type="submit">開始免費體驗</button>
          </div>
          <p class="portal-trial-message" role="status"></p>
        </form>
      </section>
      <section class="portal-first-use" aria-labelledby="first-use-heading">
        <div><h2 id="first-use-heading">第一次使用？</h2><p>請向管理員申請網站帳號與 AI 專用密碼。</p></div>
        <a href="https://line.me/ti/p/@893jrweh" target="_blank" rel="noopener noreferrer"><span>加管理員 LINE</span><strong>@893jrweh</strong></a>
      </section>
    </article>
  </section>`;
  view.querySelector("#portalTrialForm").addEventListener("submit", redeemPortalTrial);
  if (!trialAnchorHandled && location.hash === "#trial-entry") {
    trialAnchorHandled = true;
    const heading = view.querySelector("#trial-heading");
    requestAnimationFrame(() => { if (heading.isConnected) heading.focus(); });
  }
  setConnection("offline", "尚未登入");
}
async function redeemPortalTrial(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const input = form.elements.code;
  const button = form.querySelector("button");
  const message = form.querySelector("[role=status]");
  if (button.disabled) return;
  button.disabled = true;
  message.classList.remove("is-error");
  message.textContent = "正在兌換體驗序號…";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch("/api/mobile/login/trial", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: input.value.trim() }),
      signal: controller.signal,
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      message.classList.add("is-error");
      message.textContent = result?.error || "目前無法開通體驗，請稍後再試。";
      return;
    }
    clearPortalSession();
    history.replaceState({}, "", "/portal/");
    location.reload();
  } catch {
    message.classList.add("is-error");
    message.textContent = "連線失敗，請稍後再試。";
  } finally {
    clearTimeout(timeout);
    button.disabled = false;
  }
}
function walk(node,out={texts:[],actions:[],images:[]}){if(!node)return out;if(Array.isArray(node)){node.forEach(value=>walk(value,out));return out;}if(typeof node!=="object")return out;if(node.type==="text"&&node.text)out.texts.push(node.text);if(node.type==="image"&&node.url)out.images.push(node.url);if(node.action){if(node.action.type==="message")out.actions.push({label:node.action.label||node.action.text,text:node.action.text});if(node.action.type==="uri")out.actions.push({label:node.action.label||"開啟連結",uri:node.action.uri});}for(const key of ["contents","body","hero","footer"])walk(node[key],out);return out;}
function routeForCommand(command){const text=String(command||"").trim();const direct={首頁:"/portal/",返回首頁:"/portal/",主選單:"/portal/",百家樂:"/portal/baccarat",DG:"/portal/baccarat/dg",MT:"/portal/baccarat/mt",歐博:"/portal/baccarat/ab",T9:"/portal/baccarat/t9",ATG:"/portal/atg",電子:"/portal/atg",彩票:"/portal/lottery",體育:"/portal/sports",VIP:"/portal/vip/status",MLB:"/portal/sports/mlb",NBA:"/portal/sports/nba",CPBL:"/portal/sports/cpbl",539:"/portal/lottery/539",MB彈珠:"/portal/lottery/mb",戰神賽特1:"/portal/atg/set1",戰神賽特2:"/portal/atg/set2",古神巴風特:"/portal/atg/baphomet",虎小妹:"/portal/atg/tiger",赤三國:"/portal/atg/red3"};return direct[text]||null;}
function actionMarkup(actions){return actions.length?`<div class="result-actions">${actions.map((action,index)=>{if(action.uri)return `<a class="operation-button${index===0?" primary":""}" href="${escapeHtml(action.uri)}">${escapeHtml(action.label)}</a>`;if(action.text==="綁定")return `<a class="operation-button${index===0?" primary":""}" href="https://line.me/ti/p/@893jrweh">${escapeHtml(action.label||"綁定3A")}</a>`;const route=routeForCommand(action.text);const modes={"AI配注":"依既有 AI 配注設定進行分析","AI 配注":"依既有 AI 配注設定進行分析","天門":"依既有天門模式進行分析","自由配注":"自行管理配注，查看分析資訊"};const description=modes[action.text];return `<button class="operation-button${description?" mode-choice":index===0?" primary":""}" ${route?`data-go="${route}"`:`data-command="${escapeHtml(action.text)}"`}>${description?`<b>${escapeHtml(action.label)}</b><small>${description}</small>`:escapeHtml(action.label)}</button>`;}).join("")}</div>`:"";}
function valueAfter(texts,label,fallback="—"){const index=texts.findIndex(text=>text.replace(/\s/g,"")===label.replace(/\s/g,""));return index>=0&&texts[index+1]?texts[index+1]:fallback;}
function valueBefore(texts,label,fallback="—"){const index=texts.findIndex(text=>text.replace(/\s/g,"")===label.replace(/\s/g,""));const value=index>0?String(texts[index-1]||"").trim():"";return /^\d+$/.test(value)?value:fallback;}
function roomStatsFromTexts(texts){const sectionIndex=texts.findIndex(text=>text.replace(/\s/g,"")==="本房牌路統計");const section=sectionIndex>=0?texts.slice(sectionIndex+1):[];return {banker:valueAfter(section,"莊","—"),player:valueAfter(section,"閒","—"),tie:valueAfter(section,"和","—"),total:valueAfter(section,"總","—")};}
function baccaratPerformance(texts){const sectionIndex=texts.findIndex(text=>text.replace(/\s/g,"")==="推薦紀錄");if(sectionIndex<0)return "";const section=texts.slice(sectionIndex+1);const hit=valueBefore(section,"命中");const miss=valueBefore(section,"未中");const tie=valueBefore(section,"和局");const observe=valueBefore(section,"觀望");const rateIndex=section.findIndex(text=>text.replace(/\s/g,"")==="有效命中率");const rate=rateIndex>=0?(section.slice(rateIndex+1).find(value=>/^(?:\d+(?:\.\d+)?%|—)$/.test(String(value).trim()))||"—"):"—";return `<section class="performance-section"><div class="metric-title"><b>推薦紀錄</b><span>有效命中率 <strong>${escapeHtml(rate)}</strong></span></div><div class="performance-grid"><div><span>命中</span><strong>${escapeHtml(hit)}</strong></div><div><span>未中</span><strong>${escapeHtml(miss)}</strong></div><div><span>和局</span><strong>${escapeHtml(tie)}</strong></div><div><span>觀望</span><strong>${escapeHtml(observe)}</strong></div></div></section>`;}
const resultLabels=new Set(["剩餘本金","剩餘模擬本金","累計盈虧","累計模擬盈虧","下一局建議","建議","本局策略","建議下注","配注方式","目前本金","目前獲利","同步狀態","更新時間","房號","分析房號","本次開獎金額","本次開獎金額（精確）","目前狀態","進場燈號","房況狀態","監測結果","預測日期","AI預測","熱號","冷號","資料狀態","最低需求","預測期號","最後同步","賽事狀態","賽事","開賽時間","比賽場地","AI預測勝方","預測比分","讓分建議","大小分建議","總進球","半場預測"]);
function structuredValues(texts){const pairs=[];const extras=[];for(let index=0;index<texts.length;index+=1){const text=texts[index];if(resultLabels.has(text)&&texts[index+1]){pairs.push({label:text,value:texts[index+1]});index+=1;}else if(!/^(AI分析結果|分析完成|AI分析中)/.test(text))extras.push(text);}return {pairs,extras};}
function genericResultBody(texts){const {pairs,extras}=structuredValues(texts);if(!pairs.length)return `<div class="compact-copy">${extras.map(text=>`<p>${escapeHtml(text)}</p>`).join("")||"<p>分析完成</p>"}</div>`;const important=pairs.find(pair=>/推薦|建議|預測|房號|開獎金額|本局策略/.test(pair.label))||pairs[0];const remaining=pairs.filter(pair=>pair!==important);return `<section class="primary-result"><span>${escapeHtml(important.label)}</span><strong>${escapeHtml(important.value)}</strong></section>${remaining.length?`<div class="info-card-grid">${remaining.map(pair=>`<div><span>${escapeHtml(pair.label)}</span><strong>${escapeHtml(pair.value)}</strong></div>`).join("")}</div>`:""}${extras.length?`<div class="result-notes">${extras.slice(0,5).map(text=>`<p>${escapeHtml(text)}</p>`).join("")}</div>`:""}`;}
function symbolLessonPanel(game,texts){const group=globalThis.BlackdomainSymbolLessons?.fromTexts(game,texts);if(!group)return "";return `<section class="symbol-lesson"><div class="symbol-lesson-heading"><h3>推薦訊號</h3></div><div class="symbol-lesson-combo" data-symbol-count="${group.symbols.length}">${group.symbols.map(symbol=>`<div class="symbol-lesson-symbol"><div class="symbol-lesson-art"><img src="${escapeHtml(symbol.image)}" alt="${escapeHtml(symbol.label)}"><strong>×${symbol.count}</strong></div><b>${escapeHtml(symbol.label)}</b></div>`).join("<i>＋</i>")}</div></section>`;}
function recommendationCard(data,actions){const texts=data.texts.map(String).map(text=>text.trim()).filter(Boolean);const room=valueAfter(texts,"推薦房號");const game=texts.find(text=>/戰神|古神|虎小妹|赤三國/.test(text))||"ATG 電子";const status=valueAfter(texts,"房間狀態","暫無資料");const entry=valueAfter(texts,"進場燈號","暫無資料");const updated=valueAfter(texts,"更新時間");const todayRtp=valueAfter(texts,"今日得分率");const monthRtp=valueAfter(texts,"近30天得分率");const confidence=valueAfter(texts,"可信度");const todayBet=valueAfter(texts,"今日總下注額");const monthBet=valueAfter(texts,"近30天總下注額");return `<article class="result-card recommendation-card"><div class="result-head"><div><p>AI推薦結果</p><h2>AI推薦房</h2></div><span class="ready">推薦資料</span></div><section class="room-hero"><span>${escapeHtml(game)}</span><strong>${escapeHtml(room)}</strong><small>更新時間 ${escapeHtml(updated)}</small></section><div class="status-grid"><div><span>房間狀態</span><strong>${escapeHtml(status)}</strong></div><div><span>進場燈號</span><strong>${escapeHtml(entry)}</strong></div></div>${symbolLessonPanel(game,texts)}${todayRtp!=="—"||monthRtp!=="—"?`<section class="metric-section"><div class="metric-title"><b>RTP 評估</b><span>平台房間統計</span></div><div class="metric-grid"><div><span>今日得分率</span><strong>${escapeHtml(todayRtp)}</strong></div><div><span>近30天得分率</span><strong>${escapeHtml(monthRtp)}</strong></div><div><span>可信度</span><strong>${escapeHtml(confidence)}</strong></div></div>${todayBet!=="—"||monthBet!=="—"?`<div class="bet-grid"><div><span>今日總下注額</span><strong>${escapeHtml(todayBet)}</strong></div><div><span>近30天總下注額</span><strong>${escapeHtml(monthBet)}</strong></div></div>`:""}</section>`:""}${actionMarkup(actions)}</article>`;}
function baccaratBeadRoad(history,platform){
  const colors={"莊":"banker","閒":"player","和":"tie"};
  const rounds=Array.isArray(history)?history.filter(result=>Object.hasOwn(colors,result)):[];
  if(!rounds.length)return "";
  const cellCount=Math.max(66,Math.ceil(rounds.length/6)*6);
  const cells=Array.from({length:cellCount},(_,index)=>{
    const result=rounds[index];
    return result
      ? `<span class="bead-cell"><b class="${colors[result]}">${result}</b></span>`
      : '<span class="bead-cell" aria-hidden="true"></span>';
  });
  const image=categories.baccarat.items.find(item=>item.command===platform)?.image;
  const artwork=image?`<div class="bead-road-art" aria-hidden="true"><img src="${image}" alt=""></div>`:"";
  return `<section class="bead-road"><div class="metric-title"><b>即時珠盤路</b><span>由上往下，每 6 局一欄</span></div><div class="bead-road-board"><div class="bead-road-scroll" role="region" tabindex="0" aria-label="當靴珠盤路，可左右滑動"><div class="bead-road-grid">${cells.join("")}</div></div>${artwork}</div></section>`;
}
function baccaratResultCard(data,actions,history){
  const texts=data.texts.map(String).map(text=>text.trim()).filter(Boolean);
  const roomIdentity=texts.map(text=>/^(DG|MT|歐博|T9)\s*[A-Z0-9]+(?:-L)?$/i.exec(text)).find(Boolean);
  const room=roomIdentity?.[0]||"百家樂";
  const platform=roomIdentity?.[1]||"百家樂";
  const advice=valueAfter(texts,"下一局建議",valueAfter(texts,"建議",valueAfter(texts,"本局策略","—")));
  const betLabel=texts.includes("建議下注")?"建議下注":"配注方式";
  const bet=valueAfter(texts,betLabel,"—");
  const currency=valueAfter(texts,"使用幣別",null)||texts.find(text=>text.startsWith("使用幣別："))?.slice(5)||"台幣 TWD";
  const {banker,player,tie,total}=roomStatsFromTexts(texts);
  const legacyValue=(prefix)=>texts.find(text=>text.startsWith(prefix+" "))?.slice(prefix.length+1)||null;
  const bankroll=valueAfter(texts,"剩餘本金",valueAfter(texts,"剩餘模擬本金",valueAfter(texts,"目前本金",legacyValue("本金"))));
  const profit=valueAfter(texts,"累計盈虧",valueAfter(texts,"累計模擬盈虧",valueAfter(texts,"目前獲利",legacyValue("獲利"))));
  const formatAmount=value=>{if(value==null)return "—";const parsed=Number(String(value).replace(/,/g,""));return Number.isFinite(parsed)?parsed.toLocaleString("en-US",{maximumFractionDigits:2}):value;};
  const profitNumber=profit===null?NaN:Number(String(profit).replace(/^(?:NT\$|RM)\s*/,"").replace(/,/g,""));
  const updated=valueAfter(texts,"更新時間",null);
  const settlement=valueAfter(texts,"上局模擬結算",null);
  const notice=valueAfter(texts,"同步狀態",null)||texts.find(text=>text.startsWith("同步提示："));
  const adviceClass=advice==="莊"?"advice-banker":advice==="閒"?"advice-player":"advice-observe";
  const amountMarkup=advice==="觀望"?"":'<div class="decision-amount"><span>'+escapeHtml(betLabel)+'</span><strong class="'+(betLabel==='配注方式'?'bet-description':'bet-amount')+'">'+escapeHtml(formatAmount(bet))+'</strong></div>';
  const financeMarkup=bankroll!==null||profit!==null?'<section class="bankroll-summary"><div class="metric-title"><b>資金紀錄</b><span>依既有配注設定計算</span></div><div class="finance-grid"><div><span>剩餘本金</span><strong>'+escapeHtml(formatAmount(bankroll))+'</strong></div><div><span>累計盈虧</span><strong class="'+(profitNumber<0?'profit-negative':'profit-positive')+'">'+escapeHtml((profitNumber>0?'+':'')+formatAmount(profit))+'</strong></div></div></section>':'';
  return '<article class="result-card baccarat-result-card" data-advice="'+adviceClass+'"><div class="result-head"><div class="baccarat-room-identity"><span class="room-platform">'+escapeHtml(platform)+'</span><div><p>百家樂分析終端 · '+escapeHtml(currency)+'</p><h2>'+escapeHtml(room)+'</h2></div></div><span class="ready"><i></i>分析中</span></div><div class="baccarat-console"><section class="baccarat-decision"><div class="prediction-glow '+adviceClass+'"><span class="prediction-label"><i aria-hidden="true"></i>'+(advice==="觀望"?'本局策略':'下一局建議')+'</span><div class="prediction-medallion"><strong class="'+adviceClass+'">'+escapeHtml(advice)+'</strong></div><small class="prediction-caption">'+(advice==="觀望"?'本局觀望':platform==='歐博'?'牌路模擬':'依目前分析結果呈現')+'</small></div>'+amountMarkup+'</section><section class="road-section"><div class="metric-title"><b>本房牌路統計</b><span>請與平台核對</span></div><div class="road-grid">'+[['banker','莊',banker],['player','閒',player],['tie','和',tie],['total','總',total]].map(([cls,label,value])=>'<div class="'+cls+'"><span>'+label+'</span><strong>'+escapeHtml(value)+'</strong><small>'+(cls==='total'?'總局數':'局')+'</small></div>').join('')+'</div></section></div>'+baccaratBeadRoad(history,platform)+'<div class="baccarat-secondary'+(financeMarkup?' has-finance':'')+'">'+financeMarkup+baccaratPerformance(texts)+'</div>'+
  (settlement?'<p class="simulation-note sync-notice"><strong>上局模擬結算</strong> · '+escapeHtml(settlement)+'</p>':'')+
  (notice?'<p class="simulation-note sync-notice">'+escapeHtml(notice)+'</p>':'')+'<div class="baccarat-footer-meta"><div class="baccarat-notice"><span>請核對莊、閒、和、總數是否與平台一致</span></div>'+(updated?'<div class="baccarat-updated">最後更新 '+escapeHtml(updated)+'</div>':'')+'</div>'+actionMarkup(actions)+'</article>';

}
function baccaratRoomFormat(platform,variant){if(platform==="T9")return {pattern:/^[1-9]\d{0,7}$/,example:"135"};if(platform==="歐博")return variant==="急速百家樂"?{pattern:/^Q\d{3}$/i,example:"Q702"}:{pattern:/^B\d{3}$/i,example:"B601"};if(platform==="MT")return {pattern:/^B\d{2}A?$/i,example:"B01"};return {pattern:/^(?:EB(?!00)\d{2}|S0[123567])$/i,example:"EB03"};}
function baccaratRoomSelectionCard(platform,actions,variant){const {pattern,example}=baccaratRoomFormat(platform,variant);const rooms=actions.filter(action=>pattern.test(String(action.text||"").trim()));return `<article class="result-card room-selection-card"><div class="result-head"><div><p>選擇房間</p><h2>${platform}${variant?" "+variant:""} 房號選擇</h2></div><span class="ready">${rooms.length} 間可選</span></div><div class="room-button-grid">${rooms.map((action,index)=>`<button class="operation-button" data-command="${escapeHtml(action.text)}">${escapeHtml(action.label||action.text)}</button>`).join("")}</div><form class="baccarat-room-form" data-platform="${escapeHtml(platform)}" data-variant="${escapeHtml(variant||"")}"><label for="manualRoom">手動輸入房號</label><div><input id="manualRoom" name="room" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="例如 ${example}" required aria-describedby="manualRoomHint"><button type="submit" class="operation-button">確認房間</button></div><small id="manualRoomHint">請輸入完整房號，實際可用房間以平台為準。</small></form>${platform==="歐博"?actionMarkup(actions.filter(action=>!rooms.includes(action))):""}</article>`;}
function baccaratInputCard(message,data,actions){const title=String(message.altText||data.texts[0]||"輸入資料");const isMaxBet=/單注上限/.test(title);const isCapital=/本金/.test(title);const inputLabel=isMaxBet?"單注上限":isCapital?"本金":"金額";const placeholder=isMaxBet?"輸入單注上限（不可超過本金）":"輸入正整數本金";const notes=data.texts.map(String).map(text=>text.trim()).filter(text=>text&&text!==title);return `<article class="result-card baccarat-input-card"><div class="result-head"><div><p>分析設定</p><h2>${escapeHtml(title)}</h2></div><span class="ready">步驟 2</span></div>${notes.length?`<div class="baccarat-input-notes">${notes.map(note=>`<p>${escapeHtml(note)}</p>`).join("")}</div>`:""}<form class="baccarat-input-form"><label for="baccaratValue">${escapeHtml(inputLabel)}</label><div><input id="baccaratValue" inputmode="numeric" pattern="[0-9]*" min="1" autocomplete="off" placeholder="${escapeHtml(placeholder)}" required autofocus><button type="submit">確認${escapeHtml(inputLabel)}</button></div></form>${actionMarkup(actions)}</article>`;}
function quickReplyActions(message){return (message.quickReply?.items||[]).map(item=>item.action).filter(action=>action?.type==="message").map(action=>({label:action.label||action.text,text:action.text}));}
function vipAccessChips(access){const values=String(access||"—").split(/[、,，·/]/).map(value=>value.trim()).filter(Boolean);return values.map(value=>`<span>${escapeHtml(value)}</span>`).join("");}
function vipResultCard(data,actions){const texts=data.texts.map(String).map(text=>text.trim()).filter(Boolean);const status=valueAfter(texts,"VIP狀態",valueAfter(texts,"權限狀態","—"));const websiteMember=texts.includes("OFA網站會員")||texts.includes("OFA 網站會員");const lineName=valueAfter(texts,"會員類型",valueAfter(texts,"LINE名稱","—"));const account=valueAfter(texts,"OFA帳號",valueAfter(texts,"3A帳號","尚未綁定"));const access=valueAfter(texts,"AI權限","—");const expires=valueAfter(texts,"到期時間",valueAfter(texts,"有效期間","—"));const remaining=valueAfter(texts,"剩餘時間","—");const updated=valueAfter(texts,"最後更新時間","—");const isActive=accessAllowed;const stateLabel=accessExpired?"會員權限已到期":isActive?"會員權限有效":"尚未開通使用權限";const safeActions=actions.filter(action=>!["返回首頁","VIP","刷新VIP"].includes(action.text));return `<article class="result-card vip-result-card"><header class="vip-member-head"><div><p>會員權限</p><h2>會員權限總覽</h2></div><span class="vip-state ${isActive?"is-active":"is-inactive"}"><i></i>${escapeHtml(stateLabel)}</span></header><section class="vip-status"><span>會員資格</span><strong>${escapeHtml(status)}</strong><small>${escapeHtml(remaining==="—"?access:remaining)}</small></section><div class="vip-time-grid"><div><span>剩餘時間</span><strong>${escapeHtml(remaining)}</strong></div><div><span>有效期限</span><strong>${escapeHtml(expires)}</strong></div></div><section class="vip-access-panel"><div><b>已開通功能</b><small>目前帳號可使用的服務</small></div><div class="vip-access-chips">${vipAccessChips(access)}</div></section><div class="vip-detail-grid"><div><span>${websiteMember?"會員類型":"LINE 會員"}</span><strong>${escapeHtml(lineName)}</strong></div><div><span>${websiteMember?"OFA":"3A"} 帳號</span><strong>${escapeHtml(account)}</strong></div></div><div class="vip-updated">資料更新時間 ${escapeHtml(updated)}</div>${actionMarkup(safeActions)}</article>`;}
function lottery539History(texts){const records=[];for(let index=1;index<=3;index+=1){const labelIndex=texts.indexOf(`近期開獎 ${index}`);if(labelIndex<0)continue;const value=texts[labelIndex+1]||"";if(value.includes("｜")){const [date,numbers=""]=value.split("｜");records.push({date,numbers:numbers.split(/[、·\s]+/).filter(Boolean)});continue;}const numbers=texts[labelIndex+2]||"";records.push({date:value,numbers:numbers.split(/[、·\s]+/).filter(value=>/^\d{2}$/.test(value))});}return records;}
function lottery539NumberChips(value,className=""){return String(value||"").split(/[、·\s]+/).filter(value=>/^\d{2}$/.test(value)).map(number=>`<i class="${className}">${escapeHtml(number)}</i>`).join("")||'<span class="ui-empty-inline">暫無資料</span>';}
function lottery539ResultCard(data,actions){
  const texts=data.texts.map(String).map(text=>text.trim()).filter(Boolean);
  const date=valueAfter(texts,"預測日期","—");
  const groupHint=label=>texts[texts.indexOf(label)+2]||"預測其中剛好開出一碼";
  const groups=[
    {label:"孤支",hint:"單號",value:valueAfter(texts,"孤支",valueAfter(texts,"座車單號","資料不足")),style:" lone-pick"},
    ...(texts.includes("二中一") && texts.includes("三中一") ? [
      {label:"二中一",hint:groupHint("二中一"),value:valueAfter(texts,"二中一"),style:""},
      {label:"三中一",hint:groupHint("三中一"),value:valueAfter(texts,"三中一"),style:""},
    ] : []),
    {label:"推薦 2 星號碼",hint:"兩碼同時開出",value:valueAfter(texts,"推薦 2 星號碼"),style:" pair-pick"},
    ...(texts.includes("推薦 5 碼") && texts.includes("三期內可用") ? [
      {label:"推薦 5 碼",hint:groupHint("推薦 5 碼"),value:valueAfter(texts,"推薦 5 碼"),style:" pair-pick"},
      {label:"三期內可用",hint:groupHint("三期內可用"),value:valueAfter(texts,"三期內可用"),style:" pair-pick"},
    ] : []),
  ];
  const picks=groups.map(({label,hint,value,style})=>`<section class="lottery539-pick${style}"><h3>${label}</h3><div class="lottery539-pick-numbers">${lottery539NumberChips(value,"prediction")}</div><small>${escapeHtml(hint)}</small></section>`).join("");
  const streakLabel=texts.includes("近 5 期連開")?"近 5 期連開":"近期連開";
  const joint=valueAfter(texts,"近 5 期聯開","");
  const evidence=[streakLabel, ...(joint && joint!=="沒有重複同開的號碼組合" ? ["近 5 期聯開"] : []), "歷史樣本"]
    .filter(label=>texts.includes(label))
    .map(label=>`<small><b>${label}</b> ${escapeHtml(valueAfter(texts,label))}</small>`).join("");
  const updated=texts.find(text=>text.startsWith("最後更新 "))?.slice(5)||"—";
  const history=lottery539History(texts);
  const fixedActions=actions.filter(action=>!/(重新分析|重新推薦)/.test(String(action.text||action.label||"")));
  return `<article class="result-card lottery539-result-card"><header class="lottery539-head"><div><p>今彩 539</p><h2>今彩 539 推薦</h2></div><span class="lottery539-ai-lock">近期訊號</span></header><section class="lottery539-prediction"><span>預測日期 ${escapeHtml(date)}</span><div class="lottery539-pick-grid">${picks}</div>${evidence}</section>${history.length?`<section class="lottery539-history"><div><b>近期開獎紀錄</b></div>${history.map(record=>`<article><span>${escapeHtml(record.date)}</span><div>${record.numbers.map(number=>`<i>${escapeHtml(number)}</i>`).join("")}</div></article>`).join("")}</section>`:""}<div class="vip-updated">最後更新 ${escapeHtml(updated)}<br>歷史訊號供參考。每期獨立開獎。</div>${actionMarkup(fixedActions)}</article>`;
}
function mbRankPicks(texts,label,pickCount){const recommendationIndex=texts.findIndex(text=>/期 AI推薦$/.test(text));const start=texts.findIndex((text,index)=>index>recommendationIndex&&text===`${label}推薦`);if(start<0)return[];const end=texts.findIndex((text,index)=>index>start&&/^(?:冠軍|亞軍|季軍)推薦$/.test(text));const limit=Math.max(3,Math.min(6,Number(pickCount)||Number(mbSelection.count)||6));return [...new Set(texts.slice(start+1,end<0?texts.length:end).filter(value=>/^(?:10|[1-9])$/.test(value)))].slice(0,limit);}
function mbNumberChips(numbers){return numbers.map(number=>`<i data-number="${number}">${number}</i>`).join("");}
function mbRecentRecords(texts){const start=texts.indexOf("最近 3 場開獎");const end=texts.findIndex((text,index)=>index>start&&/期 AI推薦$/.test(text));if(start<0)return[];const section=texts.slice(start+1,end<0?texts.length:end);const records=[];for(let index=0;index<section.length;index+=1){if(!/^\d+期$/.test(section[index]))continue;const record={period:section[index],summary:section[index+1]||"",champion:"—",runnerUp:"—",third:"—"};for(let cursor=index+2;cursor<section.length&&!/^\d+期$/.test(section[cursor]);cursor+=1){if(section[cursor]==="冠軍"&&section[cursor+1])record.champion=section[cursor+1];if(section[cursor]==="亞軍"&&section[cursor+1])record.runnerUp=section[cursor+1];if(section[cursor]==="季軍"&&section[cursor+1])record.third=section[cursor+1];}records.push(record);}return records.slice(0,3);}
function mbHistoryMarkup(records){if(!records.length)return"";return `<section class="mb-history"><div class="metric-title"><b>最近 3 場開獎</b><span>該賽道歷史紀錄</span></div>${records.map(record=>`<article><div><strong>${escapeHtml(record.period)}</strong><small>${escapeHtml(record.summary)}</small></div><div class="mb-history-ranks"><span><em>冠</em>${mbNumberChips([record.champion])}</span><span><em>亞</em>${mbNumberChips([record.runnerUp])}</span><span><em>季</em>${mbNumberChips([record.third])}</span></div></article>`).join("")}</section>`;}
function sportsResultCarousel(messages){const cards=[];messages.forEach(message=>{const bubbles=message?.contents?.type==="carousel"?message.contents.contents:[message.contents];bubbles.filter(Boolean).forEach(bubble=>{const data=walk(bubble);const texts=data.texts.map(String).map(text=>text.trim()).filter(text=>text&&!/^BLACKDOMAIN/i.test(text));const title=message.altText||texts.shift()||"體育AI分析";cards.push({title,body:genericResultBody(texts)});});});if(cards.length<2)return"";return `<p class="sports-timezone">賽事時間依資料來源顯示・台灣時間（UTC+8）</p><section class="sports-carousel" data-sports-index="0"><div class="sports-game-tabs" role="tablist">${cards.map((card,index)=>`<button role="tab" aria-selected="${index===0}" data-sports-game="${index}" class="${index===0?"active":""}">第 ${index+1} 場</button>`).join("")}</div><div class="sports-slides">${cards.map((card,index)=>`<article class="result-card sports-slide${index===0?" active":""}" data-sports-slide="${index}"><div class="result-head"><div><p>賽事分析</p><h2>${escapeHtml(card.title)}</h2></div><span class="ready">第 ${index+1}/${cards.length} 場</span></div><div class="professional-result">${card.body}</div></article>`).join("")}</div><div class="sports-pager"><button data-sports-move="prev" disabled>上一場</button><span><b>1</b> / ${cards.length}</span><button data-sports-move="next">下一場</button></div></section>`;}
function showSportsGame(index){const carousel=document.querySelector(".sports-carousel");if(!carousel)return;const total=carousel.querySelectorAll("[data-sports-slide]").length;const current=Math.max(0,Math.min(Number(index)||0,total-1));carousel.dataset.sportsIndex=String(current);carousel.querySelectorAll("[data-sports-slide]").forEach((slide,position)=>slide.classList.toggle("active",position===current));carousel.querySelectorAll("[data-sports-game]").forEach((tab,position)=>{tab.classList.toggle("active",position===current);tab.setAttribute("aria-selected",String(position===current));});carousel.querySelector(".sports-pager span b").textContent=String(current+1);carousel.querySelector('[data-sports-move="prev"]').disabled=current===0;carousel.querySelector('[data-sports-move="next"]').disabled=current===total-1;carousel.scrollIntoView({behavior:"smooth",block:"start"});}
function mbResultCard(message,data){const texts=data.texts.map(String).map(text=>text.trim()).filter(Boolean);const alt=String(message.altText||"");const track=mbTracks.find(entry=>alt.includes(entry.name)||texts.some(text=>text.includes(entry.name)))||mbSelection.track;const count=Number(alt.match(/([3-6])碼/)?.[1]||mbSelection.count||0);const unavailable=texts.includes("資料狀態")&&!texts.some(text=>/期 AI推薦$/.test(text));if(unavailable){const state=valueAfter(texts,"資料狀態","同步中");const detail=texts.find(text=>/資料|同步|推薦/.test(text)&&text.length>12)||"即時資料尚未完成同步，暫不使用不完整資料推薦。";return `<article class="result-card mb-result-card"><div class="result-head"><div><p>彈珠分析</p><h2>${escapeHtml(track?.name||"MB彈珠")}</h2></div><span class="ready is-waiting">同步中</span></div><section class="mb-data-wait"><b>${escapeHtml(state)}</b><p>${escapeHtml(detail)}</p></section><div class="result-actions"><button class="operation-button primary" data-mb-restart>重新選擇</button></div></article>`;}
const period=valueAfter(texts,"預測期號","等待下一期");const updated=valueAfter(texts,"最後同步","—");const settlement=valueAfter(texts,"自動結算","");const history=mbRecentRecords(texts);const ranks=[{label:"冠軍",className:"champion"},{label:"亞軍",className:"runner-up"},{label:"季軍",className:"third"}].map(rank=>({...rank,picks:mbRankPicks(texts,rank.label,count)}));return `<article class="result-card mb-result-card"><div class="result-head"><div><p>彈珠分析</p><h2>${escapeHtml(track?.name||"MB彈珠")} · ${escapeHtml(count||"—")}碼</h2></div><span class="ready">${settlement?"自動更新":"分析完成"}</span></div>${track?`<div class="mb-result-track"><img src="${track.image}" alt="${track.name}"><div><span>分析賽道</span><strong>${track.name}</strong></div></div>`:""}<div class="mb-period"><span>預測期號</span><strong>${escapeHtml(period)}</strong><small>最後同步 ${escapeHtml(updated)}</small></div>${settlement?`<div class="mb-settlement"><i>✓</i><span><b>本場已自動結算</b>${escapeHtml(settlement)}</span></div>`:""}<section class="mb-ranking"><div class="metric-title"><b>AI 定位推薦</b><span>冠、亞、季軍</span></div>${ranks.map(rank=>`<div class="mb-rank-row ${rank.className}"><strong>${rank.label}</strong><span>${mbNumberChips(rank.picks)}</span></div>`).join("")}</section><div class="mb-period-notice"><i>✓</i><span><b>請核對預測期號</b>是否與平台相同</span><em>下一場自動分析</em></div>${mbHistoryMarkup(history)}<p class="mb-disclaimer">依該賽道最新資料進行名次定位分析，僅供娛樂參考。</p><div class="result-actions"><button class="operation-button primary" data-mb-restart>重新選擇賽道與碼數</button></div></article>`;}
function messageBelongsToActiveOperation(message){if(!activeOperation)return false;const data=message.type==="text"?{texts:[message.text]}:walk(message.contents);const content=[message.altText,...(data.texts||[])].filter(Boolean).join(" ");const {categoryKey,item}=activeOperation;if(categoryKey==="baccarat")return /百家樂|牌路|本房牌路統計|\bDG\b|\bMT\b|歐博|\bT9\b/.test(content);if(categoryKey==="atg")return /AI推薦房|推薦房號|房間數據|電子|戰神|賽特|古神|巴風特|虎小妹|赤三國|本次推薦已停止|已取消推薦|目前沒有可推薦的空房/.test(content)&&(!/戰神賽特[12]|古神巴風特|虎小妹|赤三國/.test(content)||content.includes(item.fullName||item.name));if(categoryKey==="lottery"){if(item.id==="mb")return /MB|彈珠|號碼/.test(content);if(item.id==="539")return /539|今彩|預測號碼/.test(content);}if(categoryKey==="sports")return new RegExp(`\\b${item.name}\\b|體育|賽事|比分`).test(content);return true;}
function abSelectionCard(title,actions){
  return `<article class="result-card"><div class="result-head"><h2>${escapeHtml(title)}</h2></div>${actionMarkup(actions)}</article>`;
}
function resultCard(message){const data=message.type==="text"?{texts:[message.text],actions:[],images:[]}:walk(message.contents);const rawTexts=data.texts.map(String).map(text=>text.trim()).filter(text=>text&&!/^BLACKDOMAIN/i.test(text));const texts=[...new Set(rawTexts)];const allActions=[...data.actions,...quickReplyActions(message)];const uniqueActions=[...new Map(allActions.filter(action=>action.text||action.uri).map(action=>[action.text||action.uri,action])).values()].filter(action=>!/^返回首頁$/.test(action.text||""));const roomSelection=/^(DG|MT|歐博|T9)(?: (一般百家樂|急速百家樂))?\s*房號選擇$/i.exec(String(message.altText||""));if(roomSelection)return baccaratRoomSelectionCard(roomSelection[1].toUpperCase(),uniqueActions,roomSelection[2]);if(/^歐博百家樂選擇玩法$/.test(message.altText||""))return abSelectionCard(message.altText,uniqueActions);if(/本金|單注上限/.test(String(message.altText||"")))return baccaratInputCard(message,{...data,texts:rawTexts},uniqueActions.slice(0,8));if(/^MB彈珠AI/.test(String(message.altText||"")))return mbResultCard(message,{...data,texts:rawTexts});const actions=uniqueActions.slice(0,8);if(message.altText==="539AI"&&texts.includes("推薦 2 星號碼"))return lottery539ResultCard({...data,texts:rawTexts},actions);if(message.altText==="AI推薦房"||texts.includes("推薦房號"))return recommendationCard({...data,texts},actions);if(message.altText==="百家樂AI 分析結果"||texts.includes("本房牌路統計"))return baccaratResultCard({...data,texts:rawTexts},actions,message.baccaratRoad);if(message.altText==="VIP中心"||message.altText==="免費權限"||texts.includes("VIP狀態")||texts.includes("權限狀態"))return vipResultCard({...data,texts:rawTexts},actions);const title=message.altText||texts.shift()||"AI 分析結果";const image=data.images[0]?`<div class="result-image"><img src="${escapeHtml(data.images[0])}" alt=""></div>`:"";return `<article class="result-card">${image}<div class="result-head"><div><p>分析資料</p><h2>${escapeHtml(title)}</h2></div><span class="ready">資料回覆</span></div><div class="professional-result">${genericResultBody(texts)}</div>${actionMarkup(actions)}</article>`;}
function localizeResultLabels(target){const labels={"AI RECOMMENDED ROOM":"AI推薦結果","BACCARAT AI ANALYSIS":"百家樂分析結果","分析資料":"分析完成"};target.querySelectorAll(".result-head p").forEach(element=>{element.textContent=labels[element.textContent]||element.textContent;});}
function showAnalysisState(title,detail,{error=false}={}){const stage=document.querySelector("#analysisStage");if(!stage)return;stage.classList.toggle("has-error",error);const heading=stage.querySelector("h2");const copy=stage.querySelector("p");if(heading)heading.textContent=title;if(copy)copy.textContent=detail;}
function electronicRecommendationState(message){const data=message.type==="text"?{texts:[message.text]}:walk(message.contents);const texts=[message.altText,...(data.texts||[])].filter(Boolean);if(texts.some(text=>/^(房間數據(?:仍在)?整理中|即時房間數據同步中)$/.test(text)))return "waiting";if(texts.some(text=>/^(本次推薦已停止|已取消推薦|目前沒有可推薦的空房)$/.test(text)))return "stopped";if(message.altText==="AI推薦房"||texts.includes("推薦房號"))return "complete";return null;}
function renderResults(messages,{enforceScope=false,automatic=false}={}){
  const target=document.querySelector("#result");if(!target)return false;
  const incoming=Array.isArray(messages)?messages:[messages];
  let list=enforceScope?incoming.filter(messageBelongsToActiveOperation):incoming;
  if(!list.length){if(!automatic)showAnalysisState("尚未取得分析結果","資料回覆格式異常，請返回上一頁後重新進入。",{error:true});return false;}
  if(activeOperation?.categoryKey==="atg"){
    const terminal=list.filter(message=>["complete","stopped"].includes(electronicRecommendationState(message)));
    const waiting=list.filter(message=>electronicRecommendationState(message)==="waiting");
    if(!terminal.length&&waiting.length){
      // A waiting acknowledgement is not a result. Keep the stage mounted:
      // both result recovery and the client deadline depend on its presence.
      if(activeOperation.recommendationState==="complete"||activeOperation.recommendationState==="stopped"||activeOperation.mode!=="recommend")return false;
      activeOperation.recommendationState="waiting";
      setAnalysisFlowStep(2);
      showAnalysisState("房間數據整理中","正在確認即時空房與 RTP，取得推薦房號後會自動顯示；最長等待 90 秒。");
      target.innerHTML=actionMarkup([{label:"取消推薦",text:"取消推薦"},{label:"返回首頁",text:"返回首頁"}]);
      return true;
    }
    if(terminal.length){
      list=terminal;
      activeOperation.recommendationState=electronicRecommendationState(terminal.at(-1));
      if(activeOperation.recommendationState==="stopped"){
        activeOperation.mode="recommend-timeout";
        setAnalysisFlowStep(2);
        document.querySelector("#analysisStage")?.remove();
        const message=terminal.at(-1);const data=message.type==="text"?{texts:[message.text],actions:[]}:walk(message.contents);
        const texts=data.texts.map(String).filter(text=>text&&!/^BLACKDOMAIN/i.test(text));
        target.innerHTML=`<section class="result-view"><article class="result-card"><div class="result-head"><div><p>推薦狀態</p><h2>${escapeHtml(message.altText||"本次推薦已停止")}</h2></div><span>已停止</span></div>${genericResultBody(texts)}${actionMarkup([...(data.actions||[]),...quickReplyActions(message)].slice(0,8))}</article></section>`;
        return true;
      }
    }
  }
  const flowContent=list.map(message=>[message.altText,...walk(message.type==="text"?null:message.contents).texts,message.text].filter(Boolean).join(" ")).join(" ");
  const waitingAb=list.find(message=>/^(?:歐博|T9)\s*(?:等待即時桌況|即時資料同步中)$/.test(message.altText||""));
  if(waitingAb){
    setAnalysisFlowStep(2);
    document.querySelector("#analysisStage")?.remove();
    const lines=walk(waitingAb.contents).texts.filter(text=>text!==waitingAb.altText&&!/^BLACKDOMAIN/i.test(text));
    target.innerHTML=`<article class="result-card" data-ab-waiting role="status"><div class="result-head"><h2>${escapeHtml(waitingAb.altText)}</h2></div>${genericResultBody(lines)}${actionMarkup(quickReplyActions(waitingAb))}</article>`;
    return true;
  }
  const flowStep=activeOperation?.categoryKey==="baccarat"?(/房號選擇|選擇遊戲|選擇玩法/.test(flowContent)?1:/本房牌路統計|百家樂AI 分析結果/.test(flowContent)?3:2):3;
  setAnalysisFlowStep(flowStep);
  const automaticBaccarat=automatic&&activeOperation?.categoryKey==="baccarat"&&!target.querySelector("[data-ab-waiting]");
  document.querySelector("#analysisStage")?.remove();
  const roundNotice=automaticBaccarat?'<div class="round-update" role="status"><i>✓</i><div><b>本局已結算</b><span>下一局分析已自動更新</span></div></div>':"";
  const sportsCarousel=activeOperation?.categoryKey==="sports"?sportsResultCarousel(list):"";
  target.innerHTML=`<section class="result-view${automaticBaccarat?" automatic-round-update":""}">${roundNotice}<div class="result-view-heading"><h2>${/選擇遊戲|選擇玩法|房號選擇/.test(flowContent)?"選擇項目":"分析結果"}</h2><p>${automaticBaccarat?"下一局最新分析":"本次最新資料"}</p></div>${sportsCarousel||list.map(resultCard).join("")}</section>`;
  localizeResultLabels(target);
  target.querySelectorAll(".bead-road-scroll").forEach(board=>{board.scrollLeft=board.scrollWidth;});
  if(activeOperation?.categoryKey==="baccarat"&&list.some(message=>{const data=message.type==="text"?{texts:[message.text]}:walk(message.contents);return (data.texts||[]).includes("本房牌路統計");}))document.querySelector("#baccaratForm")?.remove();
  if(automaticBaccarat)toast("本局已結算","下一局分析已自動完成");
  target.scrollIntoView({behavior:"smooth",block:"start"});return true;
}
async function send(text,{showBusy=true,silent=false,retryCount=0}={}){if(!text)return false;const revision=routeRevision;if(showBusy)loading.hidden=false;const controller=new AbortController();const requestTimeout=setTimeout(()=>controller.abort(),25_000);try{const response=await fetch("/api/web/command",{method:"POST",headers:{"content-type":"application/json","x-portal-build":PORTAL_BUILD,"x-blackdomain-portal":"1"},cache:"no-store",body:JSON.stringify({text}),signal:controller.signal});if(response.status===401){authenticated=false;renderLogin();return false;}if(!response.ok)throw new Error(`HTTP ${response.status}`);const data=await response.json();if(revision!==routeRevision)return false;if(!silent&&data.messages?.length)renderResults(data.messages);else if(!silent){showAnalysisState("正在等待即時資料","取得資料後會自動顯示，您可以先切換到遊戲頁面。",{error:false});toast("等待最新資料","取得資料後會自動顯示在目前頁面");}return true;}catch(error){console.error("Portal command failed",error);const recoveringElectronic=revision===routeRevision&&activeOperation?.categoryKey==="atg"&&activeOperation?.mode==="recommend";if(recoveringElectronic&&retryCount<2){await new Promise(resolve=>setTimeout(resolve,1500*(retryCount+1)));if(revision!==routeRevision)return false;return send(text,{showBusy,silent,retryCount:retryCount+1});}if(revision===routeRevision&&!silent){if(recoveringElectronic){showAnalysisState("即時資料連線恢復中","推薦請求會自動補送，連線恢復後顯示結果。",{error:false});toast("正在恢復連線","不需要重新點擊推薦");recoverElectronicRecommendation();}else{showAnalysisState(error.name==="AbortError"?"資料回覆逾時":"資料讀取失敗","請返回上一頁後重新進入，不需要持續等待。",{error:true});toast("資料讀取失敗","目前不會無限停在分析中");}}return false;}finally{clearTimeout(requestTimeout);if(showBusy)loading.hidden=true;}}
document.addEventListener("click",event=>{const installHelp=event.target.closest("[data-install-help]");if(installHelp){installPwa();return;}const sportsGame=event.target.closest("[data-sports-game]");if(sportsGame){event.preventDefault();showSportsGame(Number(sportsGame.dataset.sportsGame));return;}const sportsMove=event.target.closest("[data-sports-move]");if(sportsMove){event.preventDefault();const carousel=sportsMove.closest(".sports-carousel");const current=Number(carousel?.dataset.sportsIndex)||0;showSportsGame(current+(sportsMove.dataset.sportsMove==="next"?1:-1));return;}const trackButton=event.target.closest("[data-mb-track]");if(trackButton){event.preventDefault();renderMbCountPicker(trackButton.dataset.mbTrack);return;}const countButton=event.target.closest("[data-mb-count]");if(countButton){event.preventDefault();renderMbConfirmation(Number(countButton.dataset.mbCount));return;}const startButton=event.target.closest("[data-mb-start]");if(startButton){event.preventDefault();startMbAnalysis();return;}const mbBack=event.target.closest("[data-mb-back]");if(mbBack){event.preventDefault();if(mbBack.dataset.mbBack==="counts"&&mbSelection.track)renderMbCountPicker(mbSelection.track.id);else renderMbTrackPicker();return;}const mbRestart=event.target.closest("[data-mb-restart]");if(mbRestart){event.preventDefault();renderMbTrackPicker();return;}const route=event.target.closest("[data-go]");if(route){event.preventDefault();if(normalizePath(route.dataset.go)==="/portal")stopMonitoringAndGoHome();else navigate(route.dataset.go);return;}const command=event.target.closest("[data-command]");if(command){event.preventDefault();if((command.dataset.command==="重新推薦"||command.dataset.command==="AI推薦房")&&restartElectronicRecommendation())return;send(command.dataset.command);}});
document.addEventListener("submit",async event=>{if(event.target.matches(".baccarat-room-form")){event.preventDefault();const form=event.target;const input=form.elements.room;const room=input.value.trim().toUpperCase();const {pattern,example}=baccaratRoomFormat(form.dataset.platform,form.dataset.variant);if(!pattern.test(room)){toast("房號格式錯誤",`請輸入完整房號，例如 ${example}`);input.focus();return;}await send(room);return;}if(event.target.matches(".admin-direct-watch-form")){event.preventDefault();const form=event.target;const gameName=form.elements.gameName.value;const roomNumber=Number(form.elements.roomNumber.value);const limits={戰神賽特1:1300,戰神賽特2:4000,古神巴風特:1000,虎小妹:3000,赤三國:200};if(!Number.isInteger(roomNumber)||roomNumber<1||roomNumber>limits[gameName]){toast("房號格式錯誤",`請輸入 1～${limits[gameName]} 的整數`);form.elements.roomNumber.focus();return;}const action=event.submitter?.value||"watch";const buttons=form.querySelectorAll("button");buttons.forEach(button=>{button.disabled=true;});try{if(action==="search"){const query=new URLSearchParams({gameName,roomNumber:String(roomNumber)});const response=await fetch(`/api/web/admin/electronic-room?${query}`,{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||`HTTP ${response.status}`);const target=document.querySelector("#adminRoomSearchResult");const records=Array.isArray(data.records)?data.records:[];if(target)target.innerHTML=`<div class="admin-room-search-heading"><b>${escapeHtml(gameName)} ${escapeHtml(roomNumber)} 房</b><span>共 ${escapeHtml(records.length)} 筆特色紀錄</span></div>${featureAuditMarkup(records)}`;toast("搜尋完成",records.length?`找到 ${records.length} 筆特色紀錄`:"目前沒有特色紀錄");}else{const response=await fetch("/api/web/admin/electronic-watch",{method:"POST",headers:{"content-type":"application/json","x-blackdomain-portal":"1"},body:JSON.stringify({gameName,roomNumber})});const data=await response.json();if(!response.ok)throw new Error(data.error||`HTTP ${response.status}`);toast("已開始指定偵測",`${gameName} ${roomNumber} 房`);await refreshAdminMonitor();}}catch(error){toast(action==="search"?"搜尋失敗":"無法開始偵測",error.message);}finally{buttons.forEach(button=>{button.disabled=false;});}return;}if(!event.target.matches(".baccarat-input-form"))return;event.preventDefault();const input=event.target.querySelector("input");const value=input.value.trim();if(!/^\d+$/.test(value)||Number(value)<=0){toast("輸入格式錯誤","請輸入大於 0 的正整數");input.focus();return;}setAnalysisFlowStep(2);send(value);input.value="";});
addEventListener("popstate",()=>{if(adminMonitorTimer){clearInterval(adminMonitorTimer);adminMonitorTimer=null;}currentPath=normalizePath(location.pathname);activeOperation=null;routeRevision+=1;renderRoute();});
document.addEventListener("visibilitychange",()=>{document.body.toggleAttribute("data-core-background",document.hidden);});
async function withSyncDeadline(ms, request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await request(controller.signal); }
  finally { clearTimeout(timer); }
}
let baccaratSyncInFlight=false;
async function syncActiveBaccarat() {
  const operation = activeOperation;
  if (!authenticated || operation?.categoryKey !== "baccarat" || baccaratSyncInFlight) return;
  baccaratSyncInFlight = true;
  try {
    const result = await withSyncDeadline(10000, async signal => {
      const response = await fetch("/api/web/sync", { method:"POST", headers:{"x-blackdomain-portal":"1"}, cache:"no-store", signal });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    });
    if (operation === activeOperation && result.advanced) void refreshRuntimeAccess();
  } catch (error) {
    if (operation === activeOperation) setConnection("connecting","重新同步中");
    console.error("Baccarat synchronization failed",error);
  } finally { baccaratSyncInFlight = false; }
}
setInterval(syncActiveBaccarat,15_000);
function resumeBaccaratSync() {
  if (document.hidden || !authenticated || activeOperation?.categoryKey !== "baccarat") return;
  void refreshRuntimeAccess();
  void syncActiveBaccarat();
}
document.addEventListener("visibilitychange", resumeBaccaratSync);
for (const name of ["pageshow", "focus", "online"]) window.addEventListener(name, resumeBaccaratSync);
let accessRefreshInFlight=false;
function recoverBaccaratResult(entries, operation, lastEventId){
  if(operation!==activeOperation||operation?.categoryKey!=="baccarat"||operation.lastBaccaratEventId!==lastEventId||!Array.isArray(entries))return;
  const currentRoom=document.querySelector(".baccarat-result-card .baccarat-room-identity h2")?.textContent;
  const waitingText=document.querySelector("#result")?.textContent || "";
  const waitingRoom=/([A-Z0-9]+(?:-L)?)\s+(?:目前尚未收到新的即時桌況|尚未收到最新桌況)/i.exec(waitingText)?.[1];
  const displayedRoom=currentRoom || (waitingRoom && operation.item?.command ? operation.item.command + " " + waitingRoom : null);
  if(!displayedRoom)return;
  const entry=entries.slice().reverse().find(candidate=>candidate.replayable===true
    && Number(candidate.at)>=operation.startedAt
    && candidate.messages?.some(message=>Array.isArray(message.baccaratRoad)&&walk(message.contents).texts.includes(displayedRoom)));
  if(!entry||entry.id===lastEventId)return;
  if(renderResults(entry.messages,{enforceScope:true,automatic:true}))operation.lastBaccaratEventId=entry.id;
}
async function refreshRuntimeAccess(){if(!authenticated||accessRefreshInFlight)return;const operation=activeOperation;const lastEventId=operation?.lastBaccaratEventId;accessRefreshInFlight=true;try{const {response,value}=await withSyncDeadline(10000,async signal=>{const response=await fetch("/api/web/me",{cache:"no-store",signal});return {response,value:response.ok?await response.json():null};});if(response.status===401){authenticated=false;renderLogin();return;}if(!response.ok){setConnection("connecting","權限確認中");return;}if(value.authenticated===false){authenticated=false;accessAllowed=false;clearPortalSession();renderLogin();return;}if(value.authenticated!==true||typeof value.accessAllowed!=="boolean")return;applyRuntimeAccess(value,{rerender:true});recoverBaccaratResult(value.messages,operation,lastEventId);}catch(error){console.error("Portal access refresh failed",error);}finally{accessRefreshInFlight=false;}}
setInterval(refreshRuntimeAccess,5_000);
async function recoverElectronicRecommendation(){if(!authenticated||electronicRecoveryInFlight||activeOperation?.categoryKey!=="atg"||activeOperation?.mode!=="recommend"||!document.querySelector("#analysisStage"))return;if(Date.now()-Number(activeOperation.startedAt||0)<4_000)return;const operation=activeOperation;const revision=routeRevision;electronicRecoveryInFlight=true;try{const response=await fetch("/api/web/me",{cache:"no-store"});if(operation!==activeOperation||revision!==routeRevision||activeOperation.mode!=="recommend"||!document.querySelector("#analysisStage"))return;if(response.status===401){authenticated=false;renderLogin();return;}if(!response.ok)return;const value=await response.json();if(operation!==activeOperation||revision!==routeRevision||activeOperation.mode!=="recommend"||!document.querySelector("#analysisStage"))return;const entries=Array.isArray(value.messages)?value.messages:[];const latest=[...entries].reverse().find(entry=>Number(entry.at)>Number(activeOperation.startedAt||0)&&(entry.messages||[]).some(message=>["complete","stopped"].includes(electronicRecommendationState(message))&&messageBelongsToActiveOperation(message)))?.messages||[];if(latest.length)renderResults(latest,{enforceScope:true,automatic:true});}catch(error){console.error("Electronic recommendation recovery failed",error);}finally{electronicRecoveryInFlight=false;}}
setInterval(recoverElectronicRecommendation,5_000);
const ELECTRONIC_CLIENT_TIMEOUT_MS=95_000;
function expireElectronicRecommendation(){if(!authenticated||activeOperation?.categoryKey!=="atg"||activeOperation?.mode!=="recommend"||!document.querySelector("#analysisStage"))return;if(Date.now()-Number(activeOperation.startedAt||0)<ELECTRONIC_CLIENT_TIMEOUT_MS)return;renderResults({type:"text",altText:"本次推薦已停止",text:"目前沒有取得足夠的即時空房與 RTP 資料，請稍後再試。",quickReply:{items:[{action:{type:"message",label:"重新推薦",text:"重新推薦"}},{action:{type:"message",label:"返回首頁",text:"返回首頁"}}]}});toast("推薦已停止","頁面不會繼續卡在分析中");}
setInterval(expireElectronicRecommendation,1_000);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)recoverElectronicRecommendation();});
document.addEventListener("keydown",event=>{if(!installDialog.hidden){if(event.key==="Escape"){event.preventDefault();closeInstallDialog();}if(event.key==="Tab"){const first=installClose,last=installConfirm;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}}});
logoutButton?.addEventListener("click", async () => {
  logoutButton.disabled = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("/api/web/logout", {
      method: "POST",
      headers: { "content-type": "application/json", "x-blackdomain-portal": "1" },
      body: "{}",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    clearPortalSession();
    location.replace("/portal/");
  } catch (error) {
    console.error("Portal logout failed", error);
    toast("登出未完成", "請確認網路連線後再試一次。");
    logoutButton.disabled = false;
  } finally {
    clearTimeout(timeout);
  }
});
installButton.addEventListener("click",installPwa);
installClose.addEventListener("click",closeInstallDialog);
installConfirm.addEventListener("click",closeInstallDialog);
installDialog.addEventListener("click",event=>{if(event.target===installDialog)closeInstallDialog();});
addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferredInstallPrompt=event;setInstallVisibility();});
addEventListener("appinstalled",()=>{deferredInstallPrompt=null;setInstallVisibility();toast("黑域AI安裝完成","現在可以從桌面直接開啟");});
addEventListener("online",()=>{if(document.querySelector(".offline-screen"))location.reload();else toast("網路已恢復","即時資料將繼續同步");});
addEventListener("offline",()=>{setConnection("offline","網路中斷");toast("網路連線中斷","不會使用快取資料產生分析");});
document.querySelectorAll("[data-icon]").forEach(node=>{node.innerHTML=PortalUI.icon(node.dataset.icon);});
setInstallVisibility();
if("serviceWorker" in navigator){addEventListener("load",()=>navigator.serviceWorker.register("/portal/sw.js",{scope:"/portal/",updateViaCache:"none"}).then(registration=>registration.update()).catch(error=>console.error("PWA registration failed",error)));}
function initializePortal(){return fetch("/api/web/me",{cache:"no-store"}).then(response=>{if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.json();}).then(value=>{if(typeof value.authenticated!=="boolean"||typeof value.accessAllowed!=="boolean")throw new Error("Invalid access response");return value;}).then(value=>{authenticated=Boolean(value.authenticated);if(!authenticated&&portalSessionToken)clearPortalSession();applyRuntimeAccess(value);resumeBaccaratSession=Boolean(value.activeBaccaratSession);resumeBaccaratPlatform=value.activeBaccaratPlatform||null;restoredMessages=Array.isArray(value.messages)?value.messages:[];currentPath=normalizePath(location.pathname);renderRoute();if(!authenticated)return;const events=new EventSource(eventStreamUrl());events.addEventListener("ready",()=>{setAccessIndicator();refreshRuntimeAccess();syncActiveBaccarat();});events.addEventListener("message",event=>{try{if(activeOperation&&(!event.lastEventId||event.lastEventId!==activeOperation.lastBaccaratEventId)&&renderResults(JSON.parse(event.data),{enforceScope:true,automatic:true})&&activeOperation.categoryKey==="baccarat")activeOperation.lastBaccaratEventId=event.lastEventId;}catch(error){console.error("Portal event parse failed",error);}});events.onerror=()=>setConnection("connecting","重新連線");}).catch(error=>{console.error("Portal initialization failed",error);authenticated=false;accessAllowed=false;if(!navigator.onLine)renderOffline();else renderAccessUnavailable();setTimeout(initializePortal,5000);});}
function renderAccessUnavailable(){setConnection("connecting","權限確認中");view.innerHTML=`<section class="screen offline-screen"><article><h1>正在重新確認會員權限</h1><span>服務暫時連線異常，系統會自動重試，請稍候。</span></article></section>`;}
initializePortal();
