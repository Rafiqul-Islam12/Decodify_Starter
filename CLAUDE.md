# Decodify: The Corrupted Kernel (hackathon, deadline ~22:50 Asia/Dhaka)

## Concept
Player "Patch" = debugger program inside a corrupted computer, repairing layers:
Boot Sector -> Memory Heap -> Network Stack -> Recycle Bin -> Kernel Core (+ secret level).
Core idea: "Hack the Game" literally. Players edit the game's own code in-game (Patch Terminals) to solve puzzles.
Visual language: cyan glow = hackable, red flicker = corrupted (dash-passable), gold shimmer = secret, glitching wall = hidden passage.
Signature features (never cut): Patch Terminal, decoding dev.comment walls, Rewind, Glitch Dash, ForkBomb, HUD-text-falls meta moment, hidden commands + secret level, ECHO AI + Director + AI Corrupted Sector (all with offline fallback).

## Hard rules
- Keep name "Decodify" on Title, index.html tab, README heading, package.json.
- Keep U unlock-all shortcut on Level Select.
- No API keys in src/. Never commit .env.local, node_modules, dist.
- Never crash/hang/softlock when AI is offline. No await in game loop.
- `npm run check` must pass at the end of every step.
- Extend via registry/entities/systems. Don't rewrite the engine.

## Work rules
- One STEP at a time, sub-tasks in order.
- After each sub-task: `npm run typecheck` (+ `npm run validate` if levels changed), then one git commit (conventional message). Check `git status` before adding.
- No Co-Authored-By or "Generated with Claude" lines in commits. Do not push.
- End of step: run `npm run check`, update Progress below, then reply with:
  STEP X REPORT: Status (COMPLETE/PARTIAL + missing) | Commits | check PASS/FAIL | What to test (numbered keys/actions + expected result) | Known issues
- If something is slow or risky, keep it simple, note it, move on.

## Token efficiency (limited usage)
- Read only files needed for the current step. Don't re-read docs/ or files already summarized here.
- Targeted edits, no full-file rewrites. Don't print large code in replies.
- Short replies: no explanations unless asked, just the report.
- Only typecheck per sub-task; full check once at step end.
- No browser/Playwright unless asked.

## Key files
Entities: src/entities/ (register in src/content/index.ts) | Levels: src/levels/ + worlds.ts | Physics: src/config/physics.ts
Theme: src/config/theme.ts, src/core/background.ts, src/core/textures.ts | Scenes: src/scenes/ | AI: src/ai/client.ts

## Controls
Move A/D/arrows, Jump Space/W/Z/Up, Dash Shift, Rewind X, Terminal E (in terminal: T or / or Tab = type a command), Hint H, Noclip N (unlocked), Mute M, CRT C, Restart R, Pause Esc/P (assist, volume, CRT, ECHO voice, ghost), Unlock all U, Tuning ~.
Touch: pad + jump, E, DASH, rewind buttons. Sector: Enter play/skip, R new seed, D daily seed.

## Progress (update at end of every step)
- STEP 1 DONE: layer themes + CRT/vignette (54fcdaf), neon art (10c7ac3), checkpoint (bf1b5b7), Glitch Dash + corrupt tile (6b6702e), Rewind (a0b657a), WebAudio synth + mute (49ae71c); HUD fix (ac547dc).
- STEP 2 DONE: Patch Terminals (2ab16fc), ForkBomb (302e435), firewall lasers (f980e99), MemoryLeak + level 1-4 (41d9953), unit tests (86d6f7d); fixes: checkpoint trigger (32483db), toast position (0b5ebe7), token softlock (82d6fee).
- STEP 3 DONE: dev.comment (b5d1091), fake.wall (0bce6c0), BUG markers (a079615), cmd.fragment + noclip + secret level + bash_history (0d7e2af), hud.fall meta moment. Not browser-tested yet.
- STEP 4 DONE: 1-1 (87a4f91), 1-2 (962b36d), 1-3 (ec44608), 1-4 + fx.darkness/platform.ghost (c53f258), 1-5 + leak triggerX + `finale` (ca7ad9a), secret (35f734d), titles. Not browser-tested.
- Levels: 1-1 Boot Sector, 1-2 Memory Heap, 1-3 Network Stack, 1-4 Recycle Bin, 1-5 Kernel Core, secret /dev/null. Each has `hints` [nudge, clue, solution] (LevelDef.hints) for ECHO. Token budget: tests/unit/tokenBudget.test.ts.
- HANDOFF PASS (audit + AI + polish):
  - Audit: jump envelope + reachability tests (9a46be2), runtime levels out of campaign (f3d3f89), no rewind into goo (b8b4fcd), touch E/DASH/rewind (af36fd5), shortfall message (029c0b2). All levels completable with margin; no geometry changed.
  - AI layer (64e92ee) + wiring (a4d7254): ECHO + HUD box + online/offline tag, hint ladder, NL terminal (askJson + local parser), Glitch Director (clamped), Corrupted Sector (AI -> validate -> register, seeded fallback), Corruptor, commit-style summary, optional voice.
  - UI (544bb57): boot title, file-tree level select, HUD rows, pause options, ranked result. Ending (641ded8), par times (04ea753), speedrun ghost, juice.
  - README rewritten. `npm run check` passes. Browser-tested offline only (Playwright + Chrome); real gateway, touch hardware and speech voice not tested.
