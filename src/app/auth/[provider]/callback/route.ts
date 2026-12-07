import { NextRequest, NextResponse } from "next/server";

import { authCookieAges, authCookieNames, authCookieOptions, callbackUrl, finishOAuth, isProvider, providerEnabled } from "@/lib/auth";
import { errorJson } from "@/lib/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  if (!isProvider(provider) || !providerEnabled(provider)) return errorJson("This sign-in method is not configured", 404);
  try {
    const result = await finishOAuth(request, provider);
    const response = NextResponse.redirect(new URL("/?login=success", callbackUrl(request, provider)), 303);
    response.cookies.set(authCookieNames.session, result.session, { ...authCookieOptions, maxAge: authCookieAges.session });
    response.cookies.delete(authCookieNames.oauth(provider));
    return response;
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : "OAuth sign-in failed", 400);
  }
}
