---
inclusion: fileMatch
fileMatchPattern: "**/*.test.ts"
---

# Testing rules

- Use vitest for unit tests. Run one-shot with `vitest run`. Do not leave watch mode running in the background.
- Use fast-check property-based tests for pure logic:
  - The navigation router: BACK at (0,0) always returns to the parent screen; the working screen overrides any open drawer; only the Sessions and Stop keys stay live while Kiro works; when Kiro finishes, the deck returns to home.
  - The scene scheduler: the frame index wraps around the frame count, and each key gets exactly one tile per frame.
- Put OS automation behind an interface: keystrokes, clipboard, screenshots, AppleScript or JXA, and the ACP child process. Tests inject a mock. No test sends a real keystroke or touches the real clipboard.
- Test the hook server requirements: binds to `127.0.0.1`, state-changing routes accept POST only, and a request with an `Origin` header is rejected.
- When a property test finds a bug, record it in `docs/kiro-usage-journal.md` with the date, and note what a unit test would have missed.
