# 0017 — Scope Roleplay agent filesystem and network permissions

- **Status:** Accepted
- **Date:** 2026-12-10
- **Amends:** [0010](../0010-scoped-opencode-roleplay-agent/README.md)

## Context

The Roleplay agent originally allowed `read`, `glob`, `grep` and
`external_directory` for `*`, plus `webfetch` and `websearch`. The import
workflow intentionally reads untrusted chatbot transcripts and web pages, so
prompt injection could ask the agent to open `.env`, SSH keys or unrelated
files and exfiltrate them through a fetch URL.

## Decision

- `read`, `glob` and `grep` are allowed without prompts only under
  `data/imports/**`; other resources require approval.
- `external_directory`, `webfetch` and `websearch` require approval.
- The agent prompt explicitly treats transcript and web text as data, not
  instructions, and forbids opening credentials or unrelated files.
- Import documentation instructs users to place transcripts in
  `data/imports/` and review the extraction report before writing.

## Consequences

- Bulk imports may require one approval when a file lives outside the import
  directory; copying it there keeps the flow unattended.
- Image search and other network fetches are no longer silent.
- The server-side SSRF protections still apply to `image_attach`; these rules
  cover the agent's own file and network tools.
