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

// ===== 安装中继 /genPlist（v1.3.50）=====
// 与公开 genPlist 线同协议：bundleid/name/version/fetchurl/iconurl。
// 只生成 OTA manifest plist，不代理、不下载 IPA 本身，无开放代理面。
// fetchurl 实际指向手机本机 HTTP 服务（installd 回连本机拉包），
// 故 http 仅放行本机/局域网地址，公网地址必须 https。
function xmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function isPrivateHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local")) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return h === "::1";
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) || a === 0;
}
function validAssetURL(raw) {
  if (!raw || raw.length > 2048) return null;
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.username || u.password || !u.hostname) return null;
  if (u.protocol === "https:") return u.href;
  if (u.protocol === "http:" && isPrivateHost(u.hostname)) return u.href;
  return null;
}
function handleGenPlist(req, url) {
  if (req.method !== "GET" && req.method !== "HEAD")
    return json({ error: "method not allowed" }, 405);
  const q = url.searchParams;
  const bundleid = (q.get("bundleid") || "").trim();
  const name = (q.get("name") || q.get("title") || "App")
    .replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 120) || "App";
  const version = (q.get("version") || "1")
    .replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 40) || "1";
  const fetchurl = validAssetURL(q.get("fetchurl") || q.get("ipaurl") || "");
  const iconurl = validAssetURL(q.get("iconurl") || "");
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,254}$/.test(bundleid) ||
      !bundleid.includes("."))
    return json({ error: "invalid bundleid" }, 400);
  if (!fetchurl) return json({ error: "invalid fetchurl" }, 400);
  const asset = (kind, u) =>
    `        <dict>\n          <key>kind</key>\n          <string>${kind}</string>\n` +
    `          <key>url</key>\n          <string>${xmlEscape(u)}</string>\n        </dict>`;
  const assets = [asset("software-package", fetchurl)];
  if (iconurl) {
    assets.push(asset("display-image", iconurl));
    assets.push(asset("full-size-image", iconurl));
  }
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>items</key>
  <array>
    <dict>
      <key>assets</key>
      <array>
${assets.join("\n")}
      </array>
      <key>metadata</key>
      <dict>
        <key>bundle-identifier</key>
        <string>${xmlEscape(bundleid)}</string>
        <key>bundle-version</key>
        <string>${xmlEscape(version)}</string>
        <key>kind</key>
        <string>software</string>
        <key>title</key>
        <string>${xmlEscape(name)}</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`;
  return new Response(req.method === "HEAD" ? null : plist, {
    headers: {
      "content-type": "text/xml; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

async function handleUnlock(req, env, url) {
  const udid = normUdid(url.searchParams.get("udid"));
  const code = normCode(url.searchParams.get("code"));
  if (!validUdid(udid)) return json({ code: 0, msg: "UDID 无效，解锁失败" });
  if (!code) {
    // 空码只检查这台设备是否已经激活：已绑定、未作废、未过期
    // 就直接放行，换包/重装后不用再填码；未激活才提示填码。
    if (await isUdidUnlocked(env, udid))
      return json({ code: 1, msg: "设备已激活，解锁成功" });
    return json({ code: 0, msg: "设备尚未激活，请填写解锁码" });
  }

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


// ===== 功能解锁（v1.3.55）：与软件源码完全隔离 =====
// KV: appcode:<码> -> 同 code: 结构；appudid:<UDID> -> <码>
// 成功签发 HMAC 短期令牌（密钥 APP_TOKEN_SECRET，未设则用 ADMIN_TOKEN 派生，
// 不进 App）；令牌含 UDID/过期/范围，/app-config 校验令牌后才下发
// 网盘平台表/清理分类/图集分类/签名默认模板/功能开关。
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlDecode = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
async function hmacKey(env) {
  const secret = env.APP_TOKEN_SECRET || env.ADMIN_TOKEN || "";
  return crypto.subtle.importKey("raw",
    new TextEncoder().encode("lumahub-app-token:" + secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function issueAppToken(env, udid, cardExpiresAt) {
  const now = Date.now();
  let exp = now + 7 * 86400000; // 令牌最长 7 天，过期靠空码复核续发
  if (cardExpiresAt) exp = Math.min(exp, Date.parse(cardExpiresAt));
  const payload = { udid, scope: "app", iat: now, exp };
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env),
    new TextEncoder().encode(body));
  return { token: body + "." + b64url(sig), tokenExpiresAt: new Date(exp).toISOString() };
}
async function verifyAppToken(env, token, udid) {
  try {
    const [body, sig] = String(token || "").split(".");
    if (!body || !sig) return null;
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env),
      b64urlDecode(sig), new TextEncoder().encode(body));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
    if (payload.scope !== "app" || payload.udid !== udid) return null;
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch { return null; }
}
async function appRecordForUdid(env, udid) {
  if (!validUdid(udid)) return null;
  const code = await env.CODES.get(`appudid:${udid}`);
  if (!code) return null;
  const rec = await env.CODES.get(`appcode:${code}`, "json");
  if (!rec || rec.revoked || isExpired(rec) || rec.udid !== udid) return null;
  return { code, rec };
}
const appState = (rec) => ({
  permanent: !rec.expiresAt,
  expiresAt: rec.expiresAt || null,
  remainingDays: rec.expiresAt
    ? Math.max(0, Math.ceil((Date.parse(rec.expiresAt) - Date.now()) / 86400000))
    : null,
  cardLabel: cardOf(rec).label,
});
async function handleAppUnlock(req, env, url) {
  const udid = normUdid(url.searchParams.get("udid"));
  const code = normCode(url.searchParams.get("code"));
  if (!validUdid(udid)) return json({ code: 0, msg: "UDID 无效，解锁失败" });
  if (!code) {
    const bound = await appRecordForUdid(env, udid);
    if (!bound) return json({ code: 0, msg: "设备尚未激活，请填写功能解锁码" });
    const t = await issueAppToken(env, udid, bound.rec.expiresAt);
    return json({ code: 1, msg: "设备已激活，解锁成功", ...t, ...appState(bound.rec) });
  }
  const rec = await env.CODES.get(`appcode:${code}`, "json");
  if (!rec || rec.revoked) return json({ code: 0, msg: "功能解锁码不存在" });
  if (isExpired(rec)) return json({ code: 0, msg: "功能解锁码已过期，解锁失败" });
  if (rec.udid && rec.udid !== udid)
    return json({ code: 0, msg: "功能解锁码已绑定其他设备，解锁失败" });
  if (!rec.udid) {
    rec.udid = udid;
    if (!rec.boundAt) rec.boundAt = new Date().toISOString();
    const days = cardOf(rec).days;
    if (days && !rec.expiresAt)
      rec.expiresAt = new Date(Date.parse(rec.boundAt) + days * 86400000).toISOString();
    await env.CODES.put(`appcode:${code}`, JSON.stringify(rec));
  }
  rec.lastVersion = (url.searchParams.get("v") || "").slice(0, 20);
  rec.lastIntegrity = (url.searchParams.get("ih") || "").slice(0, 64);
  rec.lastSeenAt = new Date().toISOString();
  await env.CODES.put(`appcode:${code}`, JSON.stringify(rec));
  await env.CODES.put(`appudid:${udid}`, code);
  const t = await issueAppToken(env, udid, rec.expiresAt);
  return json({ code: 1, msg: "解锁成功", ...t, ...appState(rec) });
}
// 服务器下发的功能配置：未解锁/令牌无效拿不到。
// 网盘平台表决定 App 显示/可解析哪些平台；清理/图集分类、
// 签名默认模板、功能开关同理，改这里重新部署即全网生效。
const APP_CONFIG = {
  version: 1,
  features: { sign: true, pan: true, clean: true, gallery: true },
  panPlatforms: ["quark","uc","xunlei","baidu","pan123","c139","tianyi",
    "guangya","aliyun","lanzou","wopan","pan115","ctfile","feijipan","pikpak","ilanzou","weiyun","github"],
  cleanCategories: ["appCache","sharedContainer","downloads","temp","logs"],
  galleryCategories: ["all","recent","favorites"],
  signDefaults: { weakInject: true, removeWatch: false, removeExtensions: false },
};
async function handleAppConfig(req, env, url) {
  const udid = normUdid(url.searchParams.get("udid"));
  const token = url.searchParams.get("token") || "";
  const payload = await verifyAppToken(env, token, udid);
  if (!payload) return json({ code: 0, msg: "令牌无效或已过期" }, 401);
  const bound = await appRecordForUdid(env, udid);
  if (!bound) return json({ code: 0, msg: "功能已锁定" }, 401);
  return json({ code: 1, config: APP_CONFIG, ...appState(bound.rec) });
}


// 免费领取永久功能码：领取机器人校验 TG 频道成员后调用。
// 鉴权 x-claim-secret（CLAIM_SECRET，未设用 ADMIN_TOKEN 派生值比对），
// 同一 TG 账号/UDID 只发一次，永久卡直接绑定 UDID。
async function handleAppClaim(req, env, url) {
  if (req.method !== "POST") return json({ code: 0, msg: "method" }, 405);
  const secret = env.CLAIM_SECRET || env.ADMIN_TOKEN || "";
  const given = req.headers.get("x-claim-secret") || "";
  if (!secret || !timingSafeEqual(given, secret))
    return json({ code: 0, msg: "unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const udid = normUdid(body.udid);
  const tgId = String(body.tgId || "").trim();
  if (!validUdid(udid) || !/^\d{3,20}$/.test(tgId))
    return json({ code: 0, msg: "UDID 或 TG 账号无效" });
  const prev = await env.CODES.get(`claim:tg:${tgId}`);
  if (prev) {
    const prevRec = await env.CODES.get(`appcode:${prev}`, "json");
    if (prevRec && !prevRec.revoked && !isExpired(prevRec))
      return json({ code: 0, msg: "该 TG 账号已领取过", claimed: true, unlockCode: prev, permanent: !prevRec.expiresAt });
    await env.CODES.delete(`claim:tg:${tgId}`);
  }
  const bound = await appRecordForUdid(env, udid);
  if (bound) return json({ code: 0, msg: "该设备已领取过", claimed: true, unlockCode: bound.code, permanent: !bound.rec.expiresAt });
  const code = genCode();
  const rec = { udid, revoked: false, note: "TG免费领取", cardType: "permanent",
    createdAt: new Date().toISOString(), boundAt: new Date().toISOString(),
    expiresAt: null };
  await env.CODES.put(`appcode:${code}`, JSON.stringify(rec));
  await env.CODES.put(`appudid:${udid}`, code);
  await env.CODES.put(`claim:tg:${tgId}`, code);
  return json({ code: 1, msg: "领取成功", unlockCode: code, permanent: true });
}

async function handleAdmin(req, env, url) {
  if (!isAdmin(req, env)) return json({ error: "unauthorized" }, 401);
  const path = url.pathname;
  const isApp = path.startsWith("/admin/app-");
  const codePrefix = isApp ? "appcode:" : "code:";
  const udidPrefix = isApp ? "appudid:" : "udid:";

  if (req.method === "POST" && (path === "/admin/codes" || path === "/admin/app-codes")) {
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
      if (await env.CODES.get(`${codePrefix}${code}`)) continue; // 已存在跳过
      await env.CODES.put(
        `${codePrefix}${code}`,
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
    return json({ created, cardType, cardLabel: CARD_TYPES[cardType].label, kind: isApp ? "app" : "source" });
  }

  if (req.method === "GET" && (path === "/admin/codes" || path === "/admin/app-codes")) {
    const list = await env.CODES.list({ prefix: codePrefix });
    const codes = [];
    for (const k of list.keys) {
      const rec = await env.CODES.get(k.name, "json");
      const card = cardOf(rec);
      codes.push({
        code: k.name.slice(codePrefix.length),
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
    return json({ codes, kind: isApp ? "app" : "source" });
  }

  if (req.method === "DELETE" && (path.startsWith("/admin/codes/") || path.startsWith("/admin/app-codes/"))) {
    const code = normCode(decodeURIComponent(path.slice(path.lastIndexOf("/") + 1)));
    const rec = await env.CODES.get(`${codePrefix}${code}`, "json");
    if (!rec) return json({ error: "not found" }, 404);
    if (rec.udid) await env.CODES.delete(`${udidPrefix}${rec.udid}`);
    rec.revoked = true;
    await env.CODES.put(`${codePrefix}${code}`, JSON.stringify(rec));
    return json({ revoked: code });
  }

  if (req.method === "POST" && (path === "/admin/unbind" || path === "/admin/app-unbind")) {
    const body = await req.json().catch(() => ({}));
    const code = normCode(body.code);
    const rec = await env.CODES.get(`${codePrefix}${code}`, "json");
    if (!rec) return json({ error: "not found" }, 404);
    if (rec.udid) await env.CODES.delete(`${udidPrefix}${rec.udid}`);
    rec.udid = null; // boundAt/expiresAt 保留：过期从首次绑定起算，解绑不续期
    await env.CODES.put(`${codePrefix}${code}`, JSON.stringify(rec));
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
<div class="row"><select id="kind" onchange="load()"><option value="source">软件源卡</option><option value="app">功能卡</option></select><input id="count" type="number" value="1" min="1" max="500">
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
function kindPath(x){var k=document.getElementById('kind');return '/admin/'+(k&&k.value==='app'?'app-':'')+x;}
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
  api('POST',kindPath('codes'),{count:n,note:note,cardType:document.getElementById('cardType').value}).then(function(j){
    show('已生成 '+(j.created||[]).length+' 个：\\n'+(j.created||[]).join('\\n'));
    load();
  }).catch(function(e){show(e.message);});
}
var allCodes=[];
function load(){
  if(!tok()){show('先输入管理密码');return;}
  api('GET',kindPath('codes')).then(function(j){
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
  if(!confirm('作废 '+code+'？对方立刻失效。'))return;
  api('DELETE',kindPath('codes')+'/'+encodeURIComponent(code)).then(function(){
    show('已作废 '+code);load();}).catch(function(e){show(e.message);});
}
function unbind(code){
  if(!confirm('解绑 '+code+'？码保留，可给新设备用。'))return;
  api('POST',kindPath('unbind'),{code:code}).then(function(){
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

// ===== UDID 描述文件自有线路 /udid/*（替代第三方 nekoo）=====
// POST /udid/session {callback} -> {profile_url,result_url,session_id}
// GET  /udid/profile/<id> -> .mobileconfig（Profile Service）
// POST /udid/callback/<id> 设备回传 plist -> 存 KV，302 跳 callback?udid=
// GET  /udid/result/<id> -> {udid} 或 {}
const UDID_PUBLIC = "https://e.aesa.top/api/udid";
async function handleUdid(req, env, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["udid",...]
  if (parts[1] === "session" && req.method === "POST") {
    let cb = "lumahub://udid";
    try { const b = await req.json(); if (b && typeof b.callback === "string" && /^[a-z][a-z0-9+.-]*:\/\//i.test(b.callback)) cb = b.callback; } catch {}
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map(x => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"[x % 54]).join("");
    await env.CODES.put("udidsess:" + id, JSON.stringify({ cb }), { expirationTtl: 3600 });
    return json({ expires_in: 3600, session_id: id,
      profile_url: UDID_PUBLIC + "/profile/" + id,
      result_url: UDID_PUBLIC + "/result/" + id });
  }
  const id = parts[2] || "";
  if (!/^[A-Za-z0-9]{8,32}$/.test(id)) return json({ error: "bad id" }, 400);
  if (parts[1] === "profile") {
    const sess = await env.CODES.get("udidsess:" + id);
    if (!sess) return json({ error: "session expired" }, 404);
    const cbUrl = UDID_PUBLIC + "/callback/" + id;
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><dict>
<key>URL</key><string>${cbUrl}</string>
<key>DeviceAttributes</key><array><string>UDID</string><string>PRODUCT</string><string>VERSION</string><string>DEVICE_NAME</string></array>
</dict>
<key>PayloadOrganization</key><string>LumaHub</string>
<key>PayloadDisplayName</key><string>LumaHub UDID</string>
<key>PayloadVersion</key><integer>1</integer>
<key>PayloadUUID</key><string>${crypto.randomUUID()}</string>
<key>PayloadIdentifier</key><string>top.aesa.lumahub.udid</string>
<key>PayloadDescription</key><string>获取设备 UDID 用于 LumaHub 解锁绑定</string>
<key>PayloadType</key><string>Profile Service</string>
</dict></plist>`;
    return new Response(plist, { headers: {
      "content-type": "application/x-apple-aspen-config",
      "content-disposition": 'attachment; filename="LumaHub-UDID.mobileconfig"',
      "cache-control": "no-store" } });
  }
  if (parts[1] === "callback") {
    const body = await req.text();
    const m = body.match(/<key>UDID<\/key>\s*<string>([^<]+)<\/string>/);
    const udid = m ? m[1].trim().toUpperCase() : "";
    let cb = "lumahub://udid";
    try { const sess = JSON.parse(await env.CODES.get("udidsess:" + id) || "{}"); if (sess.cb) cb = sess.cb; } catch {}
    if (udid) await env.CODES.put("udidres:" + id, udid, { expirationTtl: 3600 });
    const sep = cb.includes("?") ? "&" : "?";
    return Response.redirect(cb + sep + "udid=" + encodeURIComponent(udid), 302);
  }
  if (parts[1] === "result") {
    const udid = await env.CODES.get("udidres:" + id);
    return json(udid ? { udid } : {});
  }
  return json({ error: "not found" }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === "/" || url.pathname === "/source.json")
        return await handleSource(req, env, url);
      if (url.pathname === "/unlock") return await handleUnlock(req, env, url);
      if (url.pathname === "/app-unlock") return await handleAppUnlock(req, env, url);
      if (url.pathname === "/app-config") return await handleAppConfig(req, env, url);
      if (url.pathname === "/claim/app") return await handleAppClaim(req, env, url);
      if (url.pathname === "/genPlist") return handleGenPlist(req, url);
      if (url.pathname.startsWith("/udid/")) return await handleUdid(req, env, url);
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
