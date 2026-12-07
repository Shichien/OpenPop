import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { prepareReplayUpload } from "@/lib/r2";
import { HttpError } from "@/lib/http-error";
import { errorJson, noStoreJson } from "@/lib/responses";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const user = await requireUser(request);
    let payload;
    try { payload = await request.json(); } catch { return errorJson("Invalid upload request", 400); }
    if (typeof payload?.filename !== "string" || typeof payload?.size !== "number") return errorJson("Invalid replay upload", 400);
    return noStoreJson(await prepareReplayUpload(user.id, payload.filename, payload.size));
  } catch (error) {
    if (error instanceof HttpError) return errorJson(error.message, error.status);
    console.error("Could not prepare replay upload", error);
    return errorJson("Upload storage is unavailable. Please try again.", 503);
  }
}
