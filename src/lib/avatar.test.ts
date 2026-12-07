import { describe, expect, it } from "vitest";

import { discordAvatarUrl, discordDefaultAvatar, githubAvatarUrl } from "@/lib/avatar";

describe("provider avatars", () => {
  it("uses the GitHub picture the API returned", () => {
    expect(githubAvatarUrl("knight", "https://avatars.githubusercontent.com/u/7?v=4")).toBe("https://avatars.githubusercontent.com/u/7?v=4");
  });

  it("falls back to the GitHub picture URL for the login", () => {
    expect(githubAvatarUrl("knight", "")).toBe("https://github.com/knight.png?size=128");
    expect(githubAvatarUrl("a b", "  ")).toBe("https://github.com/a%20b.png?size=128");
    expect(githubAvatarUrl("", "")).toBe("");
  });

  it("uses the uploaded Discord picture when there is one", () => {
    const id = "80351110224678912";
    expect(discordAvatarUrl(id, "8342729096ea3675442027381ff50dfe")).toBe(`https://cdn.discordapp.com/avatars/${id}/8342729096ea3675442027381ff50dfe.png?size=128`);
  });

  it("uses a stock Discord avatar when the member has no picture", () => {
    const id = "80351110224678912";
    const expected = Number((BigInt(id) >> 22n) % 6n);
    expect(discordAvatarUrl(id, "")).toBe(`https://cdn.discordapp.com/embed/avatars/${expected}.png`);
    expect(discordDefaultAvatar(id)).toBe(`https://cdn.discordapp.com/embed/avatars/${expected}.png`);
  });

  it("never invents a picture without an account id", () => {
    expect(discordAvatarUrl("", "")).toBe("");
    expect(discordAvatarUrl("", "8342729096ea3675442027381ff50dfe")).toBe("");
    expect(discordDefaultAvatar("  ")).toBe("");
  });

  it("still answers for an id that is not a snowflake", () => {
    expect(discordDefaultAvatar("not-a-number")).toBe("https://cdn.discordapp.com/embed/avatars/0.png");
  });
});
