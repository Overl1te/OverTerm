---
name: overterm-activity
description: Monitor an external client's live actions in OverTerm and respect user approvals, cancellation, and takeover.
---

# OverTerm live activity

1. Discover the event subscription/status tools available from the active OverTerm connection.
2. Correlate updates using the operation ID returned by OverTerm; do not infer success from the external client's own message.
3. Keep the user aware of connections, terminal input/output, approvals, file-transfer progress, errors, cancellation, and completed results as they appear in the application.
4. When an approval is pending, wait. On denial, stop that action.
5. When the user pauses, disconnects, stops, or takes over, stop sending further inputs immediately.
6. If events appear missing or out of order, ask OverTerm for a fresh snapshot before proceeding.
7. Never claim that stopping the external client also stopped a remote process unless OverTerm confirms that state.

The operation timeline in OverTerm is the source of truth. Do not expose or invent model reasoning as an execution record.
