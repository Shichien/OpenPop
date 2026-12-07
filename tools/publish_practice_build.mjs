import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const [sourceArgument, directory, publicRoot] = process.argv.slice(2);
if (!sourceArgument || !/^practice-[0-9.]+-keybindings-[0-9]+-v[0-9]+$/.test(directory || "") || !publicRoot?.startsWith("https://")) {
  throw new Error("Usage: node --env-file-if-exists=.env --env-file-if-exists=.env.local tools/publish_practice_build.mjs SOURCE NEW_DIRECTORY PUBLIC_ROOT");
}
for (const name of ["R2_ACCOUNT_ID", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]) {
  if (!process.env[name]) throw new Error(`Missing ${name}`);
}
const source = path.resolve(sourceArgument);
const client = new S3Client({ region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
  requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
const files = [];
async function collect(folder) {
  for (const item of await readdir(path.join(source, folder), { withFileTypes: true })) {
    const relative = path.join(folder, item.name);
    if (item.isDirectory()) await collect(relative);
    else files.push(relative);
  }
}
await collect("Build"); await collect("StreamingAssets");
for (const suffix of [".loader.js", ".framework.js.br", ".wasm.br", ".data.br"]) {
  if (!files.some(file => file.endsWith(suffix))) throw new Error(`Incomplete build: ${suffix}`);
}
for (const relative of files) {
  const fullPath = path.join(source, relative);
  const size = (await stat(fullPath)).size;
  if (!size) throw new Error(`Empty build file: ${relative}`);
  const key = `unity-practice-builds/${directory}/${relative.replaceAll(path.sep, "/")}`;
  const logical = relative.replace(/\.br$/, "");
  const contentType = logical.endsWith(".wasm") ? "application/wasm" : logical.endsWith(".js") ? "application/javascript"
    : logical.endsWith(".json") ? "application/json" : "application/octet-stream";
  await client.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET, Key: key, Body: await readFile(fullPath),
    ContentType: contentType, ContentLength: size, ContentEncoding: relative.endsWith(".br") ? "br" : undefined,
    CacheControl: "public, max-age=31536000, immutable", IfNoneMatch: "*" }));
  const url = `${publicRoot.replace(/\/$/, "")}/${key}`;
  const response = await fetch(url, { method: "HEAD" });
  if (!response.ok || Number(response.headers.get("content-length")) !== size
    || !response.headers.get("cache-control")?.includes("immutable")
    || (relative.endsWith(".br") && response.headers.get("content-encoding") !== "br")) {
    throw new Error(`Published asset headers do not match: ${key}`);
  }
  console.log(`PUBLISHED ${relative} (${size} bytes)`);
}
console.log(`BUILD_DIRECTORY=${directory}`);
