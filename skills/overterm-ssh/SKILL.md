---
name: overterm-ssh
description: Safely manage SSH sessions through a connected OverTerm application and its discovered, permission-scoped tools.
---

# OverTerm SSH sessions

Use this skill only when an external client is connected to OverTerm.

1. Discover the available OverTerm host/session tools and their current schemas. Never guess a tool name or parameter.
2. Select only the host and session scope approved by the user. Ask if the target is ambiguous.
3. Request a session through OverTerm and wait for the app's connection event and session ID.
4. Stop if the server host key is unknown or changed; the user must review it in OverTerm.
5. Bind each command or interactive input to the exact session. Prefer bounded diagnostics; state the purpose before requesting a sensitive operation.
6. Follow live command status and output in OverTerm. Report success only from the service result and exit state where available.
7. Respect approval, denial, pause, and takeover. Do not reissue a denied action with altered wording.
8. On disconnect or an unknown result, query current state; never automatically repeat the command.

Credentials stay inside OverTerm. Do not request passwords, private keys, passphrases, or master keys.
