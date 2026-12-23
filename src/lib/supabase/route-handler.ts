import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getSupabasePublicEnv } from "@/lib/env";

interface PendingCookie {
  name: string;
  value: string;
  options?: Record<string, unknown>;
}

/**
 * Creates a Route Handler Supabase SSR client that captures auth cookies
 * set during `signInWithPassword`, `signUp`, `verifyOtp`, or `signOut` so
 * they can be attached explicitly onto the outgoing `NextResponse`.
 */
export async function createSupabaseRouteHandlerClient() {
  const { url, anonKey, isConfigured } = getSupabasePublicEnv();
  if (!isConfigured) {
    return null;
  }

  const cookieStore = await cookies();
  const pending = new Map<string, PendingCookie>();

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          pending.set(name, { name, value, options });
          try {
            cookieStore.set(name, value, options);
          } catch {
            // Safe when response headers carry pending cookies explicitly
          }
        });
      },
    },
  });

  const applyCookies = <T extends NextResponse>(response: T): T => {
    for (const cookie of pending.values()) {
      response.cookies.set(cookie.name, cookie.value, cookie.options);
    }
    return response;
  };

  return { supabase, applyCookies };
}
