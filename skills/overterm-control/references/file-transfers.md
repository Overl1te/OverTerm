# File transfer workflow

1. Discover the active OverTerm SFTP/file tools and confirm the selected host/session.
2. Resolve exact source and destination paths. Ask when either path or overwrite behavior is ambiguous.
3. Before upload or download, show the direction and target. Respect path scopes and permission checks.
4. Follow live progress and the returned transfer ID. Report pause, cancellation, conflicts, and failure as they occur.
5. Wait for the service's completed result and verify the resulting metadata when the app provides it.
6. Never claim success from a started transfer alone. Do not retry an uncertain transfer without checking partial-file state.
7. For edits, use OverTerm's review/diff and approval flow; do not overwrite a concurrently changed file.
