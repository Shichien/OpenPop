import { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { practiceVersion, practiceProfile, loadPracticeProfile, savePracticeProfile } from "@/lib/practice-profile";
import { errorJson, noStoreJson } from "@/lib/responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const version = practiceVersion.safeParse(request.nextUrl.searchParams.get("version"));
  if (!version.success) return errorJson("Unsupported game version");
  const user = await currentUser(request);
  return noStoreJson({ userId: user?.id ?? null, profile: user ? await loadPracticeProfile(user.id, version.data) : null });
}

export async function PUT(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return errorJson("Invalid request origin", 403);
  const user = await currentUser(request);
  if (!user) return errorJson("Sign in to save your practice profile", 401);
  const text = await request.text();
  if (text.length > 4_000_000) return errorJson("Practice profile is too large", 413);
  let body;
  try { body = JSON.parse(text); } catch { return errorJson("Invalid JSON"); }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return errorJson("Invalid practice profile");
  if (body.userId !== user.id) return errorJson("Account changed; reload your practice profile", 409);
  const version = practiceVersion.safeParse(body.version);
  const profile = practiceProfile.safeParse(body.profile);
  if (!version.success || !profile.success) return errorJson("Invalid practice profile");
  await savePracticeProfile(user.id, version.data, profile.data);
  return noStoreJson({ saved: true });
}
