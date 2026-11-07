Working conventions for PhantomDeck:

- All written output is in English: code, comments, UI text, docs, specs, steering files and commit messages, regardless of the language I chat in.

- Work step by step. After each completed step or task, make one small commit with a conventional-commit message (feat:, fix:, docs:, chore:, test:, refactor:). Show me `git status` and the commit before moving on.

- After each completed task: run the relevant tests, and only if they pass make one commit with a conventional message (feat:, fix:, docs:, chore:, test:, refactor:) and then push to origin main. If tests fail, fix them first; never commit or push a failing state. Never force-push. Never push rules.txt, secrets, tokens or personal data.

- Spec-driven: requirements.md, design.md and tasks.md are created only inside a Spec session, one phase at a time, and I approve each phase before the next starts. Do not write implementation code before tasks.md is approved.

- Never commit rules.txt. Never add .kiro/ to .gitignore. Never commit secrets, tokens or personal data.

- If something is uncertain, say so and list it as an open question instead of guessing.

- Never trust a date from session info. Get today's date by running `date` before writing any date into a file.
- Screenshots stay in /tmp. Never commit one unless I ask.
- A screenshot is one frame. It does not replace the manual hardware tasks.
