import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { UNLOCK_COOKIE_NAME } from "@/lib/security/pin";

export async function POST() {
  const { errorResponse } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const res = NextResponse.json({ locked: true });
  res.cookies.set(UNLOCK_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  });
  return res;
}
