# Roadmap

Stages follow the supplied technical brief. Dependencies and completion criteria are gates: a later stage must not quietly absorb unfinished security or platform work.

| Stage | Scope | Depends on | Exit criteria |
|---|---|---|---|
| 0. Foundation and prototypes | Requirements, threat model, dependency/platform prototypes, ADRs | — | Decisions and risks recorded; build path and security boundaries validated |
| 1. Base application | Electron shell, React/TypeScript, navigation, settings, IPC/event foundations | 0 | App starts; isolated renderer uses a typed allowlisted bridge |
| 2. Vault and Keychain | Local data model, migrations, encryption, identities, lock/unlock | 1 | Encrypted data round-trips; lock behavior and recovery are documented |
| 3. Hosts and Groups | CRUD, nested groups, inheritance, search, Quick Connect | 2 | Host config usable without AI; inheritance and restrictions are deterministic |
| 4. SSH terminal engine | SSH auth, known hosts, PTY, terminal input/output, resize, reconnect states | 1–3 | Manual SSH session works; unknown/changed host keys are gated |
| 5. Sessions and workspace | Multiple sessions, tabs, split view, local terminal, input ownership | 4 | Sessions remain isolated across tabs and views |
| 6. Shell integration | Command boundaries, exit status, cwd/readiness, interactive detection | 4–5 | Supported shell reports command results accurately |
| 7. AI core | Provider adapters, context limits, tool registry, runtime without execution tools | 1–2, 6 | Provider responses stream; secrets excluded; tools are typed and non-executing |
| 8. AI MVP | Permission engine and visible, confirmed actions; pause/stop/takeover | 7 | Bounded diagnostic task succeeds with visible commands/results and safe stop |
| 9. SFTP | Local/remote browser, transfers, queue, conflicts, scoped read tools | 4–5 | Manual transfer works; AI reads through shared authorized services |
| 10. AI file editor | Monaco, version checks, diff, approval, backup/restore | 8–9 | Approved edit applies safely; conflict prevents overwrite |
| 11. Snippets, history, autocomplete | Reusable commands, search/history, multi-host review, suggestions | 6–8 | User can save/search/reuse; execution follows shared permission path |
| 12. Advanced connections | Jump hosts, forwarding, certificates/hardware keys, Mosh, Telnet | Stable SSH | Each declared platform/method has documented integration evidence |
| 13. Advanced AI | Multi-host scopes, SFTP/tunnel control, policies, workspace following | 8–12 | Multi-host task stays inside explicit scope and produces auditable results |
| 14. Release | Full regression, security/performance audit, installers/signing/update docs | 0–13 | Release criteria met for declared OSes; critical issues resolved |

## Release map

- `v0.1 Core Terminal`: stages 0–5
- `v0.2 AI MVP`: stages 6–8
- `v0.3 AI Workspace`: stages 9–11
- `v0.4 Advanced Connections`: stage 12
- `v0.5 Advanced Agent`: stage 13
- `v1.0 Stable Release`: stage 14

The source estimate is 32 person-weeks to v1.0 and 17 to the first AI MVP, excluding mobile. Treat it as an early estimate, not a commitment; update after prototypes and scope decisions.
