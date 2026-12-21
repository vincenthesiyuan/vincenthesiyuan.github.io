import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { createHandler } from "../netlify/functions/google-login.mjs";

const origin = "https://viho-workspace.netlify.app";
const owner = "101234567890123456789";
const client = "test-client.apps.googleusercontent.com";
const env = {
  WORKSPACE_ORIGIN: origin,
  GOOGLE_CLIENT_ID: client,
  GOOGLE_CLIENT_SECRET: "test-only-secret",
  GOOGLE_OWNER_SUB: owner,
  WORKSPACE_SESSION_KEY: randomBytes(32).toString("base64url"),
  WORKSPACE_RELAY_KEY: randomBytes(32).toString("base64url"),
};
const keys = await generateKeyPair("RS256");
const jwk = await exportJWK(keys.publicKey);
const keySet = createLocalJWKSet({ keys: [jwk] });

function request(path, options) {
  return new Request(origin + path, options);
}

function cookiePair(response, name) {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  return cookie?.split(";")[0];
}

async function login({ subject = owner, badNonce = false, wrongAudience = false, staleToken = false, upstreamFetch } = {}) {
  let authorization;
  let exchanges = 0;
  const handler = createHandler({ env, keySet, upstreamFetch, tokenFetch: async (url, { body }) => {
    exchanges++;
    assert.equal(url, "https://oauth2.googleapis.com/token");
    assert.equal(body.get("redirect_uri"), `${origin}/auth/google/callback`);
    assert.equal(body.get("code"), "one-time-google-code");
    assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
      authorization.searchParams.get("code_challenge"));
    const signed = await new SignJWT({ nonce: badNonce ? "different" : authorization.searchParams.get("nonce") })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer("https://accounts.google.com")
      .setAudience(wrongAudience ? "other-client.apps.googleusercontent.com" : client)
      .setSubject(subject)
      .setIssuedAt(staleToken ? Math.floor(Date.now() / 1000) - 600 : undefined)
      .setExpirationTime("10m")
      .sign(keys.privateKey);
    return Response.json({ id_token: signed });
  } });
  const start = await handler(request("/auth/google", { method: "POST", headers: { Origin: origin } }));
  assert.equal(start.status, 200);
  authorization = new URL((await start.json()).destination);
  assert.equal(authorization.host, "accounts.google.com");
  assert.equal(authorization.searchParams.get("scope"), "openid");
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  const state = authorization.searchParams.get("state");
  const transaction = cookiePair(start, "__Host-viho-google");
  const finish = (returnedState = state) => handler(request(
    `/auth/google/callback?code=one-time-google-code&state=${returnedState}`, { headers: { Cookie: transaction } },
  ));
  return { handler, finish, exchanges: () => exchanges };
}

test("accepts the pinned Google identity and returns a host-only session cookie", async () => {
  const { handler, finish } = await login();
  const callback = await finish();
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("Location"), "/");
  assert.match(callback.headers.getSetCookie()[1], /HttpOnly; Secure; SameSite=Lax/);
  assert.doesNotMatch(callback.headers.getSetCookie()[1], /Domain=/i);
  const session = cookiePair(callback, "__Host-viho-session");
  assert.equal((await handler(request("/auth/session", { headers: { Cookie: session } }))).status, 204);
  assert.equal((await handler(request("/auth/session", { headers: { Cookie: `${session}x` } }))).status, 401);
  const logout = await handler(request("/auth/logout", { method: "POST", headers: { Origin: origin } }));
  assert.equal(logout.status, 204);
  assert.match(logout.headers.getSetCookie()[0], /Max-Age=0/);
});

test("rejects state mismatch before exchanging the code", async () => {
  const { finish, exchanges } = await login();
  assert.equal((await finish("forged-state")).status, 400);
  assert.equal(exchanges(), 0);
});

test("rejects another account, a wrong nonce or audience, and stale ID tokens", async () => {
  for (const [input, expected] of [
    [{ subject: "111" }, 403], [{ badNonce: true }, 403],
    [{ wrongAudience: true }, 401], [{ staleToken: true }, 401],
  ]) {
    const { finish } = await login(input);
    const result = await finish();
    assert.equal(result.status, expected);
    assert.equal(cookiePair(result, "__Host-viho-session"), undefined);
  }
});

test("fails closed without credentials and rejects cross-origin sign-in and logout", async () => {
  assert.equal((await createHandler({ env: {} })(request("/auth/session"))).status, 503);
  for (const relayKey of [undefined, "invalid", env.WORKSPACE_SESSION_KEY]) {
    const incomplete = createHandler({ env: { ...env, WORKSPACE_RELAY_KEY: relayKey } });
    const start = await incomplete(request("/auth/google", { method: "POST", headers: { Origin: origin } }));
    assert.equal(start.status, 503);
    assert.equal(start.headers.getSetCookie().length, 0);
  }
  const handler = createHandler({ env });
  assert.equal((await handler(request("/auth/google", { method: "POST" }))).status, 403);
  assert.equal((await handler(request("/auth/logout", {
    method: "POST", headers: { Origin: "https://another.example" },
  }))).status, 403);
  assert.equal((await handler(request("/auth/session"))).status, 401);
});

test("proxies data only for the owner with a short-lived, purpose-bound server assertion", async () => {
  let calls = 0;
  const { handler, finish } = await login({ upstreamFetch: async (url, options) => {
    calls++;
    assert.equal(url, "https://viho-workspace-api.chiccastle64.chatgpt.site/tracker");
    assert.equal(options.headers.Origin, origin);
    assert.equal(options.headers.Cookie, undefined);
    const { payload } = await jwtVerify(options.headers.Authorization.slice("Bearer ".length),
      Buffer.from(env.WORKSPACE_RELAY_KEY, "base64url"), {
        algorithms: ["HS256"], audience: "viho-workspace-tracker", issuer: origin, typ: "viho-tracker",
      });
    assert.equal(payload.sub, owner);
    assert.equal(payload.exp - payload.iat, 60);
    return Response.json({ logs: [] });
  } });
  const session = cookiePair(await finish(), "__Host-viho-session");
  assert.equal((await handler(request("/api/tracker"))).status, 401);
  assert.equal((await handler(request("/api/tracker", {
    method: "POST", headers: { Cookie: session, Origin: "https://another.example" },
  }))).status, 403);
  assert.equal(calls, 0);
  const result = await handler(request("/api/tracker", { headers: { Cookie: session } }));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { logs: [] });
  assert.equal(calls, 1);
});

test("forwards workspace requests and conflict responses without bypassing tracker guards", async () => {
  const body = { action: "workspace.savePlan", expectedRevision: 1, plan: { id: "example" } };
  let calls = 0;
  const { handler, finish } = await login({ upstreamFetch: async (_, options) => {
    calls++;
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(new TextDecoder().decode(options.body)), body);
    return Response.json({ error: "Version conflict", currentRevision: 2 }, { status: 409 });
  } });
  const session = cookiePair(await finish(), "__Host-viho-session");
  const post = (headers, payload = JSON.stringify(body)) => handler(request("/api/tracker", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: payload,
  }));
  assert.equal((await post({ Origin: origin })).status, 401);
  assert.equal((await post({ Cookie: session })).status, 403);
  assert.equal((await post({ Origin: origin, Cookie: session, "Content-Type": "text/plain" })).status, 415);
  assert.equal((await post({ Origin: origin, Cookie: session }, "中".repeat(60001))).status, 413);
  assert.equal(calls, 0);
  const response = await post({ Origin: origin, Cookie: session });
  assert.equal(response.status, 409);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Version conflict", currentRevision: 2 });
  assert.equal(calls, 1);
});
