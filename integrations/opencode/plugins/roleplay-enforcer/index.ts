/**
 * RoleplayMCP persistence enforcer for OpenCode.
 *
 * This is intentionally a *nudge*, not a second writer: it never invents state
 * or calls the roleplay MCP tools itself. It detects a roleplay turn that
 * changed state without a turn_commit and asks the agent to commit.
 *
 * The runtime is non-blocking: plugin setup returns immediately, event handling
 * runs in the background, and every OpenCode call is bounded by a timeout.
 *
 * Install with the installer (`pnpm opencode:install --apply --with-plugin`),
 * which copies this directory into the global plugins directory for
 * auto-discovery. Do not also add a `plugins` entry for it.
 *
 * For a manual project-local install, either copy it into
 * `.opencode/plugins/roleplay-enforcer` or point a single `plugins` entry at
 * this source directory (see integrations/opencode/config.example.jsonc),
 * never both.
 */
import { Plugin } from "@opencode/plugin";
import { setupEnforcer } from "./runtime.js";

export default Plugin.define({
  id: "roleplay-enforcer",
  setup(ctx) {
    return setupEnforcer(ctx, ctx.options ?? {});
  },
});
