// LumaHub 官方软件源 + 一人一码解锁验证（Cloudflare Worker + KV）
// 协议与 LumaHub 客户端对齐（main_personal.m 软件源解锁码 v1.36）：
//   源地址:   GET /source.json[?udid=XXX]
//             未解锁: apps 带 lock:1、无 downloadURL
//             已解锁(UDID 已绑定): 回填 downloadURL
//   解锁验证: GET /unlock?udid=XXX&code=YYY
//             成功 {"code":1,"msg":"解锁成功"} / 失败 {"code":0,"msg":"..."}
//             首次兑换把码绑定到该 UDID；同一 UDID 可重复兑换；
//             码已被别的 UDID 绑定则拒绝（一人一码）。
//   管理网页: GET /admin（输入管理密码，存浏览器 localStorage）
//   管理接口: 需请求头 Authorization: Bearer <ADMIN_TOKEN>（Worker Secret）
//             POST   /admin/codes          生成码 {"count":10,"cardType":"month"} 卡种 week7/month30/quarter90/half180/year365/permanent，过期从首次绑定起算
//             GET    /admin/codes          列出全部码及绑定状态
//             DELETE /admin/codes/<码>     作废码（同时解绑其 UDID）
//             POST   /admin/unbind         {"code":"..."} 只解绑不作废（换机用）
// KV 绑定名固定为 CODES（见 wrangler.toml / 说明.md）。

// ===== 源内容：改应用只改这里，重新部署即可 =====
const SOURCE = {
  name: "LumaHub 官方软件源",
  subtitle: "LumaHub 官方源",
  iconURL:
    "https://cdn.jsdelivr.net/gh/900pace-png/lumahub-source@main/icon_blue.png",
  message: "LumaHub 官方软件源",
  // payURL: "https://example.com/buy", // 可选：弹窗「获取解锁码」跳转，须 https
};

const APPS = [
  {
    name: "LumaHub",
    bundleIdentifier: "com.filefish.signtool",
    version: "3.11",
    versionDate: "2026-12-24",
    size: 4447213,
    iconURL:
      "https://cdn.jsdelivr.net/gh/900pace-png/lumahub-source@main/icon_blue.png",
    // 只在 UDID 已解锁时回填；未解锁响应里不会出现这个字段
    downloadURL:
      "https://github.com/900pace-png/lumahub-source/releases/download/v3.11/SignTool_v3.11_personal.ipa",
    localizedDescription: "LumaHub 官方版",
    category: "工具",
  },
];

// ===== 工具 =====
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // 源和解锁状态都不能被缓存，否则解锁后刷新拿不到 downloadURL
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });

const normCode = (s) => (s || "").trim().toUpperCase();
const normUdid = (s) => (s || "").trim().toUpperCase();
// UDID 形如 40 位十六进制或 00008101-001234567890ABCD，先宽松校验长度/字符
const validUdid = (s) => /^[0-9A-Z-]{8,64}$/.test(s);

function genCode() {
  // 去掉易混字符 0/O/1/I/L，格式 XXXX-XXXX-XXXX
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const isAdmin = (req, env) => {
  const token = env.ADMIN_TOKEN || "";
  const auth = req.headers.get("authorization") || "";
  return token.length >= 16 && timingSafeEqual(auth, `Bearer ${token}`);
};

// 卡种：天数，null=永久。过期从首次绑定起算，解绑不重置。
const CARD_TYPES = {
  week: { label: "周卡", days: 7 },
  month: { label: "月卡", days: 30 },
  quarter: { label: "季卡", days: 90 },
  half: { label: "半年卡", days: 180 },
  year: { label: "年卡", days: 365 },
  permanent: { label: "永久卡", days: null },
};
const cardOf = (rec) =>
  CARD_TYPES[rec && rec.cardType] || CARD_TYPES.permanent; // 旧码无卡种=永久
const isExpired = (rec) =>
  !!(rec && rec.expiresAt && Date.now() > Date.parse(rec.expiresAt));

// KV 结构：
//   code:<码>   -> {"udid":null|"XXX","revoked":false,"note":"","cardType":"month","createdAt":"...","boundAt":null,"expiresAt":null}
//   udid:<UDID> -> "<码>"（反查该设备是否已解锁）
async function isUdidUnlocked(env, udid) {
  if (!validUdid(udid)) return false;
  const code = await env.CODES.get(`udid:${udid}`);
  if (!code) return false;
  const rec = await env.CODES.get(`code:${code}`, "json");
  return !!rec && !rec.revoked && !isExpired(rec) && rec.udid === udid;
}

// ===== 路由 =====
async function handleSource(req, env, url) {
  const udid = normUdid(url.searchParams.get("udid"));
  const unlocked = await isUdidUnlocked(env, udid);
  const origin = url.origin;
  const apps = APPS.map((app) => {
    const { downloadURL, ...rest } = app;
    return unlocked
      ? { ...rest, lock: 1, downloadURL }
      : { ...rest, lock: 1 };
  });
  return json({ ...SOURCE, unlockURL: `${origin}/unlock`, apps });
}

async function handleUnlock(req, env, url) {
  const udid = normUdid(url.searchParams.get("udid"));
  const code = normCode(url.searchParams.get("code"));
  if (!validUdid(udid)) return json({ code: 0, msg: "UDID 无效，解锁失败" });
  if (!code) return json({ code: 0, msg: "解锁码不存在" });

  const rec = await env.CODES.get(`code:${code}`, "json");
  if (!rec || rec.revoked) return json({ code: 0, msg: "解锁码不存在" });
  if (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt))
    return json({ code: 0, msg: "解锁码已过期，解锁失败" });
  if (rec.udid && rec.udid !== udid)
    return json({ code: 0, msg: "解锁码已绑定其他设备，解锁失败" });

  if (!rec.udid) {
    rec.udid = udid;
    if (!rec.boundAt) rec.boundAt = new Date().toISOString(); // 首次绑定时间，解绑不重置
    const days = cardOf(rec).days;
    if (days && !rec.expiresAt)
      rec.expiresAt = new Date(
        Date.parse(rec.boundAt) + days * 86400000
      ).toISOString();
    await env.CODES.put(`code:${code}`, JSON.stringify(rec));
  }
  await env.CODES.put(`udid:${udid}`, code);
  return json({ code: 1, msg: "解锁成功" });
}

async function handleAdmin(req, env, url) {
  if (!isAdmin(req, env)) return json({ error: "unauthorized" }, 401);
  const path = url.pathname;

  if (req.method === "POST" && path === "/admin/codes") {
    const body = await req.json().catch(() => ({}));
    const cardType = CARD_TYPES[body.cardType] ? body.cardType : "permanent";
    const wanted = body.code
      ? [normCode(body.code)]
      : Array.from(
          { length: Math.min(Math.max(body.count || 1, 1), 500) },
          genCode
        );
    const created = [];
    for (const code of wanted) {
      if (!code) continue;
      if (await env.CODES.get(`code:${code}`)) continue; // 已存在跳过
      await env.CODES.put(
        `code:${code}`,
        JSON.stringify({
          udid: null,
          revoked: false,
          note: body.note || "",
          cardType,
          createdAt: new Date().toISOString(),
          boundAt: null,
          expiresAt: body.expiresAt || null,
        })
      );
      created.push(code);
    }
    return json({ created, cardType, cardLabel: CARD_TYPES[cardType].label });
  }

  if (req.method === "GET" && path === "/admin/codes") {
    const list = await env.CODES.list({ prefix: "code:" });
    const codes = [];
    for (const k of list.keys) {
      const rec = await env.CODES.get(k.name, "json");
      const card = cardOf(rec);
      codes.push({
        code: k.name.slice(5),
        ...rec,
        cardType: rec.cardType || "permanent",
        cardLabel: card.label,
        durationDays: card.days,
        expired: isExpired(rec),
        remainingDays: rec.expiresAt
          ? Math.max(0, Math.ceil((Date.parse(rec.expiresAt) - Date.now()) / 86400000))
          : null,
      });
    }
    return json({ codes });
  }

  if (req.method === "DELETE" && path.startsWith("/admin/codes/")) {
    const code = normCode(decodeURIComponent(path.slice("/admin/codes/".length)));
    const rec = await env.CODES.get(`code:${code}`, "json");
    if (!rec) return json({ error: "not found" }, 404);
    if (rec.udid) await env.CODES.delete(`udid:${rec.udid}`);
    rec.revoked = true;
    await env.CODES.put(`code:${code}`, JSON.stringify(rec));
    return json({ revoked: code });
  }

  if (req.method === "POST" && path === "/admin/unbind") {
    const body = await req.json().catch(() => ({}));
    const code = normCode(body.code);
    const rec = await env.CODES.get(`code:${code}`, "json");
    if (!rec) return json({ error: "not found" }, 404);
    if (rec.udid) await env.CODES.delete(`udid:${rec.udid}`);
    rec.udid = null; // boundAt/expiresAt 保留：过期从首次绑定起算，解绑不续期
    await env.CODES.put(`code:${code}`, JSON.stringify(rec));
    return json({ unbound: code });
  }

  return json({ error: "not found" }, 404);
}

// ===== 管理网页 /admin =====
// 密码只存浏览器 localStorage，请求时带 Authorization 头；页面本身不含密码。
const ADMIN_HTML = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LumaHub 解锁码管理</title>
<style>
body{font-family:-apple-system,system-ui,sans-serif;margin:0;padding:16px;background:#f2f4f8;color:#111}
.card{background:#fff;border-radius:16px;padding:16px;margin-bottom:14px;box-shadow:0 1px 4px rgba(0,0,0,.06)}
h1{font-size:20px;margin:4px 0 14px}h2{font-size:16px;margin:0 0 10px}
input,select{box-sizing:border-box;padding:11px;border:1px solid #d5dae3;border-radius:10px;font-size:16px;background:#fff}
#token{width:100%}#count{width:80px}#note{flex:1;min-width:120px}#search{width:100%;margin:10px 0}
button{padding:11px 16px;border:0;border-radius:10px;background:#2f7cf6;color:#fff;font-size:15px}
button.gray{background:#e8ecf3;color:#111}button.red{background:#e5484d}button:active{opacity:.75}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
#msg{white-space:pre-wrap;word-break:break-all;font-size:14px;color:#333}
table{width:100%;border-collapse:collapse;font-size:13px}
td,th{padding:8px 4px;border-bottom:1px solid #eef1f6;text-align:left;vertical-align:top;word-break:break-all}
.mono{font-family:ui-monospace,monospace;font-weight:600}
.tag{display:inline-block;padding:2px 8px;border-radius:99px;background:#e8f5e9;color:#1b7a2e}
.tag.used{background:#fff3e0;color:#b26a00}.tag.off{background:#fde8e8;color:#c62828}
.small{color:#778;font-size:12px}.ops button{padding:6px 10px;font-size:13px;margin:2px 2px 2px 0}
</style></head><body>
<h1>LumaHub 解锁码管理</h1>
<div class="card"><h2>管理密码</h2>
<input id="token" type="password" placeholder="输入管理密码" autocomplete="current-password">
<div class="row" style="margin-top:10px">
<button onclick="saveToken()">保存并查看列表</button>
<button class="gray" onclick="forgetToken()">清除保存的密码</button></div>
<p class="small">密码只保存在这台设备的浏览器里。</p></div>
<div class="card"><h2>生成解锁码</h2>
<div class="row"><input id="count" type="number" value="1" min="1" max="500">
<select id="cardType">
<option value="week">周卡 7天</option>
<option value="month" selected>月卡 30天</option>
<option value="quarter">季卡 90天</option>
<option value="half">半年卡 180天</option>
<option value="year">年卡 365天</option>
<option value="permanent">永久卡</option>
</select>
<input id="note" placeholder="备注（可选，如给谁）">
<button onclick="gen()">生成</button></div>
<p class="small">有效期从首次绑定设备那天起算，没绑定不计时。</p>
<p id="msg"></p></div>
<div class="card"><div class="row" style="justify-content:space-between">
<h2>全部解锁码</h2><button class="gray" onclick="load()">刷新</button></div>
<input id="search" placeholder="搜索解锁码 / 备注 / 设备 / 卡种" oninput="render()">
<div id="list"><p class="small">输入密码后点「保存并查看列表」。</p></div></div>
<script>
var KEY='lumahub_admin_token';
function tok(){return document.getElementById('token').value.trim();}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function api(method,path,body){
  return fetch(path,{method:method,headers:{'authorization':'Bearer '+tok(),'content-type':'application/json'},
    body:body?JSON.stringify(body):undefined}).then(function(r){
    return r.json().catch(function(){return{};}).then(function(j){
      if(r.status===401)throw new Error('管理密码不对');
      if(!r.ok)throw new Error(j.error||('请求失败 '+r.status));
      return j;});});
}
function saveToken(){localStorage.setItem(KEY,tok());load();}
function forgetToken(){localStorage.removeItem(KEY);document.getElementById('token').value='';show('已清除保存的密码');}
function show(t){document.getElementById('msg').textContent=t;}
function gen(){
  var n=parseInt(document.getElementById('count').value,10)||1;
  var note=document.getElementById('note').value.trim();
  show('生成中…');
  api('POST','/admin/codes',{count:n,note:note}).then(function(j){
    show('已生成 '+(j.created||[]).length+' 个：\\n'+(j.created||[]).join('\\n'));
    load();
  }).catch(function(e){show(e.message);});
}
var allCodes=[];
function load(){
  if(!tok()){show('先输入管理密码');return;}
  api('GET','/admin/codes').then(function(j){
    allCodes=(j.codes||[]).slice().sort(function(a,b){
      return String(b.createdAt||'').localeCompare(String(a.createdAt||''));});
    render();
  }).catch(function(e){show(e.message);});
}
function render(){
  var q=document.getElementById('search').value.trim().toLowerCase();
  var codes=allCodes.filter(function(c){
    if(!q)return true;
    return [c.code,c.note,c.udid,c.cardLabel,c.cardType].join(' ').toLowerCase().indexOf(q)>=0;
  });
  if(!allCodes.length){document.getElementById('list').innerHTML='<p class="small">还没有解锁码。</p>';return;}
  if(!codes.length){document.getElementById('list').innerHTML='<p class="small">没搜到，共 '+allCodes.length+' 个。</p>';return;}
  var h='<p class="small">共 '+allCodes.length+' 个'+(q?'，搜到 '+codes.length+' 个':'')+'</p>';
  h+='<table><tr><th>解锁码</th><th>状态</th><th>操作</th></tr>';
  codes.forEach(function(c){
    var st=c.revoked?'<span class="tag off">已作废</span>'
      :(c.expired?'<span class="tag off">已过期</span>'
      :(c.udid?'<span class="tag used">已绑定</span>':'<span class="tag">未使用</span>'));
    var sub=[esc(c.cardLabel||'永久卡')];
    if(c.note)sub.push(esc(c.note));
    if(c.udid)sub.push('设备 '+esc(String(c.udid).slice(0,8))+'…');
    if(c.expiresAt)sub.push('到期 '+esc(String(c.expiresAt).slice(0,10))+(c.expired?'':'（剩 '+c.remainingDays+' 天）'));
    else if(c.durationDays)sub.push('绑定后 '+c.durationDays+' 天');
    else sub.push('永不过期');
    if(c.createdAt)sub.push(esc(String(c.createdAt).slice(0,10)));
    h+='<tr><td><span class="mono">'+esc(c.code)+'</span>'
      +'<div class="small">'+sub.join(' · ')+'</div>'
      +'</td><td>'+st+'</td><td class="ops">'
      +(c.revoked?'':'<button class="gray" onclick="unbind(\\''+esc(c.code)+'\\')">解绑</button>'
        +'<button class="red" onclick="revoke(\\''+esc(c.code)+'\\')">作废</button>')
      +'</td></tr>';
  });
  document.getElementById('list').innerHTML=h+'</table>';
}
function revoke(code){
  if(!confirm('作废 '+code+'？对方立刻不能再下载。'))return;
  api('DELETE','/admin/codes/'+encodeURIComponent(code)).then(function(){
    show('已作废 '+code);load();}).catch(function(e){show(e.message);});
}
function unbind(code){
  if(!confirm('解绑 '+code+'？码保留，可给新设备用。'))return;
  api('POST','/admin/unbind',{code:code}).then(function(){
    show('已解绑 '+code);load();}).catch(function(e){show(e.message);});
}
var saved=localStorage.getItem(KEY);
if(saved){document.getElementById('token').value=saved;load();}
</script></body></html>`;

const adminPage = () =>
  new Response(ADMIN_HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/" || url.pathname === "/source.json")
        return await handleSource(req, env, url);
      if (url.pathname === "/unlock") return await handleUnlock(req, env, url);
      if (url.pathname === "/health") return json({ ok: true });
      if (url.pathname === "/admin" || url.pathname === "/admin/")
        return adminPage();
      if (url.pathname.startsWith("/admin/"))
        return await handleAdmin(req, env, url);
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ code: 0, msg: "服务器错误，解锁失败" }, 500);
    }
  },
};
