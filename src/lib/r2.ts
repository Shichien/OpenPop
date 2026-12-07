import "server-only";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { SignJWT, jwtVerify, errors as jwtErrors } from "jose";
import { HttpError } from "./http-error";
import { randomUUID } from "node:crypto";
import { sessionSecret } from "./config";

export const MAX_REPLAY_BYTES = 16 * 1024 * 1024;
let client: S3Client | undefined;
function storage() {
  const account = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  if (!account || !accessKeyId || !secretAccessKey || !bucket) throw new Error("R2 upload storage is not configured");
  client ??= new S3Client({ region: "auto", endpoint: `https://${account}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  return { client, bucket };
}

export async function prepareReplayUpload(userId: string, filename: string, size: number) {
  if (!filename || filename.length > 255 || !Number.isSafeInteger(size) || size < 1 || size > MAX_REPLAY_BYTES) {
    throw new HttpError("Replay files must be between 1 byte and 16 MB", size > MAX_REPLAY_BYTES ? 413 : 400);
  }
  const { client, bucket } = storage();
  const key = `replay-incoming/${userId}/${randomUUID()}`;
  const url = await getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key,
    ContentLength: size, ContentType: "application/octet-stream" }), { expiresIn: 300 });
  const token = await new SignJWT({ key, filename, size }).setProtectedHeader({ alg: "HS256" })
    .setSubject(userId).setAudience("replay-upload").setIssuedAt().setExpirationTime("15m").sign(sessionSecret());
  return { url, token };
}

export async function readReplayUpload(userId: string, token: string) {
  let payload;
  try {
    ({ payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"], audience: "replay-upload", subject: userId }));
  } catch (error) {
    if (error instanceof jwtErrors.JWTExpired) throw new HttpError("Upload permission expired. Please upload the file again.", 410);
    if (error instanceof jwtErrors.JOSEError) throw new HttpError("Invalid upload permission. Please upload the file again.", 400);
    throw error;
  }
  const { key, filename, size } = payload;
  if (typeof key !== "string" || !key.startsWith(`replay-incoming/${userId}/`) || typeof filename !== "string"
      || typeof size !== "number" || size < 1 || size > MAX_REPLAY_BYTES) throw new HttpError("Invalid upload permission. Please upload the file again.");
  const { client, bucket } = storage();
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key })).catch(error => {
    if (error.name === "NoSuchKey") throw new HttpError("The uploaded file is no longer available. Please upload it again.", 410);
    throw error;
  });
  if (object.ContentLength !== size || !object.Body) {
    await object.Body?.transformToWebStream().cancel();
    throw new HttpError("Uploaded replay size does not match the signed request");
  }
  const content = Buffer.from(await object.Body.transformToByteArray());
  if (content.length !== size) throw new HttpError("Incomplete replay upload. Please upload it again.");
  return { filename, content, key };
}

export async function deleteReplayUpload(key: string) {
  const { client, bucket } = storage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
