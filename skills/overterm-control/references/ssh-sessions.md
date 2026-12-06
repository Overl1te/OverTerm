# SSH session workflow

Use only OverTerm tools discovered from the active connection. This workflow describes intent and does not define API method names.

1. List hosts that the current user made available; do not enumerate hidden host records.
2. Resolve the user's target to one host. If more than one match exists, ask rather than guess.
3. Request a connection and wait for the OverTerm session ID and live connection event.
4. If the server fingerprint is unknown or changed, stop and ask the user to review it in the app.
5. Before a command, bind the request to that session and explain its purpose. Use bounded diagnostic operations first.
6. Follow the operation's live status and terminal output. Confirm the command result through OverTerm's reported exit state where available.
7. On disconnect, stop dependent operations. Never replay a command with an unknown completion state.
8. Close only the session the user asked to close; report the final session state.
