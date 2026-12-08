/**
 * The handwritten line banks: ECHO's offline voice, The Corruptor's taunts and
 * the Glitch Director's notes. The model is asked to sound like these, and
 * when it is offline these ARE the lines, so the game reads the same either way.
 *
 * `{level}`, `{deaths}`, `{bugs}`, `{time}` and friends are filled in by echo.ts.
 */

export type EchoEvent =
  | 'level_start'
  | 'death'
  | 'checkpoint'
  | 'terminal'
  | 'fragment'
  | 'bugs'
  | 'speed'
  | 'idle'
  | 'director'
  | 'complete';

export const ECHO_EVENTS: readonly EchoEvent[] = [
  'level_start',
  'death',
  'checkpoint',
  'terminal',
  'fragment',
  'bugs',
  'speed',
  'idle',
  'director',
  'complete',
];

export const ECHO_BANK: Record<EchoEvent, readonly string[]> = {
  level_start: [
    'Mounting {level}. Try not to segfault on the welcome mat.',
    '{level} loaded. Integrity: questionable. Morale: mine, mostly.',
    'New layer, same corruption. Patch, you have the con.',
    'I compiled a map of {level}. It compiled me back. Rude.',
    "Booting {level}. If it smells like burnt RAM, that's normal.",
    'Welcome to {level}. Please keep your pointers inside the vehicle.',
    "{level}: zero tests, zero docs, infinite TODOs. Let's go.",
    'Ah, {level}. Last debugger here filed one bug report: "help".',
    'Running {level}. I will narrate. You will jump. Division of labour.',
  ],
  death: [
    'Process terminated. Have you tried not doing that?',
    'Crash logged. Bug #{bugs}. I am running out of sticky notes.',
    'That was a stack overflow of bad decisions. Respawning.',
    'Core dumped. Mostly you. Reassembling.',
    'Exception caught. By the floor. Again.',
    'Death count {deaths}. Still lower than this codebase\'s warning count.',
    'Rolling back to last known good state. That was not it.',
    'Null Patch exception. Restoring from backup.',
    'I would add a try/catch, but you are the catch.',
  ],
  checkpoint: [
    'State saved. Future you says thanks.',
    'Snapshot taken. I labelled it "probably fine".',
    'Save terminal online. Die responsibly.',
    'Checkpoint committed. No merge conflicts, for once.',
    'Progress persisted. Unlike the last three interns.',
    'Restore point set. Go ahead, be reckless. A little.',
    'Saved. I also saved a screenshot of your last jump. For training.',
    'Writing state to disk... done. The disk is sighing.',
  ],
  terminal: [
    'Patch applied. The code is now 3% less haunted.',
    'Hot-fix deployed straight to production. Bold. I respect it.',
    'You just edited the game while playing it. HR has been notified.',
    'Compiled clean. Somewhere a linter weeps with joy.',
    'Variable rewritten. The world has opinions about that.',
    'Nice patch. Ship it before anyone reviews it.',
    'Code tokens spent wisely. Mostly. I am not auditing.',
    'Reality updated. Please clear your cache.',
  ],
  fragment: [
    'Command fragment recovered. Someone left root access lying around.',
    'Ooh, a fragment. Collect them all, unlock bad ideas.',
    'Found part of a hidden command. The devs really did not plan for you.',
    'Fragment logged in ~/.bash_history. Check it in the pause menu.',
    'Secret word acquired. Use it for good. Or for speedruns.',
    "That glitter is a command fragment. Don't tell the sysadmin.",
    'Another piece of the exploit. The kernel is getting nervous.',
    'Fragment stored. I am pretending I did not see that.',
  ],
  bugs: [
    '{bugs} BUG markers on the map. We are building a monument.',
    'Bug count: {bugs}. At this rate we can open a museum.',
    'I am out of red ink. {bugs} bugs and counting.',
    '{bugs} bugs filed. All assigned to you. Congratulations.',
    'Heads up: the floor is mostly BUG labels now.',
    'Fun fact: {bugs} bugs is a respectable sprint for a real team.',
    'Every BUG note is a lesson. You have learned {bugs} lessons.',
    'The bug tracker would like a word. {bugs} words, actually.',
  ],
  speed: [
    'Whoa. You are moving faster than the garbage collector.',
    'That pace is suspicious. Did you find a cheat or just talent?',
    'Speedrun detected. I started a timer. You are welcome.',
    'Fast. Unreasonably fast. I am filing that as a feature.',
    'You are outrunning the corruption. It is jealous.',
    'At this rate the kernel will be fixed before my coffee boots.',
    'Blazing. Even the cache cannot keep up with you.',
    'New personal best pace. Please do not let it go to your heap.',
  ],
  idle: [
    'Still there? The goo is not going to fix itself. Unless it is.',
    'Idle detected. I can hear the fans spinning down.',
    'Thinking is allowed. So is pressing E near cyan things.',
    "Take your time. The corruption won't. But you go ahead.",
    'Are we debugging or meditating? Both is fine.',
    'Hint available: press H. I promise to be only slightly smug.',
    'Pondering? Classic. The terminal is right there, glowing at you.',
    'Standing still is also a strategy. A slow one.',
  ],
  director: [
    'Glitch Director here: I quietly turned the difficulty knob. Shh.',
    'Rebalanced this section. Do not tell the speedrunners.',
    'Patched the level a bit in your favour. You still have to do it.',
    'Adjusted the hazards. Not easy. Just less rude.',
    'I nudged the numbers. Call it a hot-fix for your nerves.',
    'Assist applied. Pride intact, mostly.',
    'Difficulty curve smoothed. The curve was crying.',
    'Tweaked the parameters. Same puzzle, fewer tears.',
  ],
  complete: [
    'Layer repaired. Somewhere a progress bar moved. Beautiful.',
    'Clean exit, code 0. I could get used to this.',
    'Integrity restored. I am updating my opinion of you.',
    'That layer will never corrupt again. Probably.',
    'Fixed. Committed. Pushed. Let us never speak of the bugs.',
    'Done. The kernel thanks you in hexadecimal.',
    'Repair complete. Next layer is already panicking.',
    'Good work, Patch. I logged it as "works on my machine".',
  ],
};

/** Extra death lines per cause; mixed with the generic bank. */
export const DEATH_CAUSE_BANK: Record<string, readonly string[]> = {
  pit: [
    'That pit had no floor. Classic undefined behaviour.',
    'Fell out of bounds. The void sends its regards.',
    'Gravity: 1. Patch: 0. Try a longer jump, or the dash.',
  ],
  spike: [
    'Spikes are not a suggestion. They are a hard constraint.',
    'Pointy data. Do not step on pointy data.',
    'Impaled on legacy code. Jump the red teeth.',
  ],
  laser: [
    'Firewall said no. Watch the blink, cross on the off beat.',
    'Fried by the firewall. Its rules were clearer than mine.',
    'Access denied, violently. Wait for the beam to flicker out.',
  ],
  goo: [
    'Swallowed by the memory leak. Climb faster or patch gc.config.',
    'Garbage collected. You were not garbage. Probably.',
    'The leak got you. Leaks always win if you stand still.',
  ],
  enemy: [
    'A bug bit back. Land on them, not into them.',
    'That process forked you up. Stomp from above.',
    'Hostile process collision. Jump on its head next time.',
  ],
  hazard: [
    'Hazard contact. The environment is also corrupted.',
    'Bad tile. Very bad tile.',
    'That hurt to watch. And I am a background process.',
  ],
};

/** Prefixes used when hints come from the authored ladder. */
export const HINT_PREFIX: readonly [string, string, string] = [
  'nudge: ',
  'clue: ',
  'solution: ',
];

/** The Corruptor, the boss voice of the Kernel Core (1-5). */
export const CORRUPTOR_BANK: readonly string[] = [
  'You patched four layers. I AM the fifth. And I do not compile.',
  '{deaths} deaths so far. I keep a list. It is very long.',
  'Your rewinds will not save you here, little debugger.',
  'I rewrote this kernel in my image. Segfault is my love language.',
  'Every token you spend makes my heap a little lighter. Thank you.',
  '{time} in my core and still alive? Irritating.',
  'The leak rises. So does my patience. Neither is infinite.',
  'You read the comments. Nobody reads the comments. Who ARE you?',
  'Flip gravity all you like. Down is wherever I say it is.',
  'Run back to Boot Sector. It is warmer there. And less me.',
  'I am not a bug. I am a feature nobody asked for.',
  'Compile this: you lose.',
];

/** One-line run summary templates (git commit style). */
export const SUMMARY_TEMPLATES = {
  complete: [
    'fix({scope}): survived {name} after {deaths} deaths, {rewinds} rewinds',
    'fix({scope}): patched {name} in {time} with {terminals} hot-fixes',
    'feat({scope}): cleared {name} in {time}, {deaths} deaths, {tokens} tokens spent',
  ],
  flawless: [
    'perf({scope}): flawless {name} in {time}, zero deaths',
    'feat({scope}): no-hit run of {name} in {time}',
  ],
  gameover: [
    'revert({scope}): {name} crashed after {deaths} deaths, needs another pass',
    'wip({scope}): {name} still corrupted, {deaths} deaths logged',
  ],
} as const;
