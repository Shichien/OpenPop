import { r2PublicUrl } from "@/lib/config";
import manifest from "../../../../runtime/unity-webgl/build-manifest.json";
export const runtime = "nodejs";
type Context = { params: Promise<{ path: string[] }> };
async function redirect(context: Context) {
  const parts = (await context.params).path;
  const directories = Object.values(manifest.versions).map(build => build.directory);
  if (!parts.length || !directories.includes(parts[0]) || parts.some(part => !part || part === "." || part === ".." || /[\\/]/.test(part))) {
    return new Response("Not found", { status: 404 });
  }
  return Response.redirect(`${r2PublicUrl}/unity-practice-builds/${parts.map(encodeURIComponent).join("/")}`, 307);
}
export function GET(_request: Request, context: Context) { return redirect(context); }
export function HEAD(_request: Request, context: Context) { return redirect(context); }
