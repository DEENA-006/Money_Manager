import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { isRecentAuthSatisfied, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { PIN_RESET_COOKIE_NAME, UNLOCK_COOKIE_NAME } from "@/lib/security/pin";

export async function POST() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const cookieStore = await cookies();
  const reauth = isRecentAuthSatisfied({
    userId: user.id,
    lastSignInAt: user.last_sign_in_at,
    reauthCookieValue: cookieStore.get(REAUTH_COOKIE_NAME)?.value,
  });
  if (!reauth.ok) {
    return NextResponse.json({ error: "reauth_required" }, { status: 403 });
  }

  const { error } = await supabase.auth.signOut({ scope: "global" });
  if (error) {
    return NextResponse.json({ error: "sign_out_failed" }, { status: 500 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.delete(UNLOCK_COOKIE_NAME);
  res.cookies.delete(PIN_RESET_COOKIE_NAME);
  res.cookies.delete(REAUTH_COOKIE_NAME);
  return res;
}
