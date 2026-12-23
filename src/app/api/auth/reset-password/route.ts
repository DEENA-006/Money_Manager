import { NextResponse } from "next/server";
import { checkSensitiveRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseRouteHandlerClient } from "@/lib/supabase/route-handler";
import { mapAuthErrorToKey, resetPasswordBodySchema } from "@/lib/validation/auth";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "auth.errors.authFailed" }, { status: 400 });
  }

  const parsed = resetPasswordBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "auth.errors.passwordTooShort" },
      { status: 400 }
    );
  }

  const client = await createSupabaseRouteHandlerClient();
  if (!client) {
    return NextResponse.json({ error: "auth.errors.supabaseMissing" }, { status: 503 });
  }

  const { supabase, applyCookies } = client;
  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();

  if (userErr || !user) {
    return NextResponse.json({ error: "auth.errors.callbackFailed" }, { status: 401 });
  }

  const allowed = await checkSensitiveRateLimit(supabase, "reset_password", 5, 3600);
  if (!allowed) {
    return NextResponse.json({ error: "auth.errors.rateLimited" }, { status: 429 });
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (updateErr) {
    return NextResponse.json(
      { error: mapAuthErrorToKey(updateErr.message, "auth.errors.authFailed") },
      { status: 400 }
    );
  }

  return applyCookies(NextResponse.json({ ok: true, redirectTo: "/" }));
}
