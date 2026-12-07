import { NextRequest, NextResponse } from "next/server";

import { authCookieAges, authCookieNames, authCookieOptions, beginOAuth, isProvider, providerEnabled } from "@/lib/auth";
import { errorJson } from "@/lib/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider } = await context.params;
  if (!isProvider(provider) || !providerEnabled(provider)) return errorJson("This sign-in method is not configured", 404);
  try {
    const flow = await beginOAuth(request, provider);
    const response = NextResponse.redirect(flow.authorizationUrl);
    response.cookies.set(authCookieNames.oauth(provider), flow.cookie, { ...authCookieOptions, maxAge: authCookieAges.oauth });
    return response;
  } catch (error) {
    return errorJson(error instanceof Error ? error.message : "Could not start OAuth sign-in", 400);
  }
}
