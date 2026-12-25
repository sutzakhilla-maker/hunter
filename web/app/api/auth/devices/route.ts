import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated, revokeDevices } from "../../../../lib/auth";
export const runtime = "nodejs";
export async function DELETE(req: NextRequest) {
  if(!(await isAuthenticated(req))) return NextResponse.json({error:"Sign in again to manage trusted devices."},{status:401});
  try {
    await revokeDevices();
    return NextResponse.json({ok:true,message:"All trusted devices have been revoked. They will need a fresh authenticator code next time."});
  } catch(e) {
    return NextResponse.json({error:e instanceof Error?e.message:"Could not revoke trusted devices."},{status:500});
  }
}
