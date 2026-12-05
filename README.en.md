# OverTerm

**OverTerm is a desktop workspace for SSH, remote files, and infrastructure operations.** It is designed for people and AI agents to use the same visible tools: commands and results stay in view, while policies and user approvals govern access.

> **Project status:** early development. This repository currently contains an architecture plan, documentation, and an initial application shell. SSH connections, secret storage, file transfer, and agent capabilities are not implemented yet. Do not use the current build to access production infrastructure.

[Русская версия](README.md) · [Roadmap](docs/plans/roadmap.md) · [Architecture brief](docs/architecture/overterm-plan.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## Why OverTerm

A conventional SSH client shows a terminal, while an AI tool often operates separately and hides execution details. OverTerm is designed as one workspace connecting hosts, terminal sessions, files, task plans, and action results.

The application remains useful without an AI provider. Data is stored locally; connecting to a hosted AI API will be optional and may incur charges from that provider.

## Project goals

- **Hands-on SSH work** with hosts, groups, tabs, and files.
- **Explicit access control:** an agent proposes actions, the application checks permissions, and the user approves sensitive changes.
- **Observable execution:** commands, output, errors, and file changes appear in the same workspace.
- **Secret protection:** passwords, private keys, and master keys stay in local protected storage and are never sent to a model.
- **Local storage with no required account.**
- **Windows, macOS, and Linux** for desktop; mobile is considered after a stable desktop release.

## Planned capabilities

This is the intended direction, not a list of implemented features.

| Area | Planned capabilities |
|---|---|
| Connections | SSH, SFTP, local terminal; later Jump Hosts and port forwarding |
| Workspace | Tabs, independent sessions, Split View, host and file panels |
| Data | Local vault, groups, identities, keys, and Known Hosts |
| AI | Ask, Plan, and Agent modes; provider adapters; bounded context |
| Control | Permission checks, approval for risky actions, pause, stop, and human takeover |
| Files | SFTP, change review, approval, and file recovery |

See the [roadmap](docs/plans/roadmap.md) for stages and exit criteria. Diagrams and the source technical brief are in [`docs/architecture/`](docs/architecture/README.md).

## Technology direction

The source plan proposes Electron, React, TypeScript, xterm.js, `ssh2`, `node-pty`, SQLite, and Electron Builder. These dependencies and their behavior across operating systems still need validation during the prototype stage. The initial Electron + React + TypeScript shell does not mean the architectural choices are final.

## Run the shell

**Requirements:** Node.js 22.12+ (22.x) or 24+, npm, and internet access for the initial dependency and Electron runtime setup.

```powershell
npm ci
npm run dev
```

`npm run dev` builds the app and launches the desktop window. To build separately:

```powershell
npm run build
npm start
```

The shell does not make network connections or execute commands. See the [development guide](docs/development.md) for setup and troubleshooting.

## Documentation

- [Development guide](docs/development.md)
- [Architecture and process boundaries](docs/architecture/system-overview.md)
- [Threat model and security](docs/security.md)
- [Stages and exit criteria](docs/plans/roadmap.md)
- [Current stage](docs/plans/current.md)
- [System diagrams](docs/architecture/README.md)
- [Work log](work-log/)

## Contributing

Bug reports, suggestions, and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before submitting changes. Please do not post vulnerabilities, credentials, server addresses, or real logs in public issues; see [SECURITY.md](SECURITY.md) for reporting guidance.

## License

The project code is licensed under **GNU General Public License v3.0 only**. See [`LICENSE`](LICENSE) for the full text. Third-party components may have their own licenses; review them before redistributing a build.


