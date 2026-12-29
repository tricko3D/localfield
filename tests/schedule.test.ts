import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultGateConfig } from "../src/config.ts";
import { evaluateMode, submissionDisposition } from "../src/schedule.ts";

describe("schedule and modes", () => {
  it("uses weekday windows: manual inside, closed outside", () => {
    const config = defaultGateConfig("Europe/Paris");
    // Monday 21 Dec 2026 19:00 CET = 18:00 UTC
    const evening = evaluateMode(config, new Date("2026-12-21T18:00:00Z"));
    assert.equal(evening.weekday, "monday");
    assert.equal(evening.inWindow, true);
    assert.equal(evening.effectiveMode, "manual");
    assert.deepEqual(submissionDisposition(evening.effectiveMode, evening.inWindow), {
      accept: true,
      status: "pending",
      holdReason: "manual",
    });

    const morning = evaluateMode(config, new Date("2026-12-21T09:00:00Z"));
    assert.equal(morning.inWindow, false);
    assert.equal(morning.effectiveMode, "closed");
    assert.equal(submissionDisposition(morning.effectiveMode, morning.inWindow).accept, false);
  });

  it("opens weekends all day", () => {
    const config = defaultGateConfig("Europe/Paris");
    const saturday = evaluateMode(config, new Date("2026-12-26T11:00:00Z"));
    assert.equal(saturday.weekday, "saturday");
    assert.equal(saturday.effectiveMode, "open");
    assert.equal(submissionDisposition("open", true).status, "approved");
  });

  it("hours mode queues outside the window and auto-approves inside it", () => {
    const config = defaultGateConfig("Europe/Paris");
    config.schedule.monday = {
      mode: "hours",
      windows: [{ start: "18:00", end: "23:00" }],
    };
    const inside = evaluateMode(config, new Date("2026-12-21T18:30:00Z"));
    assert.equal(inside.effectiveMode, "hours");
    assert.equal(inside.inWindow, true);
    assert.equal(submissionDisposition("hours", true).status, "approved");

    const outside = evaluateMode(config, new Date("2026-12-21T10:00:00Z"));
    assert.equal(outside.effectiveMode, "hours");
    assert.equal(outside.inWindow, false);
    assert.deepEqual(submissionDisposition("hours", false), {
      accept: true,
      status: "pending",
      holdReason: "hours",
    });
  });

  it("manual override wins over the weekday schedule", () => {
    const config = defaultGateConfig("Europe/Paris");
    config.override = "closed";
    const saturday = evaluateMode(config, new Date("2026-12-26T11:00:00Z"));
    assert.equal(saturday.scheduledMode, "open");
    assert.equal(saturday.effectiveMode, "closed");
    assert.equal(saturday.override, "closed");
  });
});
