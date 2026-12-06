# Contributing to OverTerm

Thanks for considering a contribution. The project is in early development, so architecture and scope are still evolving.

## Before you start

- Read the root `AGENTS.md`, `docs/plans/current.md`, and the relevant stage in `docs/plans/roadmap.md`.
- For a substantial change, open an issue or discussion first so the scope and security implications can be agreed.
- Avoid duplicating work already recorded in `work-log/`.

## Development setup

See [docs/development.md](docs/development.md). The current shell uses Electron, React, TypeScript, and Vite. Check the repository's current scripts in `package.json`.

## Pull requests

- Keep changes focused and describe the user-visible effect.
- Include the reason for the change and any trade-offs or limitations.
- Update documentation and the current stage plan when behavior or status changes.
- Add a separate dated work-log entry for the development pass, including how to use the change and the actual checks performed.
- Never claim checks passed unless they were run. Do not include credentials, server details, private keys, customer data, or production logs.
- Preserve the Electron security boundary: no Node access from renderer and no generic IPC bridge. External AI clients remain separate applications; follow `docs/integration/external-clients.md` for any control or event interface.
- For SSH, storage, or agent work, explain how authorization, failure, cancellation, and secret handling behave.
- Do not silently change protocol support or platform claims.

## Commit and release notes

Use clear, descriptive commit messages. Do not include assistant/AI branding in filenames. Releases will follow the roadmap and require security and platform checks before stable status is claimed.

## License

By submitting a contribution, you agree that it is provided under the repository's GNU GPL version 3 license. Ensure you have the right to contribute the code and identify third-party material and its license.
