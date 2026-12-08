import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { hashPassword } from "better-auth/crypto";
import { createAccountTestDatabase } from "../helpers/database.mjs";

const issuer = "http://127.0.0.1:3963";
const redirectUri = "http://127.0.0.1:3964/callback";
const resource = "https://mcp.example.test";
const readScopes = ["openoak:read", "offline_access"];
const upgradedScopes = [...readScopes, "openoak:write"];

function assertScopes(value, expected) {
  assert.deepEqual(value.split(" ").sort(), [...expected].sort());
}

test("Account advertises issuer support and retains the reauthorized scope union through refresh", async (t) => {
  const db = await createAccountTestDatabase("impl_2f");
  t.after(() => db.close());
  Object.assign(process.env, {
    ACCOUNT_DATABASE_URL: db.url,
    DATABASE_SCHEMA: db.schema,
    AUTH_COOKIE_DOMAIN: "",
    BETTER_AUTH_URL: issuer,
    BETTER_AUTH_SECRET: "synthetic-oauth-step-up-secret-only-for-test",
    MCP_RESOURCE_URL: resource,
  });

  const [route, discovery, oidc, { auth }, { prisma }] = await Promise.all([
    import("../../app/api/auth/[...all]/route.ts"),
    import("../../app/.well-known/oauth-authorization-server/route.ts"),
    import("../../app/.well-known/openid-configuration/route.ts"),
    import("../../lib/auth-server.ts"),
    import("../../lib/prisma.ts"),
  ]);
  t.after(() => prisma.$disconnect());
  for (const [metadata, path] of [
    [discovery, "oauth-authorization-server"],
    [oidc, "openid-configuration"],
  ]) {
    const response = await metadata.GET(new Request(`${issuer}/.well-known/${path}`));
    assert.equal(response.status, 200);
    const document = await response.json();
    assert.equal(document.issuer, issuer);
    assert.equal(document.authorization_response_iss_parameter_supported, true);
  }

  const userId = randomUUID();
  const email = `${userId}@example.test`;
  const password = "synthetic-openoak-test-password";
  await db.pool.query(
    'INSERT INTO "User" (id, email, name, "emailVerified", "updatedAt") VALUES ($1, $2, $3, true, now())',
    [userId, email, "OAuth test"],
  );
  await db.pool.query(
    'INSERT INTO "Account" (id, issuer, "accountId", "providerId", "userId", password, "updatedAt") VALUES ($1, $2, $3, $4, $3, $5, now())',
    [randomUUID(), "local:credential", userId, "credential", await hashPassword(password)],
  );
  const signIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  assert.equal(signIn.status, 200);
  const cookie = signIn.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  assert.ok(cookie);

  function post(path, body, sessionCookie) {
    return route.POST(new Request(`${issuer}/api/auth/oauth2/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": body instanceof URLSearchParams ? "application/x-www-form-urlencoded" : "application/json",
        ...(sessionCookie ? { cookie: sessionCookie, origin: issuer } : {}),
      },
      body: body instanceof URLSearchParams ? body : JSON.stringify(body),
    }));
  }

  const registration = await post("register", {
    client_name: "Synthetic MCP client",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    application_type: "native",
  });
  assert.ok(registration.ok, `Registration returned ${registration.status}`);
  const { client_id: clientId } = await registration.json();
  assert.ok(clientId);

  function assertAccessToken(tokens, scopes) {
    assertScopes(tokens.scope, scopes);
    const claims = JSON.parse(Buffer.from(tokens.access_token.split(".")[1], "base64url").toString("utf8"));
    assertScopes(claims.scope, scopes);
    assert.equal(claims.sub, userId);
    assert.equal(claims.iss, issuer);
    assert.equal(claims.aud, resource);
  }

  async function authorize(scopes) {
    const verifier = randomUUID().repeat(2);
    const state = randomUUID();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      resource,
      state,
      scope: scopes.join(" "),
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    const authorization = await route.GET(new Request(`${issuer}/api/auth/oauth2/authorize?${params}`, {
      headers: { cookie },
    }));
    assert.equal(authorization.status, 302);
    const consentPage = new URL(authorization.headers.get("location"), issuer);
    assert.equal(consentPage.pathname, "/oauth/consent");
    assertScopes(consentPage.searchParams.get("scope"), scopes);

    const consent = await post("consent", {
      accept: true,
      scope: consentPage.searchParams.get("scope"),
      oauth_query: consentPage.searchParams.toString(),
    }, cookie);
    assert.equal(consent.status, 200);
    const callback = new URL((await consent.json()).url);
    assert.equal(callback.searchParams.get("state"), state);
    assert.equal(callback.searchParams.get("iss"), issuer);
    const code = callback.searchParams.get("code");
    assert.ok(code);

    const response = await post("token", new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      resource,
    }));
    assert.equal(response.status, 200);
    const tokens = await response.json();
    assertAccessToken(tokens, scopes);
    assert.ok(tokens.refresh_token);
    return tokens;
  }

  await authorize(readScopes);
  const upgraded = await authorize(upgradedScopes);
  const { rows } = await db.pool.query('SELECT scopes FROM "oauthConsent" WHERE "clientId" = $1 AND "userId" = $2', [clientId, userId]);
  assert.equal(rows.length, 1);
  assertScopes(rows[0].scopes.join(" "), upgradedScopes);

  const refresh = await post("token", new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: upgraded.refresh_token,
    resource,
  }));
  assert.equal(refresh.status, 200);
  const tokens = await refresh.json();
  assertAccessToken(tokens, upgradedScopes);
  assert.ok(tokens.refresh_token);
  assert.notEqual(tokens.refresh_token, upgraded.refresh_token);
});
