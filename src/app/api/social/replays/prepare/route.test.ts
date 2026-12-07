import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { prepareReplayUpload } from "@/lib/r2";
import { HttpError } from "@/lib/http-error";
import { POST } from "./route";
vi.mock("@/lib/auth",()=>({requireUser:vi.fn()}));
vi.mock("@/lib/r2",()=>({prepareReplayUpload:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
function request(value: unknown) { return new NextRequest("https://pop.test/api/social/replays/prepare",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)}); }
it("returns 413 with JSON for oversized uploads",async()=>{
  vi.mocked(requireUser).mockResolvedValue({id:"user"} as never);
  vi.mocked(prepareReplayUpload).mockRejectedValue(new HttpError("Replay files must be between 1 byte and 16 MB",413));
  const response=await POST(request({filename:"large.json",size:17*1024*1024}));
  expect(response.status).toBe(413); expect((await response.json()).detail).toContain("16 MB");
});
it("returns 401 JSON when sign-in is required",async()=>{
  vi.mocked(requireUser).mockRejectedValue(new HttpError("Sign in first",401));
  const response=await POST(request({filename:"run.rtmc",size:100}));
  expect(response.status).toBe(401);expect(await response.json()).toEqual({detail:"Sign in first"});
});
it("rejects malformed JSON before reaching storage",async()=>{
  vi.mocked(requireUser).mockResolvedValue({id:"user"} as never);
  const response=await POST(new NextRequest("https://pop.test/api/social/replays/prepare",{method:"POST",body:"{"}));
  expect(response.status).toBe(400);expect(prepareReplayUpload).not.toHaveBeenCalled();
});
