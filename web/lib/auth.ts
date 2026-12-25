import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

const SESSION_COOKIE = "hunter_session";
const DEVICE_COOKIE = "hunter_trusted_device";
const b32 = (value: string) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "", out: number[] = [];
  for (const char of value.toUpperCase().replace(/=+$/,"").replace(/\s/g,"")) {
    const n = alphabet.indexOf(char);
    if (n < 0) throw new Error("HUNTER_TOTP_SECRET must be Base32.");
    bits += n.toString(2).padStart(5,"0");
  }
  for (let i=0;i+8<=bits.length;i+=8) out.push(parseInt(bits.slice(i,i+8),2));
  return Buffer.from(out);
};
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
function equal(a: string, b: string) {
  const x=Buffer.from(a), y=Buffer.from(b);
  return x.length===y.length && timingSafeEqual(x,y);
}
export function verifyTotp(secret: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const key=b32(secret), now=Math.floor(Date.now()/30000);
  for (let offset=-1;offset<=1;offset++) {
    const msg=Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(now+offset));
    const digest=createHmac("sha1",key).update(msg).digest();
    const pos=digest[digest.length-1]&15;
    const value=(digest.readUInt32BE(pos)&0x7fffffff)%1000000;
    if (equal(String(value).padStart(6,"0"),code)) return true;
  }
  return false;
}
async function db(path: string, method="GET", body?: unknown) {
  const base=process.env.SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Session database is not configured.");
  const r=await fetch(`${base.replace(/\/$/,"")}/rest/v1/${path}`,{
    method,cache:"no-store",headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json",Prefer:"return=representation"},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  if(!r.ok) throw new Error(`Session store returned ${r.status}.`);
  return r.json();
}
export async function isAuthenticated(req: NextRequest) {
  const token=req.cookies.get(SESSION_COOKIE)?.value;
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  try {
    const rows=await db(`hunter_sessions?token_hash=eq.${hashToken(token)}&revoked_at=is.null&select=expires_at&limit=1`);
    return Boolean(rows[0] && Date.parse(rows[0].expires_at)>Date.now());
  } catch { return false; }
}
export async function trustedDevice(token?: string) {
  if(!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const rows=await db(`hunter_trusted_devices?token_hash=eq.${hashToken(token)}&revoked_at=is.null&select=token_hash&limit=1`);
  if(!rows.length) return false;
  await db(`hunter_trusted_devices?token_hash=eq.${hashToken(token)}`,"PATCH",{last_seen_at:new Date().toISOString()});
  return true;
}
export async function createSession(trust: boolean, deviceLabel: string) {
  const session=randomBytes(32).toString("hex");
  const expires=new Date(Date.now()+12*60*60*1000).toISOString();
  await db("hunter_sessions","POST",{token_hash:hashToken(session),expires_at:expires});
  let device: string | undefined;
  if(trust) {
    device=randomBytes(32).toString("hex");
    await db("hunter_trusted_devices","POST",{token_hash:hashToken(device),label:deviceLabel.slice(0,80)||"Trusted browser"});
  }
  return {session,device};
}
export async function revokeSession(token?: string) {
  if(token && /^[a-f0-9]{64}$/.test(token))
    await db(`hunter_sessions?token_hash=eq.${hashToken(token)}&revoked_at=is.null`,"PATCH",{revoked_at:new Date().toISOString()});
}
export async function revokeDevices() {
  await db("hunter_trusted_devices?revoked_at=is.null","PATCH",{revoked_at:new Date().toISOString()});
}
export { SESSION_COOKIE, DEVICE_COOKIE, equal };
