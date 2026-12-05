# Security and trust boundaries

OverTerm handles remote access and potentially powerful AI-assisted actions. Security is part of the product architecture, not a later UI layer.

## Boundaries

- **Renderer:** presentation only; no Node.js integration, arbitrary filesystem/process APIs, vault access, or direct provider calls.
- **Preload:** a small allowlisted bridge. Validate payload shapes, lengths, IDs, and event subscriptions; do not expose generic IPC send/invoke methods.
- **Main process/services:** own SSH, filesystem operations, vault/keychain access, provider credentials, policy checks, and action dispatch.
- **Remote systems and files:** untrusted sources. Their text may be displayed or analyzed as data, but cannot alter system policy or authorize actions.
- **AI provider:** receives only task context allowed by the user and configured policy. Never include private keys, passwords, passphrases, vault keys, or unrelated host data.

## Required safeguards before executable AI tools ship

1. Central permission engine with default-deny behavior for undeclared operations.
2. Every request scoped to a known session/host ID and validated by the main process.
3. Human confirmation for high-impact operations and file writes, with a reviewable diff.
4. Visible command and output, cancellation, pause/takeover, and an emergency stop.
5. No automatic replay after disconnect or uncertain command completion.
6. Server host-key verification; changed keys block until a human decides.
7. Bounded output/context, timeouts, iteration limits, and secret redaction.
8. Audit events that record action/result metadata without credential material.

Until these controls exist and are reviewed, the UI scaffold must not expose executable AI tools, shell execution, or credential access.
