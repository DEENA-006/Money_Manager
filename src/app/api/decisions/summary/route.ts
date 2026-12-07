import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { fetchPhase4WorkspaceBundle } from "@/lib/decisions/server-data";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const bundle = await fetchPhase4WorkspaceBundle(supabase, user.id);
  return NextResponse.json(bundle);
}
