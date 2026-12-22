# Instructions for Codex

Read `CLAUDE.md` in full before doing anything here. It is the single source of truth for this project (hard rules,
architecture, performance budget, verification checklist) and applies to every agent. Do not copy its rules into this
file; change them there.

## Working with Claude Code
Codex and Claude Code share this one working tree.
- Only one agent edits at a time. When asked to review or give a second opinion, stay read-only and report findings.
- The tree often holds uncommitted work from the user or the other agent. Never revert, stash, reset or reformat it.
- Give findings as `file:line`, what goes wrong, and the smallest fix. Say what you verified and what you only suspect.
- If you disagree with the current approach, name one alternative and its cost, not a list.
- After editing, run `npm run typecheck` and `npm run build` and report the real result.
- Reply to the user in Vietnamese; keep code, comments and docs in English.

To ask Claude Code for a second opinion (needs network access, uses the user's Claude quota):
`claude -p "<question>" --permission-mode plan`
