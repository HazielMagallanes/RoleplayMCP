import { describe, expect, it } from "vitest";
import { analyzeTurn } from "../logic.js";
import { ENFORCER_FIXTURES } from "./message-shapes.js";

describe("OpenCode message-shape fixtures", () => {
  for (const fixture of ENFORCER_FIXTURES) {
    it(fixture.name, () => {
      const analysis = analyzeTurn(fixture.messages, {
        prefix: "roleplay_",
        mode: fixture.mode,
        active: fixture.active,
        ...(fixture.agentName ? { agentName: fixture.agentName } : {}),
      });
      expect(analysis.agent).toBe(fixture.expect.agent);
      expect(analysis.isRoleplay).toBe(fixture.expect.isRoleplay);
      if (fixture.expect.changedState !== undefined) {
        expect(analysis.changedState).toBe(fixture.expect.changedState);
      }
      expect(analysis.dirty).toBe(fixture.expect.dirty);
    });
  }
});
