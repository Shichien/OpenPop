import { afterEach, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { readReplayUpload, prepareReplayUpload } from "./r2";
const secret = new TextEncoder().encode("test-upload-secret-that-never-leaves-tests");
vi.mock("./config", () => ({ sessionSecret: () => new TextEncoder().encode("test-upload-secret-that-never-leaves-tests") }));
afterEach(() => vi.unstubAllEnvs());
it("maps an expired correctly signed upload ticket to 410 before touching storage", async () => {
  const token = await new SignJWT({key:"replay-incoming/user/test",filename:"run.rtmc",size:10})
    .setProtectedHeader({alg:"HS256"}).setSubject("user").setAudience("replay-upload").setExpirationTime(1).sign(secret);
  await expect(readReplayUpload("user",token)).rejects.toMatchObject({status:410,message:expect.stringContaining("expired")});
});
it("rejects another user's ticket with 400", async () => {
  const token = await new SignJWT({key:"replay-incoming/owner/test",filename:"run.rtmc",size:10})
    .setProtectedHeader({alg:"HS256"}).setSubject("owner").setAudience("replay-upload").setExpirationTime("5m").sign(secret);
  await expect(readReplayUpload("other",token)).rejects.toMatchObject({status:400});
});
it("rejects oversized files with 413 before signing an object URL", async () => {
  await expect(prepareReplayUpload("user","run.rtmc",17*1024*1024)).rejects.toMatchObject({status:413});
});
