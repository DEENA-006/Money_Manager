import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createReauthToken, REAUTH_COOKIE_NAME } from "@/lib/account/reauth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createPinResetToken, PIN_RESET_COOKIE_NAME } from "@/lib/security/pin";
import { authCallbackQuerySchema } from "@/lib/validation/auth";

function sanitizeRedirectPath(nextParam?: string): string {
  if (!nextParam || !nextParam.startsWith("/") || nextParam.startsWith("//")) {
    return "/";
  }
  return nextParam;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const parsed = authCallbackQuerySchema.safeParse({
    code: searchParams.get("code") ?? undefined,
    token_hash: searchParams.get("token_hash") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    next: searchParams.get("next") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.redirect(`${origin}/login?error=auth_callback`);
  }

  const { code, token_hash: tokenHash, type, next } = parsed.data;
  const nextPath = sanitizeRedirectPath(next);

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${origin}/login?error=config`);
  }

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (data.user?.id && data.user.email) {
        await supabase
          .from("profiles")
          .update({ email: data.user.email, updated_at: new Date().toISOString() })
          .eq("user_id", data.user.id);
      }
      const res = NextResponse.redirect(`${origin}${nextPath}`);
      if (nextPath.includes("reset_pin=1") && data.user?.id) {
        res.cookies.set(PIN_RESET_COOKIE_NAME, createPinResetToken(data.user.id), {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: process.env.NODE_ENV === "production",
          maxAge: 600,
        });
      }
      if (
        data.user?.id &&
        (nextPath.includes("reauth=1") ||
          !type ||
          type === "magiclink" ||
          type === "email")
      ) {
        res.cookies.set(
          REAUTH_COOKIE_NAME,
          createReauthToken(data.user.id, "magiclink"),
          {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure: process.env.NODE_ENV === "production",
            maxAge: 600,
          }
        );
      }
      return res;
    }
  } else if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({
      type: type as EmailOtpType,
      token_hash: tokenHash,
    });
    if (!error) {
      if (data.user?.id && data.user.email) {
        await supabase
          .from("profiles")
          .update({ email: data.user.email, updated_at: new Date().toISOString() })
          .eq("user_id", data.user.id);
      }
      const res = NextResponse.redirect(`${origin}${nextPath}`);
      if (nextPath.includes("reset_pin=1") && data.user?.id) {
        res.cookies.set(PIN_RESET_COOKIE_NAME, createPinResetToken(data.user.id), {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: process.env.NODE_ENV === "production",
          maxAge: 600,
        });
      }
      if (
        data.user?.id &&
        (nextPath.includes("reauth=1") ||
          type === "magiclink" ||
          type === "email" ||
          type === "email_change")
      ) {
        res.cookies.set(
          REAUTH_COOKIE_NAME,
          createReauthToken(data.user.id, "magiclink"),
          {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            secure: process.env.NODE_ENV === "production",
            maxAge: 600,
          }
        );
      }
      return res;
    }
  }

  // Supabase double-confirm email changes redirect without code/token_hash on step 1 with ?message=
  if (searchParams.get("message")) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      if (user.email) {
        await supabase
          .from("profiles")
          .update({ email: user.email, updated_at: new Date().toISOString() })
          .eq("user_id", user.id);
      }
      const sep = nextPath.includes("?") ? "&" : "?";
      return NextResponse.redirect(`${origin}${nextPath}${sep}email_notice=step1`);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback`);
}
