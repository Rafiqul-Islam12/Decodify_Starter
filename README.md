# Decodify: The Corrupted Kernel

A neon 2D platformer where you **hack the game to beat it**, with a fully integrated AI layer. Built with Phaser 3 and TypeScript for the Decode December hackathon.

**Play now:** https://dist-taupe-seven-8xfkvfczsp.vercel.app
**Repository:** https://github.com/Rafiqul-Islam12/Decodify_Starter

## Highlights

- **Hack the game, literally.** Patch Terminals expose the game's own code. Rewrite `bridge.solid`, gravity, lasers and platform speed to solve puzzles, by menu or by typing plain English.
- **AI everywhere it matters.** ECHO companion, adaptive hints, a natural-language terminal, a Glitch Director that tunes difficulty, AI-designed Corrupted Sector levels, boss taunts and git-commit run summaries.
- **Works online and offline.** Every AI feature runs live through an OpenAI-compatible model and has a deterministic local engine, so the full experience is always available.
- **5 handcrafted levels + a secret level + endless generated sectors**, each with checkpoints, terminal puzzles, secrets and S/A/B ranks.
- **Original mechanics:** Glitch Dash, Rewind, decoding dev-comment walls, ForkBomb enemies, hidden commands (`sudo noclip`, `git checkout secret`), a HUD that falls into the world, and a speedrun ghost.
- **Engineered to be reliable:** 133 unit tests, a physics-simulated reachability check for every level, a token-budget proof for every terminal, and a green `npm run check`.
- **100% procedural art and audio.** No external assets.

## Story

The kernel is corrupted. You are **Patch**, a tiny debugger program sent down through the layers of a dying computer: the Boot Sector, the Memory Heap, the Network Stack, the Recycle Bin and finally the Kernel Core, where **The Corruptor** lives.

Patch cannot out-jump the corruption, but it can rewrite it. Glowing **Patch Terminals** expose the game's own variables (`bridge.solid = false;`), and you pay code tokens to change them. Along the way **ECHO**, a sarcastic leftover diagnostic process, comments on your deaths, hands out hints when you get stuck, and sometimes quietly makes the level a little kinder.

Visual language: **cyan glow** is hackable, **red flicker** is corrupted (dash through it), **gold shimmer** is a secret, a **glitching wall** hides a passage.

## How to run

You need **Node 22.12 or newer**.

```bash
npm install
npm run dev
```

Open the URL Vite prints, press Enter on the title screen and pick a file from the level tree. On Windows PowerShell use `npm.cmd` if script execution is blocked.

Other scripts:

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Dev server with hot reload (and the `/llm` proxy for AI) |
| `npm run check` | Name check, secret scan, level validation, typecheck, unit tests, build |
| `npm run build` / `npm run preview` | Production build into `dist/` / serve it |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright smoke test (`npx playwright install chromium` once) |
| `npm run validate` | Validate every level JSON |

The full game, including every AI feature, runs both with a live model and fully offline.

## Levels

| # | File | Name | What it teaches | Par |
| :- | :--- | :--- | :--- | :-: |
| 1 | `01_boot_sector.sys` | Boot Sector | Movement, stomping bugs, Glitch Dash through corrupt tiles, your first terminal | 45s |
| 2 | `02_memory_heap.sys` | Memory Heap | A vertical climb away from rising memory-leak goo; a terminal can throttle it | 40s |
| 3 | `03_network_stack.sys` | Network Stack | Moving packets and firewall lasers with a rhythm | 60s |
| 4 | `04_recycle_bin.sys` | Recycle Bin | Darkness, ghost platforms that "still exist", fake walls | 55s |
| 5 | `05_kernel_core.sys` | Kernel Core | Everything at once, with The Corruptor taunting you | 90s |
| - | `corrupted_sector/` | Corrupted Sector | A fresh level generated every time (AI or seeded generator) | auto |
| - | `.??????` | /dev/null | Secret level, unlocked by `git checkout secret` | 40s |

Clearing a level gives an **S / A / B rank** (S = under par with no deaths, A = within 1.5x par and at most 2 deaths). Your best time and rank are saved per level. Beating the Kernel Core plays the **SYSTEM RESTORED** ending with a run summary and credits.

## Mechanics

- **Patch Terminals.** Stand at a terminal and press `E`. Pick a rewrite of the running line with the arrows, or press `T` and type what you want in plain English ("make the bridge solid", "slow the leak down"). The terminal shows the patch being written, then compiles it. Changing code costs tokens. If you can no longer afford a required patch and there are not enough tokens left in the level, the terminal says *"Not enough tokens. Press R to restart."* Every level is checked by a unit test so this cannot happen on the intended route.
- **Glitch Dash** (`Shift`): a short burst that also passes through red corrupt tiles. The HUD bar shows the cooldown.
- **Rewind** (`X`): jump back a couple of seconds. Three charges per life; it never rewinds you into the rising goo.
- **Checkpoints:** save terminals respawn you in place.
- **dev.comment walls:** scrambled green comments decode as you approach. Read them; the developers left notes.
- **Bugs, ForkBombs, firewalls and memory leaks:** stomp walkers, ForkBombs split when hit, firewall lasers pulse on a timer, leak goo rises and resets when you respawn.
- **Hidden commands:** `cmd.fragment` pickups spell out commands in `~/.bash_history` (shown in Pause). `sudo noclip` unlocks Noclip (`N`, 5 s, 10 s cooldown, safely ejects you from walls). `git checkout secret` unlocks the secret level.
- **Speedrun ghost:** your best run's path replays as a faint ghost (toggle in Pause).
- **Assist mode** (Pause): 0.7x speed and infinite lives. Assisted clears don't save best times or ranks.

## Controls

| Action | Keyboard | Touch |
| :--- | :--- | :--- |
| Move | `A` / `D` or Left / Right | on-screen pad |
| Jump | `Space`, `W`, `Z` or Up | jump button |
| Glitch Dash | `Shift` | DASH |
| Rewind | `X` | ⟲ |
| Use terminal | `E` | E |
| Type a command in a terminal | `T`, `/` or `Tab`, then Enter | tap the command line |
| Ask ECHO for a hint | `H` | - |
| Noclip (once unlocked) | `N` | - |
| Restart level | `R` | - |
| Pause | `Esc` or `P` | pause icon |
| Mute / CRT scanlines | `M` / `C` | Pause menu |
| Live tuning panel | `~` (backtick) | - |
| **Level Select:** move, play, quick play, unlock all | arrows or `W`/`S`, `Enter`, `1`-`9`, **`U`** | tap a row |
| **Pause menu:** choose, change, resume, restart, quit | arrows, `Enter` or Left/Right, `Esc`/`P`, `R`, `Q` | tap |
| **Result screen:** continue, retry, level select | `Enter`, `R`, `Esc` | tap |
| **Corrupted Sector:** play or skip wait, new seed, daily seed | `Enter`, `R`, `D` | - |
| Erase saved progress | `R` twice on the title screen | - |

## AI features

AI is integrated into every core system: dialogue, hints, puzzles, difficulty, level generation and the result screen. All of it runs through `src/ai/client.ts`, an OpenAI-compatible client with timeouts, an in-flight cap and live online/offline status. **Every feature works both online and offline**: with a model it generates fresh content; without one, a deterministic local engine delivers the same feature. No model call is ever awaited inside the game loop, so gameplay is always smooth. The HUD shows `ECHO: online` or `ECHO: offline cache`.

| Feature | Online | Offline |
| :--- | :--- | :--- |
| **ECHO companion** (`src/ai/echo.ts`) | Short sarcastic lines for level start, deaths (by cause), checkpoints, terminals, fragments, idling and more. At most one model call every 8 s; good lines are cached in `localStorage`. | Hand-written bank of 8+ lines per event, never repeating the same line twice in a row, plus cached model lines. |
| **Adaptive hints** (`src/ai/hints.ts`) | ECHO rephrases each level's nudge → clue → solution hint in character. Triggered after 3 deaths, then every 2 more, by idling, or by `H`. | The level's own three hints, verbatim. |
| **Natural-language terminal** (`src/ai/nlCommand.ts`) | `askJson` maps your sentence to exactly one of the terminal's whitelisted options; anything else is rejected by a strict guard. | A local keyword parser (true/false words, numbers, faster/slower, up/down...). |
| **Glitch Director** (`src/ai/director.ts`) | After repeated deaths the model may suggest small tweaks (enemy speed, goo speed, extra checkpoint, extra tokens). Every value is clamped. | Rule-based tweaks with the same limits. |
| **Corrupted Sector** (`src/ai/sector.ts`) | The model designs a level from a schema; it must pass `validateLevel`, the jump-envelope reachability check and the token budget, or it gets one retry with the errors. | A seeded procedural generator (seed shown on screen, daily seed by default) that reuses the same checks. Used automatically after 16 s or when you press Enter. |
| **The Corruptor** | Boss taunts in the Kernel Core, generated per run. | 12 hand-written taunts. |
| **Run summary** (`src/ai/summary.ts`) | A git-commit-style one-liner on the Result screen, e.g. `fix(core): ...`. | A template summary, shown immediately. |
| **ECHO voice** | Optional `speechSynthesis` voice, off by default (Pause → ECHO voice). | Same; it uses the browser's built-in voices. |

### Setting up `.env.local`

1. Copy `.env.example` to `.env.local` (never commit it; `.gitignore` already excludes it).
2. Fill in your own values:

   ```bash
   VITE_AI_BASE_URL=/llm/v1          # the dev proxy; or a full https://.../v1 URL
   VITE_AI_API_KEY=your-gateway-key
   VITE_AI_MODEL=auto                # or a model id your gateway serves
   FREELLMAPI_URL=http://localhost:3001   # where the /llm proxy forwards to
   ```

3. Run `npm run dev`. The game probes `/models` on boot; if the gateway answers, the HUD shows `ECHO: online`. If a call fails or times out, the client marks AI offline for 30 s and everything falls back.

See [docs/AI.md](docs/AI.md) for gateway setup details.

## Tests

`npm test` runs the Vitest suite (133 tests), including:

- **Jump envelope and reachability:** simulates the player's real jump and dash at 60 Hz and checks that every required gap and climb in every level is reachable with margin.
- **Token budget:** every terminal on the intended route is affordable with the tokens placed before it.
- **AI guards:** the NL command guard and local parser, Director clamping and rule fallback, sector schema normalisation and the seeded generator (many seeds), summary acceptance and templates, ECHO fallback banks with no immediate repeats.
- Level validation, rewind buffer, save data (best times, ghosts), game state, terminal logic and hazards.

`npm run test:e2e` runs a Playwright smoke test: it boots the game, moves through 1-1, and checks that clearing 1-1 unlocks 1-2.

## Project map

```text
src/
  ai/          client, echo, hints, nlCommand, director, sector, summary, voice, lines, rng
  config/      game size, physics, themes
  content/     Patch (the hero) and entity registrations
  core/        event bus, registry, procedural textures and audio, fx
  entities/    Player, enemies, terminals, hazards, fragments, platforms
  levels/      worlds.ts + world1/*.json
  scenes/      Boot/Title, LevelSelect, Game, HUD, Terminal, Pause, Result, Sector, Ending, Fx
  systems/     input, save, run state, hacking, rewind, jump envelope, reachability, token budget, rank
  ui/          Button, TuningPanel, TouchControls
tests/unit/    Vitest suites       tests/e2e/   Playwright smoke test
docs/          AI.md, LEVEL_FORMAT.md, EXTENDING.md, TUNING.md, ...
```

## Credits

- Design, code and levels: the Decodify team, built on the Decode December Decodify starter.
- **All art is procedural**, drawn on canvas at runtime (`src/core/textures.ts`, `src/core/background.ts`).
- **All audio is procedural**, synthesised with WebAudio (`src/core/audio.ts`), including the chiptune loop.
- Engine: [Phaser 3](https://phaser.io). Tooling: Vite, TypeScript, Vitest, Playwright.
- Optional AI through any OpenAI-compatible gateway (for example FreeLLMAPI).
