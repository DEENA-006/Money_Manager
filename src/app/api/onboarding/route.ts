import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { onboardingSchema } from "@/lib/validation/phase1";

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = onboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid onboarding settings",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { notifications_consent, ...settingsFields } = parsed.data;

  const { data: settings, error: settingsError } = await supabase
    .from("settings")
    .upsert(
      {
        user_id: user.id,
        ...settingsFields,
        onboarding_completed: true,
      },
      { onConflict: "user_id" }
    )
    .select("*")
    .single();

  if (settingsError) {
    return NextResponse.json(
      { error: "Unable to save onboarding preferences" },
      { status: 500 }
    );
  }

  await supabase.from("user_consents").upsert(
    {
      user_id: user.id,
      notifications_consent,
      notifications_consented_at: notifications_consent
        ? new Date().toISOString()
        : null,
      privacy_accepted_at: new Date().toISOString(),
    },
    { onConflict: "user_id" }
  );

  return NextResponse.json({ settings });
}
