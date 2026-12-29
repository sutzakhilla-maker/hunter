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
/**
 * Counts an attempt before the code is checked. The update only matches the counter value that was
 * read, so parallel guesses cannot share one slot. A correct code resets the counter.
 */
async function claimAttempt(r: any) {
  if (r.locked_until && Date.parse(r.locked_until) > Date.now()) throw new Error("Too many incorrect codes. Try again in 15 minutes.");
  const previous = r.failed_attempts || 0, count = previous + 1;
  const open = `&or=(locked_until.is.null,locked_until.lt.${new Date().toISOString()})`;
  const claimed = await db("PATCH", `?id=eq.1&failed_attempts=eq.${previous}${open}`, {
    failed_attempts: count >= 5 ? 0 : count,
    locked_until: count >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null
  });
  if (!claimed.length) throw new Error("Another sign-in attempt is in progress. Try again.");
}
async function success() {
  await db("PATCH", "?id=eq.1", { failed_attempts: 0, locked_until: null });
}
export async function finishSetup(code: string) {
  const r = await row();
  if (!r.pending_secret) throw new Error("No setup is pending. Start setup again.");
  await claimAttempt(r);
  const secret = decrypt(r.pending_secret);
  if (!verifyTotp(secret, code)) throw new Error("Incorrect authenticator code.");
  await db("PATCH", "?id=eq.1", { totp_secret: encrypt(secret), pending_secret: null, totp_enabled: true, failed_attempts: 0, locked_until: null });
  return issueSession();
}
export async function loginWithTotp(code: string) {
  const r = await row();
  if (!r.totp_enabled || !r.totp_secret) throw new Error("Authenticator setup is required.");
  await claimAttempt(r);
  if (!verifyTotp(decrypt(r.totp_secret), code)) throw new Error("Incorrect authenticator code.");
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

export async function resetAuthenticatorForSetup() {
  await db("PATCH", "?id=eq.1", { totp_secret: null, pending_secret: null, totp_enabled: false, failed_attempts: 0, locked_until: null });
  await tableDb("hunter_recovery_codes", "DELETE", "?used_at=is.null");
  await tableDb("hunter_trusted_devices", "PATCH", "?revoked_at=is.null", { revoked_at: new Date().toISOString() });
  await clearTrustedDeviceCookie();
}


const DEVICE_COOKIE = "hunter_trusted_device";
async function tableDb(table: string, method = "GET", query = "", body?: unknown) {
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(`${base}/rest/v1/${table}${query}`, {
    method, cache: "no-store",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Authentication storage failed (${response.status}). Apply the Hunter auth hardening migration.`);
  return response.json();
}
function tokenHash(token: string) {
  return createHmac("sha256", env("HUNTER_AUTH_SECRET")).update("hunter-device-v1:" + token).digest("hex");
}
export async function checkPasswordAttempt(fingerprint: string, success: boolean) {
  const base = env("SUPABASE_URL").replace(/\/$/, ""), service = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${base}/rest/v1/rpc/hunter_password_attempt`, {
    method: "POST", cache: "no-store",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_fingerprint: fingerprint, p_success: success })
  });
  if (!r.ok) throw new Error("Password rate-limit storage is unavailable.");
  return r.json() as Promise<boolean>;
}
export async function isTrustedDevice() {
  const jar = await cookies(), token = jar.get(DEVICE_COOKIE)?.value;
  if (!token || token.length < 40) return false;
  const rows = await tableDb("hunter_trusted_devices", "GET", `?token_hash=eq.${tokenHash(token)}&revoked_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=id`);
  if (!rows.length) return false;
  await tableDb("hunter_trusted_devices", "PATCH", `?id=eq.${rows[0].id}`, { last_used_at: new Date().toISOString() });
  return true;
}
export async function trustCurrentDevice(label: string) {
  const token = randomBytes(32).toString("base64url"), jar = await cookies();
  const previous = jar.get(DEVICE_COOKIE)?.value;
  if (previous) await tableDb("hunter_trusted_devices", "PATCH", `?token_hash=eq.${tokenHash(previous)}&revoked_at=is.null`, { revoked_at: new Date().toISOString() });
  await tableDb("hunter_trusted_devices", "POST", "", {
    token_hash: tokenHash(token),
    label: (label || "Trusted browser").slice(0, 100),
    expires_at: new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString()
  });
  jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 30 * 24 * 60 * 60 });
}
export async function listTrustedDevices() {
  return tableDb("hunter_trusted_devices", "GET", "?revoked_at=is.null&expires_at=gt." + encodeURIComponent(new Date().toISOString()) + "&select=id,label,created_at,last_used_at,expires_at&order=last_used_at.desc");
}
export async function revokeTrustedDevice(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid device id.");
  const rows = await tableDb("hunter_trusted_devices", "GET", `?id=eq.${id}&select=token_hash`);
  const jar = await cookies(), current = jar.get(DEVICE_COOKIE)?.value;
  const currentDevice = !!(current && rows[0]?.token_hash === tokenHash(current));
  await tableDb("hunter_trusted_devices", "PATCH", `?id=eq.${id}&revoked_at=is.null`, { revoked_at: new Date().toISOString() });
  if (currentDevice) { await endSession(); await clearTrustedDeviceCookie(); }
  return currentDevice;
}
export async function clearTrustedDeviceCookie() {
  const jar = await cookies(); jar.set(DEVICE_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
}
export async function createRecoveryCodes() {
  const codes = Array.from({ length: 10 }, () => {
    const raw = randomBytes(16).toString("hex").toUpperCase();
    return raw.match(/.{1,4}/g)!.join("-");
  });
  await tableDb("hunter_recovery_codes", "DELETE", "?used_at=is.null");
  await tableDb("hunter_recovery_codes", "POST", "", codes.map(code => ({ code_hash: createHmac("sha256", env("HUNTER_AUTH_SECRET")).update("hunter-recovery-v1:" + code.replace(/-/g, "")).digest("hex") })));
  return codes;
}
export async function consumeRecoveryCode(code: string) {
  const normalized = code.replace(/[^a-f0-9]/gi, "").toUpperCase();
  if (!/^[A-F0-9]{32}$/.test(normalized)) return false;
  const hash = createHmac("sha256", env("HUNTER_AUTH_SECRET")).update("hunter-recovery-v1:" + normalized).digest("hex");
  const rows = await tableDb("hunter_recovery_codes", "PATCH", `?code_hash=eq.${hash}&used_at=is.null`, { used_at: new Date().toISOString() });
  return rows.length === 1;
}
export async function recoveryCodesRemaining() {
  const rows = await tableDb("hunter_recovery_codes", "GET", "?used_at=is.null&select=id");
  return rows.length;
}

export function passwordAttemptFingerprint(ip: string) {
  return createHmac("sha256", env("HUNTER_AUTH_SECRET")).update("hunter-password-limit-v2:" + ip).digest("hex");
}
export async function loginWithRecoveryCode(code: string) {
  if (!(await consumeRecoveryCode(code))) throw new Error("Invalid or already used recovery code.");
  await issueSession();
  return { authenticated: true };
}

export async function establishSession() { return issueSession(); }
