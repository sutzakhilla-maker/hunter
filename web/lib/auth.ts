import { createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "hunter_session";
const SESSION_SECONDS = 12 * 60 * 60;
const TABLE = "hunter_auth";

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}
function key() {
  const raw = env("HUNTER_AUTH_SECRET");
  if (raw.length < 32) throw new Error("HUNTER_AUTH_SECRET must contain at least 32 characters.");
  return createHmac("sha256", raw).update("hunter-totp-encryption-v1").digest();
}
function b32(bytes: Buffer) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}
function unb32(text: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of text.replace(/=+$/,"").toUpperCase()) {
    const n = alphabet.indexOf(c); if (n < 0) throw new Error("Invalid TOTP secret.");
    value = (value << 5) | n; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function encrypt(text: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}
function decrypt(value: string) {
  const [iv, tag, body] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}
export function newTotpSecret() { return b32(randomBytes(20)); }
export function totpUri(secret: string) {
  const label = encodeURIComponent("Hunter:owner"), issuer = encodeURIComponent("Hunter");
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}
export function verifyTotp(secret: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const counter = Math.floor(Date.now() / 30000);
  for (let drift = -1; drift <= 1; drift++) {
    const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter + drift));
    const digest = createHmac("sha1", unb32(secret)).update(msg).digest();
    const offset = digest[digest.length - 1] & 15;
    const n = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
    const expected = String(n).padStart(6, "0");
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return true;
  }
  return false;
}
async function db(method: string, query = "", body?: unknown) {
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(`${base}/rest/v1/${TABLE}${query}`, {
    method, cache: "no-store",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Authentication storage failed (${response.status}). Apply the Hunter auth migration.`);
  return response.json();
}
async function row() {
  const rows = await db("GET", "?id=eq.1&select=*");
  if (!rows.length) throw new Error("Hunter auth is not initialized. Start setup first.");
  return rows[0];
}
export async function authState() {
  const rows = await db("GET", "?id=eq.1&select=totp_enabled");
  return { configured: !!rows[0]?.totp_enabled };
}
export async function beginSetup() {
  const rows = await db("GET", "?id=eq.1&select=*");
  if (rows[0]?.totp_enabled) throw new Error("Authenticator is already enabled.");
  const secret = newTotpSecret();
  const data = { id: 1, pending_secret: encrypt(secret), failed_attempts: 0, locked_until: null };
  if (rows.length) await db("PATCH", "?id=eq.1", data);
  else await db("POST", "", data);
  return { secret, uri: totpUri(secret) };
}
async function checkAttempt(r: any) {
  if (r.locked_until && Date.parse(r.locked_until) > Date.now()) throw new Error("Too many incorrect codes. Try again in 15 minutes.");
}
async function fail(r: any) {
  const count = (r.failed_attempts || 0) + 1;
  await db("PATCH", "?id=eq.1", { failed_attempts: count >= 5 ? 0 : count, locked_until: count >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null });
}
async function success() {
  await db("PATCH", "?id=eq.1", { failed_attempts: 0, locked_until: null });
}
export async function finishSetup(code: string) {
  const r = await row(); await checkAttempt(r);
  if (!r.pending_secret) throw new Error("No setup is pending. Start setup again.");
  const secret = decrypt(r.pending_secret);
  if (!verifyTotp(secret, code)) { await fail(r); throw new Error("Incorrect authenticator code."); }
  await db("PATCH", "?id=eq.1", { totp_secret: encrypt(secret), pending_secret: null, totp_enabled: true, failed_attempts: 0, locked_until: null });
  return issueSession();
}
export async function loginWithTotp(code: string) {
  const r = await row(); await checkAttempt(r);
  if (!r.totp_enabled || !r.totp_secret) throw new Error("Authenticator setup is required.");
  if (!verifyTotp(decrypt(r.totp_secret), code)) { await fail(r); throw new Error("Incorrect authenticator code."); }
  await success(); return issueSession();
}
function sign(payload: string) {
  return createHmac("sha256", env("HUNTER_AUTH_SECRET")).update(payload).digest("base64url");
}
async function issueSession() {
  const payload = Buffer.from(JSON.stringify({ sub: "owner", exp: Math.floor(Date.now()/1000) + SESSION_SECONDS, nonce: randomBytes(12).toString("hex") })).toString("base64url");
  const jar = await cookies();
  jar.set(COOKIE, payload + "." + sign(payload), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: SESSION_SECONDS });
  return { authenticated: true };
}
export async function hasSession() {
  const jar = await cookies(), value = jar.get(COOKIE)?.value || "", [payload, signature] = value.split(".");
  if (!payload || !signature) return false;
  const expected = sign(payload);
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return data.sub === "owner" && Number(data.exp) > Math.floor(Date.now()/1000);
  } catch { return false; }
}
export async function endSession() {
  const jar = await cookies(); jar.set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
}
export async function revokeAuthenticator() {
  await db("PATCH", "?id=eq.1", { totp_secret: null, pending_secret: null, totp_enabled: false, failed_attempts: 0, locked_until: null });
  await endSession();
}
