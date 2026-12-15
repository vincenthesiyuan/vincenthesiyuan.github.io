import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";

const googleAuthorization = "https://accounts.google.com/o/oauth2/v2/auth";
const googleToken = "https://oauth2.googleapis.com/token";
const googleIssuer = ["https://accounts.google.com", "accounts.google.com"];
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const transactionCookie = "__Host-viho-google";
const sessionCookie = "__Host-viho-session";
const transactionSeconds = 600;
const sessionSeconds = 3600;
const callbackPath = "/auth/google/callback";
const trackerPath = "/api/tracker";
const trackerUpstream = "https://viho-workspace-api.chiccastle64.chatgpt.site/tracker";
const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function decodeKey(encoded) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(encoded ?? "")) return null;
  const key = Buffer.from(encoded, "base64url");
  return key.length === 32 && key.toString("base64url") === encoded ? key : null;
}

function readSettings(env) {
  const { WORKSPACE_ORIGIN: origin, GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_OWNER_SUB: owner } = env;
  const key = decodeKey(env.WORKSPACE_SESSION_KEY);
  const relayKey = decodeKey(env.WORKSPACE_RELAY_KEY);
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith("https://") ||
      !clientId?.endsWith(".apps.googleusercontent.com") || !clientSecret ||
      !/^\d{1,255}$/.test(owner ?? "") || !key || relayKey?.equals(key)) {
    throw new Error("Google sign-in is not configured");
  }
  return { origin, clientId, clientSecret, owner, key, relayKey, callback: origin + callbackPath };
}

function cookie(name, value, seconds) {
  return `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
}

function cookieValue(request, name) {
  const matches = request.headers.get("cookie")?.split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith(`${name}=`)) ?? [];
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}

function response(body, status, cookies = [], location) {
  const headers = new Headers(responseHeaders);
  for (const value of cookies) headers.append("Set-Cookie", value);
  if (location) headers.set("Location", location);
  return new Response(body, { status, headers });
}

function sign(settings, kind, payload, expiresIn) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256", typ: kind })
    .setIssuer(settings.origin)
    .setAudience(kind)
    .setIssuedAt()
    .setExpirationTime(`${expiresIn}s`)
    .sign(settings.key);
}

async function readCookie(request, settings, name) {
  const token = cookieValue(request, name);
  if (!token || token.length > 2048) return null;
  try {
    const { payload } = await jwtVerify(token, settings.key, {
      algorithms: ["HS256"], issuer: settings.origin, audience: name, typ: name,
      requiredClaims: ["iat", "exp"],
    });
    return payload;
  } catch {
    return null;
  }
}

async function begin(settings) {
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const transaction = await sign(settings, transactionCookie, { state, nonce, verifier }, transactionSeconds);
  const destination = new URL(googleAuthorization);
  destination.search = new URLSearchParams({
    client_id: settings.clientId, redirect_uri: settings.callback, response_type: "code", scope: "openid",
    state, nonce, code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return Response.json({ destination: destination.href }, {
    headers: { ...responseHeaders, "Set-Cookie": cookie(transactionCookie, transaction, transactionSeconds) },
  });
}

async function finish(request, settings, tokenFetch, keySet) {
  const clearTransaction = cookie(transactionCookie, "", 0);
  const params = new URL(request.url).searchParams;
  const transaction = await readCookie(request, settings, transactionCookie);
  const codes = params.getAll("code");
  const states = params.getAll("state");
  if (!transaction || codes.length !== 1 || !codes[0] || codes[0].length > 2048 ||
      states.length !== 1 || states[0] !== transaction.state || params.has("error")) {
    return response("登录请求无效或已过期，请返回后重试。", 400, [clearTransaction]);
  }

  let claims;
  try {
    const exchanged = await tokenFetch(googleToken, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: settings.callback,
        grant_type: "authorization_code", code: codes[0], code_verifier: transaction.verifier,
      }),
    });
    if (!exchanged.ok) return response("Google 登录验证失败，请重新登录。", 401, [clearTransaction]);
    const tokens = await exchanged.json();
    if (typeof tokens?.id_token !== "string" || tokens.id_token.length > 8192) {
      return response("Google 登录验证失败，请重新登录。", 401, [clearTransaction]);
    }
    const verified = await jwtVerify(tokens.id_token, keySet, {
      issuer: googleIssuer, audience: settings.clientId, algorithms: ["RS256"], maxTokenAge: "5m",
      requiredClaims: ["iat", "exp", "sub", "nonce"], clockTolerance: 5,
    });
    claims = verified.payload;
  } catch {
    return response("Google 登录验证失败，请重新登录。", 401, [clearTransaction]);
  }

  if (claims.aud !== settings.clientId || (claims.azp !== undefined && claims.azp !== settings.clientId) ||
      claims.nonce !== transaction.nonce || claims.sub !== settings.owner) {
    return response("该账号没有工作区访问权限。", 403, [clearTransaction]);
  }
  const session = await sign(settings, sessionCookie, { sub: settings.owner }, sessionSeconds);
  return response(null, 303, [clearTransaction, cookie(sessionCookie, session, sessionSeconds)], "/");
}

function trackerResponse(body, status) {
  return new Response(body, { status, headers: { ...responseHeaders, "Content-Type": "application/json" } });
}

function trackerError(error, status) {
  return trackerResponse(JSON.stringify({ error }), status);
}

async function tracker(request, settings, upstreamFetch) {
  if (request.method !== "GET" && request.method !== "POST") return trackerError("不支持此操作。", 405);
  if (request.method === "POST" && request.headers.get("origin") !== settings.origin) {
    return trackerError("请求来源无效。", 403);
  }
  const session = await readCookie(request, settings, sessionCookie);
  if (session?.sub !== settings.owner) return trackerError("请重新登录。", 401);
  if (!settings.relayKey) return trackerError("工作区数据连接尚未启用。", 503);

  let body;
  if (request.method === "POST") {
    if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") {
      return trackerError("请求格式无效。", 415);
    }
    if (Number(request.headers.get("content-length")) > 180000) return trackerError("请求内容过大。", 413);
    body = await request.arrayBuffer();
    if (body.byteLength > 180000) return trackerError("请求内容过大。", 413);
  }

  const proof = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "viho-tracker" })
    .setIssuer(settings.origin)
    .setAudience("viho-workspace-tracker")
    .setSubject(settings.owner)
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(settings.relayKey);

  try {
    const upstream = await upstreamFetch(trackerUpstream, {
      method: request.method, body, redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { Origin: settings.origin, Authorization: `Bearer ${proof}`, "Content-Type": "application/json" },
    });
    if (!upstream.headers.get("content-type")?.includes("application/json") ||
        upstream.status === 401 || upstream.status === 403) {
      return trackerError("工作区数据服务暂时不可用。", 502);
    }
    return trackerResponse(upstream.body, upstream.status);
  } catch {
    return trackerError("工作区数据服务暂时不可用。", 502);
  }
}

export function createHandler({ env = process.env, tokenFetch = fetch, keySet = googleKeys, upstreamFetch = fetch } = {}) {
  return async (request) => {
    let settings;
    try {
      settings = readSettings(env);
    } catch {
      return response("Google 登录尚未启用。", 503);
    }

    const url = new URL(request.url);
    if (url.origin !== settings.origin) return response(null, 421);
    if (url.pathname === trackerPath) return tracker(request, settings, upstreamFetch);
    if (url.pathname === callbackPath && request.method === "GET") {
      return finish(request, settings, tokenFetch, keySet);
    }
    if (url.pathname === "/auth/session" && request.method === "GET") {
      const session = await readCookie(request, settings, sessionCookie);
      return response(null, session?.sub === settings.owner ? 204 : 401);
    }
    if (request.method !== "POST") return response(null, 405);
    if (request.headers.get("origin") !== settings.origin) return response(null, 403);
    if (url.pathname === "/auth/google") return begin(settings);
    if (url.pathname === "/auth/logout") {
      return response(null, 204, [cookie(sessionCookie, "", 0), cookie(transactionCookie, "", 0)]);
    }
    return response(null, 404);
  };
}

export const config = { path: ["/auth/google", "/auth/google/callback", "/auth/session", "/auth/logout", "/api/tracker"] };
export default createHandler();
