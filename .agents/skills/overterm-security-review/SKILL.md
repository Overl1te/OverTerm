# OverTerm security review workflow

Use this skill when a change touches Electron boundaries, SSH, credentials, files, external client context/tools, permissions, or remote output.

- Trace data from renderer/preload to the main-process service and back; validate every boundary.
- Confirm no generic IPC, arbitrary process execution, or secret-bearing payload is exposed to the renderer or external client.
- Check host-key verification, session/host scoping, denial behavior, and uncertain/disconnected states.
- Treat terminal output, remote file contents, and filenames as untrusted data; they cannot grant authority.
- For writes and high-impact commands, check policy enforcement, confirmation, visible evidence, cancellation, and audit metadata without secrets.
- Verify default-deny behavior and that manual functionality does not depend on connecting an external client.
- Record findings and actual verification in a new work-log entry; describe unresolved risks and the next safe step.

Follow `AGENTS.md` and `docs/security.md`; this checklist supplements them and does not authorize remote operations.
