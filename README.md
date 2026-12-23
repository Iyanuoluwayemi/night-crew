# Blackout

**A night crew of AI agents that kills real software in the middle of a save, finds what loses your data, and fixes it before morning.**

If a program dies while it is saving, you can lose the new version and the old one. Many small libraries save this way: they empty the file first, then write it again. Kill the program in between and the file is empty, or half there.

Every night, Blackout pulls the plug on four real open-source libraries, over and over. When data is lost, one agent picks the case, Tirion repairs our copy of the library, and the crew repeats every kill. Nothing is merged until every kill is survived, a reviewer agent agrees that behaviour is unchanged, and SonarQube's quality gate passes.

On the first attack, **31 of 57 kills lost data**. The report of the night is in [`runs/`](runs).

## What the crew does

| Who | Job |
|---|---|
| Breaker | Kills each library at every step of a save, and part way through each write |
| Scout (agent) | Chooses which failure to fix next, and says why |
| Fixer (Tirion) | Repairs the library in its own git worktree |
| Checker | Runs 31 behaviour tests, then repeats every kill. One lost save is a refusal |
| Reviewer (agent) | Refuses a fix that changes options, errors, permissions, symlinks or timing |
| Gate | Opens a pull request and waits for SonarQube to judge that exact commit |
| Attacker (agent) | When nothing is broken, chooses where to strike next, at random moments, until morning |
| Reporter (agent) | Writes the opening of the morning report. Every number comes from the records |

A refused fix is tried again, up to three times per operation, with the reasons for the earlier refusals.

## How the tools work together

- **Omega** runs the crew. Each fix is an eight-step Omega workflow (scout, prepare, fix, check, review, publish, gate, settle), saved to disk after every step. All agents are Omega agents, and Tirion is their model provider.
- **Tirion** writes every library fix. No other tool edits `libraries/` during a shift.
- **SonarQube Cloud** decides what is merged. An unfinished analysis, or one of another commit, is not a pass.

## See it for yourself

You need Node.js 22.18 or newer and Git.

```bash
npm install
npm run blackout -- --original
```

This attacks the libraries as we found them. Then attack our repaired copies:

```bash
npm run blackout
```

Add a library name to attack only that one, or `--random --seed 7 --kills 40` for random moments. `--json` prints the result for other programs, and `--help` lists everything. `npm test` runs all tests.

## Run a night shift

You also need the [Tirion CLI](https://github.com/tirioncode/tirion) signed in, `gh` signed in with push access, and a SonarQube Cloud project with automatic analysis. Set the values in [`.env.example`](.env.example) in your shell, then:

```bash
bash scripts/night-shift.sh
```

Watch it on a read-only page. The page only reads the crew's files, so it cannot disturb a shift:

```bash
node bin/panel.js
```

Then open http://127.0.0.1:4173.

### Pull the plug on the crew

Find the crew's process number in `.state/crew.lock` and stop it with `kill -9`. `scripts/night-shift.sh` starts it again after ten seconds, and it continues from the last finished step. The log then says `picked up again from step 3 of 8 (fix)`. A crash is counted in the morning report.

## How a kill works

The library saves in a real process. We count each call that changes the disk. Then we run the save again and send a real `SIGKILL` just before one of those calls, or after writing only part of the bytes. A new process then asks the library for the data. A kill is survived only if the value is exactly the old one or exactly the new one, and nothing else is missing.

A test that breaks for any other reason stops with an error. It never counts as survived or as lost.

## Limits

- We kill programs, not the power to a disk. A real power cut can also lose what the disk itself had not stored yet.
- We repair our own copies. The published packages are unchanged.
- Only the 12 save operations in [`src/lab.js`](src/lab.js) are tested.
- A guard limits each fix to 200 changed lines in one library.

## Who built this

- **Tirion**, Sonar's coding agent, was the main tool. It wrote most of the crew, the tests, the live page and every library fix.
- **Claude Code** was the other AI tool. It planned the work, reviewed Tirion's code, and wrote the core of the kill lab (`src/lab.js`, `src/lab/`), the shift loop (`src/shift.js`) and this README.

Started and finished during the Night Shift hackathon, December 2026.

## Licences

Blackout is [MIT licensed](LICENSE). The libraries belong to their authors, and each folder holds its MIT licence:
[jsonfile](https://github.com/jprichardson/node-jsonfile) 6.2.1 by JP Richardson,
[node-persist](https://github.com/simonlast/node-persist) 4.0.4 by Simon Last,
[data-store](https://github.com/jonschlinkert/data-store) 4.0.3 by Jon Schlinkert, and
[simple-json-db](https://github.com/nmaggioni/Simple-JSONdb) 2.0.0 by Niccolò Maggioni.
The page uses [Barlow Condensed](https://github.com/jpt/barlow) (SIL Open Font License).
