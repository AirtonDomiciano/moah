/** OAuth 2.0 de aplicativo local, PKCE S256 e redirect em 127.0.0.1. */

import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { AppError } from "../../domain/errors.js";

export const CALENDAR_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
export const USERINFO_EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";
export const GOOGLE_CONNECT_SCOPES = [CALENDAR_READONLY_SCOPE, USERINFO_EMAIL_SCOPE] as const;
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

export const GOOGLE_ACCOUNT_DOMAINS = ["imex", "pessoal"] as const;
export type GoogleAccountDomain = (typeof GOOGLE_ACCOUNT_DOMAINS)[number];

export interface GoogleTokens {
  refreshToken: string;
  accessToken: string;
  expiresAt: string;
  scope: string;
  email: string;
}

export interface OAuthClient {
  clientId: string;
  clientSecret: string | null;
}

export interface DomainAccountStatus {
  conectada: boolean;
  email: string | null;
}

export interface GoogleAccountReport {
  imex: DomainAccountStatus;
  pessoal: DomainAccountStatus;
  legado: { presente: boolean; vinculado: false; escopo: string | null };
}

export function googleAccountDomain(domain: string): GoogleAccountDomain | null {
  if (domain === "imex" || domain === "pessoal") {
    return domain;
  }
  return null;
}

export function tokenPath(dataDir: string, domain: GoogleAccountDomain): string {
  return path.join(dataDir, "contas", "google", `${domain}.json`);
}

export function legacyTokenPath(dataDir: string): string {
  return path.join(dataDir, "contas", "google.json");
}

export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function authorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GOOGLE_CONNECT_SCOPES.join(" "),
    code_challenge: input.challenge,
    code_challenge_method: "S256",
    state: input.state,
    access_type: "offline",
    prompt: "select_account consent",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

export function readTokens(dataDir: string, domain: GoogleAccountDomain): GoogleTokens | null {
  return parseDomainTokens(tokenPath(dataDir, domain));
}

export function writeTokens(dataDir: string, domain: GoogleAccountDomain, tokens: GoogleTokens): void {
  const email = normalizeEmail(tokens.email);
  if (!email) {
    throw new AppError("A conta Google precisa de um endereço verificado antes do vínculo.", "validation");
  }
  const file = tokenPath(dataDir, domain);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...tokens, email }, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

export function describeGoogleAccounts(dataDir: string): GoogleAccountReport {
  return {
    imex: accountStatus(dataDir, "imex"),
    pessoal: accountStatus(dataDir, "pessoal"),
    legado: legacyStatus(dataDir),
  };
}

export function disconnectGoogle(
  dataDir: string,
  domain: GoogleAccountDomain,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (domain !== "imex") {
    return Promise.reject(new AppError("A conexão da conta pessoal ainda não está disponível.", "validation"));
  }
  const tokens = readTokens(dataDir, domain);
  const file = tokenPath(dataDir, domain);
  if (fs.existsSync(file)) {
    fs.rmSync(file);
  }
  if (!tokens?.refreshToken) {
    return Promise.resolve(false);
  }
  return fetchImpl(REVOKE_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: tokens.refreshToken }),
  })
    .then(() => true)
    .catch(() => true);
}

export async function accessToken(
  client: OAuthClient,
  dataDir: string,
  domain: GoogleAccountDomain,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<string> {
  const tokens = readTokens(dataDir, domain);
  if (!tokens) {
    throw new AppError("A conta Google ainda não está conectada.", "unavailable");
  }
  if (Date.parse(tokens.expiresAt) - now.getTime() > 60_000) {
    return tokens.accessToken;
  }
  const body = new URLSearchParams({
    client_id: client.clientId,
    grant_type: "refresh_token",
    refresh_token: tokens.refreshToken,
  });
  if (client.clientSecret) {
    body.set("client_secret", client.clientSecret);
  }
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new AppError("Não consegui renovar a conexão com a agenda.", "unavailable");
  }
  const payload = (await response.json()) as { access_token?: string; expires_in?: number; scope?: string };
  if (!payload.access_token) {
    throw new AppError("Não consegui renovar a conexão com a agenda.", "unavailable");
  }
  writeTokens(dataDir, domain, {
    refreshToken: tokens.refreshToken,
    accessToken: payload.access_token,
    expiresAt: new Date(now.getTime() + (payload.expires_in ?? 3600) * 1000).toISOString(),
    scope: payload.scope ?? tokens.scope,
    email: tokens.email,
  });
  return payload.access_token;
}

export async function connectGoogle(
  client: OAuthClient,
  dataDir: string,
  domain: GoogleAccountDomain,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  assertImexConnection(domain);
  const { verifier, challenge } = createPkce();
  const state = randomBytes(16).toString("base64url");
  const code = await listenForCode(state, (port) => {
    const redirectUri = `http://127.0.0.1:${port}`;
    const url = authorizationUrl({ clientId: client.clientId, redirectUri, challenge, state });
    spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
    return redirectUri;
  });
  const body = new URLSearchParams({
    client_id: client.clientId,
    code: code.code,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: code.redirectUri,
  });
  if (client.clientSecret) {
    body.set("client_secret", client.clientSecret);
  }
  const response = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) {
    throw new AppError("A Google não concluiu a conexão da agenda.", "unavailable");
  }
  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  return saveAuthorizedAccount(dataDir, domain, payload, fetchImpl);
}

export async function saveAuthorizedAccount(
  dataDir: string,
  domain: GoogleAccountDomain,
  payload: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  },
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<string> {
  assertImexConnection(domain);
  if (!payload.access_token || !payload.refresh_token) {
    throw new AppError("A Google não devolveu o token de renovação. Conecte de novo e aceite o acesso.", "unavailable");
  }
  const granted = payload.scope?.split(" ") ?? [...GOOGLE_CONNECT_SCOPES];
  if (!GOOGLE_CONNECT_SCOPES.every((scope) => granted.includes(scope))) {
    throw new AppError("A conta não concedeu a leitura da agenda e o endereço.", "unavailable");
  }
  const email = await fetchAccountEmail(payload.access_token, fetchImpl);
  writeTokens(dataDir, domain, {
    refreshToken: payload.refresh_token,
    accessToken: payload.access_token,
    expiresAt: new Date(now.getTime() + (payload.expires_in ?? 3600) * 1000).toISOString(),
    scope: granted.join(" "),
    email,
  });
  return email;
}

export async function fetchAccountEmail(accessTokenValue: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(USERINFO_URL, { headers: { authorization: `Bearer ${accessTokenValue}` } });
  } catch {
    throw new AppError("Não consegui ler o endereço da conta Google.", "unavailable");
  }
  if (!response.ok) {
    throw new AppError("Não consegui ler o endereço da conta Google.", "unavailable");
  }
  const payload = (await response.json()) as { email?: string; verified_email?: boolean };
  const email = normalizeEmail(payload.email ?? "");
  if (!email || payload.verified_email === false) {
    throw new AppError("A Google não confirmou o endereço da conta.", "unavailable");
  }
  return email;
}

function assertImexConnection(domain: GoogleAccountDomain): void {
  if (domain !== "imex") {
    throw new AppError("A conexão da conta pessoal ainda não está disponível.", "validation");
  }
}

function accountStatus(dataDir: string, domain: GoogleAccountDomain): DomainAccountStatus {
  const tokens = readTokens(dataDir, domain);
  return { conectada: Boolean(tokens), email: tokens?.email ?? null };
}

function legacyStatus(dataDir: string): GoogleAccountReport["legado"] {
  const file = legacyTokenPath(dataDir);
  if (!fs.existsSync(file)) {
    return { presente: false, vinculado: false, escopo: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { scope?: string };
    return { presente: true, vinculado: false, escopo: typeof parsed.scope === "string" ? parsed.scope : null };
  } catch {
    return { presente: true, vinculado: false, escopo: null };
  }
}

function parseDomainTokens(file: string): GoogleTokens | null {
  if (!fs.existsSync(file)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<GoogleTokens>;
    const email = normalizeEmail(parsed.email ?? "");
    if (!parsed.refreshToken || !parsed.accessToken || !parsed.expiresAt || !email) {
      return null;
    }
    return {
      refreshToken: parsed.refreshToken,
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
      scope: parsed.scope ?? GOOGLE_CONNECT_SCOPES.join(" "),
      email,
    };
  } catch {
    return null;
  }
}

function normalizeEmail(value: string): string | null {
  const email = value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }
  return email;
}

function listenForCode(
  expectedState: string,
  onListen: (port: number) => string,
): Promise<{ code: string; redirectUri: string }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const state = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<p>Pode fechar esta janela e voltar ao terminal.</p>");
      server.close();
      if (error) {
        reject(new AppError("A conexão da conta Google foi recusada.", "unavailable"));
        return;
      }
      if (!code || state !== expectedState) {
        reject(new AppError("A resposta da Google não confere com este pedido de conexão.", "unavailable"));
        return;
      }
      resolve({ code, redirectUri });
    });
    let redirectUri = "";
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new AppError("Não consegui abrir o retorno local da conexão.", "unavailable"));
        return;
      }
      redirectUri = onListen(address.port);
    });
    server.on("error", () => reject(new AppError("Não consegui abrir o retorno local da conexão.", "unavailable")));
  });
}
