# 0034 — Complete MCP tool annotations

- **Status:** Accepted
- **Date:** 2026-12-24
- **Related:** [0032](../0032-full-per-file-coverage/README.md)

## Context

The MCP SDK defines `readOnlyHint`, `destructiveHint`, `idempotentHint` and
`openWorldHint` as optional annotation fields. All 41 registered tools published
only the subset relevant to their original registration, so clients and
directory scanners saw missing hints on every tool. OpenAI's directory rejects
tools unless all four hints are explicit booleans. A directory review also
reported partial tool-test coverage, but a repository-wide check found every
tool was already referenced and invoked across `mcp.test.ts` and
`tool-workflows.test.ts`.

## Decision

- Publish all four annotation hints as explicit booleans on every MCP tool.
- Match hints to handler behavior:
  - read-only list/get/context tools: `readOnlyHint: true`,
    `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false`;
  - destructive removals (`image_remove`, `inventory_remove`):
    `destructiveHint: true`;
  - creates, deltas, event recording, image attachment and inventory removal:
    `idempotentHint: false`; reads, absolute updates/sets/assignments,
    `turn_commit` retries and image removal: `idempotentHint: true`;
  - `image_attach` is the only open-world tool because it may fetch remote
    URLs/pages; every other tool is closed-world.
- Enforce the complete annotation contract and expected hint categories in
  `packages/mcp/test/contract.test.ts` so future tools cannot regress it.
- Keep the existing behavioral workflow tests as the primary tool coverage; do
  not duplicate them merely to satisfy a scanner that only inspected one test
  file or dynamic helper calls.

## Consequences

- Directory and client consumers receive complete, consistent tool hints.
- Adding a tool without all four hints or with mismatched behavior fails the
  MCP contract test.
- All 41 tools remain exercised through the existing contract and workflow
  suites; `docs/mcp-tools.md` documents the annotation semantics.
