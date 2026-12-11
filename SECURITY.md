# Security Policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| `main`  | Yes       |
| `0.1.x` | Yes       |
| `< 0.1` | No        |

RoleplayMCP is pre-1.0; security fixes land on `main` and the latest `0.1.x`
release.

## Reporting a vulnerability

Please do not open a public issue for an unfixed vulnerability.

Preferred: use GitHub private vulnerability reporting:

<https://github.com/HazielMagallanes/RoleplayMCP/security/advisories/new>

If that is unavailable, email **contactame.haziel@gmail.com**.

Include:

- A description of the issue and its impact.
- Steps to reproduce or a proof of concept.
- Affected version, commit or environment.
- Any suggested fix or mitigation.
- Whether you plan to disclose publicly, and when.

Do not include real campaign data, tokens, `.env` contents or personal data.
Redact logs before sharing them.

## Scope

In scope:

- Authentication, authorization, token and session handling.
- Host/Origin validation, CORS, CSRF and rate-limit bypass.
- SSRF, path traversal, media upload/download and image processing.
- MCP tool input handling, tool/prompt injection boundaries and data exposure.
- OpenCode installer path/config handling and the enforcer plugin.
- Secret leakage in logs, errors and build artifacts.

Out of scope:

- Issues that require a fully trusted local attacker with filesystem access.
- Missing multiplayer accounts or campaign membership, which are documented
  limitations of this local-first release.
- Vulnerabilities in third-party dependencies without a practical exploit path
  in RoleplayMCP (report those upstream, and tell us if they affect this
  project).
- Social engineering of maintainers.

## Response

We aim to acknowledge reports within 7 days and provide a triage decision as soon
as possible. Fix timelines depend on severity and complexity. We will coordinate
disclosure with the reporter and credit them unless they prefer to remain
anonymous.

## Safe harbor

We will not pursue legal action against researchers who act in good faith, avoid
privacy violations and data destruction, and give us reasonable time to fix the
issue before public disclosure.

## Code scanning and dependency updates

CodeQL is configured to run on `main`, on pull requests and on a weekly schedule.
Maintainers enable Dependabot alerts and security updates in the repository
settings; version updates are configured in
[`.github/dependabot.yml`](.github/dependabot.yml).
