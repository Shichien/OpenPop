import { expect, it } from "vitest";
import { noStoreJson } from "./responses";
it("streams large replay data while preserving Unicode across chunk boundaries", async () => {
  const payload = { replay: "a".repeat(32756) + "😀" + "骑士".repeat(1_000_000) };
  const response = noStoreJson(payload);
  expect(response.headers.get("content-length")).toBeNull();
  const reader = response.body!.getReader();
  let chunks = 0;
  const decoder = new TextDecoder();
  let json = "";
  for (;;) { const chunk = await reader.read(); if (chunk.done) break; chunks++; json += decoder.decode(chunk.value, { stream: true }); }
  json += decoder.decode();
  expect(chunks).toBeGreaterThan(1);
  expect(JSON.parse(json)).toEqual(payload);
});
