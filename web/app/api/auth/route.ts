import { NextRequest, NextResponse } from "next/server";
import { createSession, DEVICE_COOKIE, equal, isAuthenticated, revokeSession, SESSION_COOKIE, trustedDevice, verifyTotp } from "../../../lib/auth";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  return NextResponse.json({ authenticated: await isAuthenticated(req) });
}
export async function POST(req: NextRequest) {
  try {
    const { password, code, trustDevice, deviceLabel } = await req.json();
    const expected=process.env.HUNTER_ACCESS_PASSWORD, secret=process.env.HUNTER_TOTP_SECRET;
    if(!expected || !secret) return NextResponse.json({error:"Set HUNTER_ACCESS_PASSWORD and HUNTER_TOTP_SECRET in the deployment environment."},{status:503});
    if(typeof password!=="string" || !equal(password,expected))
      return NextResponse.json({error:"Incorrect workspace password."},{status:401});
    const known=await trustedDevice(req.cookies.get(DEVICE_COOKIE)?.value);
    if(!known && (typeof code!=="string" || !verifyTotp(secret,code)))
      return NextResponse.json({error:"A valid Google Authenticator code is required for this new device."},{status:401});
    const created=await createSession(Boolean(trustDevice),typeof deviceLabel==="string"?deviceLabel:"Trusted browser");
    const response=NextResponse.json({ok:true, trustedDevice:known || Boolean(created.device)});
    const secure=process.env.NODE_ENV==="production";
    response.cookies.set(SESSION_COOKIE,created.session,{httpOnly:true,secure,sameSite:"strict",path:"/",maxAge:12*60*60});
    if(created.device) response.cookies.set(DEVICE_COOKIE,created.device,{httpOnly:true,secure,sameSite:"strict",path:"/",maxAge:30*24*60*60});
    return response;
  } catch(e) {
    return NextResponse.json({error:e instanceof Error?e.message:"Login failed."},{status:500});
  }
}
export async function DELETE(req: NextRequest) {
  try {
    await revokeSession(req.cookies.get(SESSION_COOKIE)?.value);
    const response=NextResponse.json({ok:true});
    response.cookies.set(SESSION_COOKIE,"",{httpOnly:true,path:"/",maxAge:0});
    return response;
  } catch(e) {
    return NextResponse.json({error:e instanceof Error?e.message:"Logout failed."},{status:500});
  }
}
