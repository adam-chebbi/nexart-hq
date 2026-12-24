import { describe, expect, it } from "vitest";
import { cover, sizedName } from "./media";

describe("media sizes (PRD M5)", () => {
  it("cuts a wide picture from the centre to fill a square", () => {
    const c = cover(2000, 1000, 1080, 1080);
    expect([c.sx, c.sy, c.sw, c.sh].map(Math.round)).toEqual([500, 0, 1000, 1000]);
  });
  it("names each size", () => {
    expect(sizedName("shop photo.png", "story")).toBe("shop photo-story.jpg");
  });
});
