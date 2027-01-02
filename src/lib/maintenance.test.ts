import { describe, expect, it } from "vitest";
import { maintenanceAction } from "./maintenance";

describe("production maintenance", () => {
  it("only applies when explicitly enabled on Vercel production", () => {
    expect(maintenanceAction("preview", "1", "/api/results")).toBe("continue");
    expect(maintenanceAction("production", undefined, "/api/results")).toBe("continue");
    expect(maintenanceAction("production", "1", "/api/results")).toBe("unavailable");
  });
  it("allows the privacy page and static assets, and blocks other paths", () => {
    expect(maintenanceAction("production", "1", "/")).toBe("landing");
    expect(maintenanceAction("production", "1", "/privacidad")).toBe("continue");
    expect(maintenanceAction("production", "1", "/_next/static/css/app.css")).toBe("continue");
    expect(maintenanceAction("production", "1", "/api/auth/callback/google")).toBe("unavailable");
    expect(maintenanceAction("production", "1", "/privacidad/other")).toBe("unavailable");
  });
});
