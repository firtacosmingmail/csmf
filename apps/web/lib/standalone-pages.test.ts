import { describe, expect, it } from "vitest";
import {
  isStandalonePage,
  standalonePageRewrites,
} from "./standalone-pages";

describe("isStandalonePage", () => {
  it("matches the Perseveo privacy policy, with or without a trailing slash", () => {
    expect(isStandalonePage("/perseveo/privacy")).toBe(true);
    expect(isStandalonePage("/perseveo/privacy/")).toBe(true);
  });

  it("does not match other paths", () => {
    expect(isStandalonePage("/")).toBe(false);
    expect(isStandalonePage("/perseveo")).toBe(false);
    expect(isStandalonePage("/perseveo/privacy/extra")).toBe(false);
    expect(isStandalonePage("/en/perseveo/privacy")).toBe(false);
    expect(isStandalonePage("/en")).toBe(false);
    expect(isStandalonePage("/toString")).toBe(false);
  });
});

describe("standalonePageRewrites", () => {
  it("rewrites each clean path to its file in public/", () => {
    expect(standalonePageRewrites()).toEqual([
      { source: "/perseveo/privacy", destination: "/perseveo/privacy.html" },
    ]);
  });
});
