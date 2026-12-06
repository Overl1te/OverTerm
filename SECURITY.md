# Security policy

OverTerm is in early development and is not ready for production infrastructure. External AI client connectivity is a planned feature and is not implemented in the current shell.

## Supported versions

No stable release has been published yet. Security fixes are currently considered for the default branch; released-version support will be documented when releases begin.

## Reporting a vulnerability

Please do not disclose vulnerabilities publicly or include credentials, private keys, server addresses, or real infrastructure logs in an issue. Use GitHub's **Private vulnerability reporting** for this repository if it is enabled. If that option is not available, contact the maintainer through the GitHub profile before sharing technical details. Provide a concise impact description and safe reproduction steps; do not test against systems you do not own or have permission to assess.

We will acknowledge reports when practical, assess impact, and coordinate a fix and disclosure timeline with the reporter. No response-time guarantee is currently published.

## Security design

See [docs/security.md](docs/security.md) and [the architecture overview](docs/architecture/system-overview.md). The current shell has no SSH or agent execution feature; do not treat this as a security-reviewed client.
