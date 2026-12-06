# OverTerm

**OverTerm is a desktop workspace for SSH, files, and infrastructure operations.** External AI clients will be able to connect to OverTerm through a limited, documented control interface. The model and its conversation stay in the external client; OverTerm owns server sessions, permissions, and visible execution.

> **Project status:** the desktop shell, local credential vault, and host and group catalog are available. SSH sessions, SFTP, and the external client interface are planned. [Vault and catalog guide in Russian](docs/vault.md)

[Русская версия](README.md) · [External clients and skills](docs/integration/external-clients.md) · [Roadmap](docs/plans/roadmap.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## How it is intended to work

OverTerm will not bundle an AI model, chatbot, or agent runtime, and it will not send context to an AI API. The user connects a compatible external client to OverTerm through a restricted control interface. A local MCP server is one candidate; transport, client authentication, and compatibility will be decided during prototyping.

The external client will receive an OverTerm skill pack with instructions for discovering sessions, working with commands and files, requesting approvals, and checking results. Skills help a client use the tools correctly; they do not grant permissions.

**Every action from an external client appears in OverTerm in real time:** host and session connections, submitted commands and output, approval requests, file transfers and progress, errors, completion, and cancellation. The app shows actual state, not just a message from the external model. Users can watch, deny an operation, stop control, or continue manually.

## Project goals

- Manual SSH work remains complete and does not require an AI client.
- External clients act through documented, restricted application tools.
- Sensitive operations require policy checks and, where appropriate, user approval.
- Secrets stay in OverTerm and are never exposed to an external model.
- Sessions, commands, output, files, and results are visible while work is happening.
- Data stays local; no account is required.
- The desktop app targets Windows, macOS, and Linux.

## Planned capabilities

This is the intended direction, not a list of implemented features.

| Area | Planned capabilities |
|---|---|
| Connections | SSH, SFTP, local terminal; later Jump Hosts and tunnels |
| Workspace | Tabs, independent sessions, Split View, host and file panels |
| Data | Local vault, groups, identities, keys, and Known Hosts |
| External control | Restricted interface for compatible AI clients and a separate skill pack |
| Live activity | Connections, commands, terminal output, file transfers, approvals, and errors |
| Control | Policies, approvals, cancellation, stop, and return to manual control |
| Files | SFTP, transfer progress, change review, approval, and recovery |

See the [roadmap](docs/plans/roadmap.md), [external client overview](docs/integration/external-clients.md), and [architecture brief](docs/architecture/overterm-plan.md).

## Technology direction

The source plan proposes Electron, React, TypeScript, xterm.js, `ssh2`, `node-pty`, SQLite, and Electron Builder. Specific dependencies and the external client connection protocol will be confirmed through technical prototypes.

## Run the shell

**Requirements:** Node.js 22.12+ (22.x) or 24+, npm, and internet access for the initial dependency and Electron runtime setup.

```powershell
npm ci
npm run dev
```

`npm run dev` builds and launches the desktop app. To build separately and launch the last build, run `npm run build` followed by `npm start`.

The shell does not connect to servers or external clients yet. See the [development guide](docs/development.md).

## Documentation

- [External clients and skills](docs/integration/external-clients.md)
- [Architecture and process boundaries](docs/architecture/system-overview.md)
- [Development guide](docs/development.md)
- [Threat model](docs/security.md)
- [Stages and exit criteria](docs/plans/roadmap.md)
- [Current plan](docs/plans/current.md)
- [External client skill pack](skills/README.md)
- [Work log](work-log/)

## Contributing

Bug reports, suggestions, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting changes. Do not post vulnerabilities, credentials, server addresses, or real logs in public issues; see [SECURITY.md](SECURITY.md) for reporting guidance.

## License

The project code is licensed under [GNU GPLv3 only](LICENSE). Third-party components may have their own licenses.
