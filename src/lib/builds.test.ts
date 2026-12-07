import { expect, it } from "vitest";
import { healthPayload, practiceBuildsPayload } from "./builds";
it("serves every Unity asset from R2 without any local game packages", () => {
  const payload = practiceBuildsPayload();
  expect(healthPayload().ok).toBe(true);
  for (const build of payload.versions) {
    expect(build.available).toBe(true);
    for (const key of ["loaderUrl","dataUrl","frameworkUrl","codeUrl","streamingAssetsUrl"] as const) {
      expect(new URL(build[key]!).hostname).toMatch(/r2\.dev$/);
    }
  }
});
