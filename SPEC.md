# night-crew spec

A crew of agents that pays down SonarQube issues in `patient/` overnight, unattended for 6+ hours.
Every code change is written by Tirion. Nothing merges until SonarQube Cloud passes the pull request.

## Ground rules

- Node >= 22.18, ESM, plain JavaScript with JSDoc. Runtime dependency: `@future-agi/omega-core` only. No other new packages.
- Omega references are in `.refs/` (not committed). Where a recipe says `@omega/core`, import `@future-agi/omega-core`. Read the installed `.d.ts` files in `node_modules/@future-agi/omega-core/dist` when unsure. Never install from the `@omega` scope.
- Spawn processes with an argument array, never a shell string. Never print or store a token.
- Clean code by SonarQube's rules: small functions, low cognitive complexity, no unused code, no nested ternaries, `node:` imports, no duplicated blocks.
- The crew may only ever change files under `patient/`, never `patient/tests/`.
- Do not edit anything in `patient/` while building the crew.

## Files

- `src/config.js`: settings from environment with defaults: `SONAR_PROJECT_KEY` (required), `GITHUB_REPO` (required, `owner/name`), `SONAR_URL` (`https://sonarcloud.io`), `SHIFT_HOURS` (6.25), `JOB_INTERVAL_MINUTES` (12), `MAX_JOBS` (40), `STATE_DIR` (`.state`), `RUNS_DIR` (`runs`), `DRY_RUN`.
- `src/log.js`: append-only, timestamped log to `runs/<shiftId>/night-shift.log` (one readable line: ISO time, agent, message) and `events.jsonl` (same as JSON). Also echo to stdout.
- `src/state.js`: atomic JSON save (temp file, fsync, rename) and load.
- `src/sonar.js`: SonarQube Cloud Web API client using `fetch`. `SONAR_TOKEN` optional, sent as Bearer only if set. `listOpenIssues()` (`/api/issues/search?componentKeys=KEY&resolved=false&ps=500`, only `patient/` JS files, not tests), `pullRequestGate(prNumber)` (`/api/qualitygates/project_status?projectKey=KEY&pullRequest=N`), `mainGate()`. Timeouts, and 3 retries with backoff on network errors, 429 and 5xx. A 404 on a pull request gate means "not analysed yet".
- `src/tirion.js`: runs `tirion --prompt <text> --format result-json --timeout N` headless via Omega's `CommandSubagentRunner` where practical. Two uses: `think(prompt)` with `--mode ask`, and `fix(prompt, worktree)` with `--mode build --cd <worktree> --access workspace --prompt-permission-mode fail-on-ask --no-subagents`. Parse `final_text`, `session_id`, `exit_code`, `usage`. On a rate limit, provider error or exit 75, wait 5, 10, 20, then 30 minutes, logging each wait, instead of failing the job.
- `src/provider.js`: an Omega model provider (see `.refs/11-*`) whose `generate` calls `think()`, so Omega agents reason through Tirion. No tools, text only.
- `src/agents.js`: Omega agent specs, each with one role:
  - `scout`: given up to 12 candidate issues, choose the safest useful one. Returns JSON `{issueKey, why}`. If the reply is invalid, fall back to the first candidate and log that.
  - `fixer`: Tirion in build mode, told the file, line, rule and message, to make the smallest behaviour-preserving fix in that one file, fixing every instance of that same rule in the file, and not to run commands or touch tests.
  - `reviewer`: sees the issue and the diff only, and tries to find a behaviour change. Returns JSON `{approve, reason}`. An invalid reply counts as a rejection.
  - `reporter`: writes the morning report's short opening paragraph from the facts.
- `src/workflow.js`: one job is one Omega workflow (`defineWorkflow` + `AgentWorkflowRunner`), steps: `scout`, `prepare`, `fix`, `check`, `review`, `publish`, `gate`, `settle`. The runner's checkpoint is saved to disk before the next step begins (see `.refs/39-*`), so a killed process resumes at the unfinished step and never repeats a finished one.
- `src/steps.js`: the steps' code.
  - `prepare`: fetch `origin/main`, create branch `crew/<jobId>` in `.worktrees/<jobId>` from it. If it is left over from a crash, reset it.
  - `check`: reject if the diff is empty, touches anything outside `patient/*.js` or `patient/helper/*.js`, touches tests, or exceeds 200 changed lines. Then run the patient tests against the worktree with mocha from the root `node_modules`.
  - `publish`: commit as the repo's configured git user, push the branch, open a pull request with `gh`. Idempotent: reuse the commit, branch and pull request if a crash happened after they were made. The commit message ends with `Fixed-by: Tirion (session <id>)`.
  - `gate`: poll the pull request's quality gate every 20 seconds for up to 10 minutes. Only `OK` counts as a pass. No result in time is a failure, never a pass. The gate must belong to the pushed commit: compare with the analysed commit sha from `/api/project_pull_requests/list`.
  - `settle`: if check, review and gate all passed, squash-merge with `gh pr merge --squash --delete-branch --match-head-commit <sha>`. Otherwise close the pull request with a comment giving the reason, delete the branch. Remove the worktree. Idempotent.
  - A rejected step skips straight to `settle`; it does not crash the shift.
- `src/shift.js`: the loop. Loads or creates `.state/shift.json`. On start, if a job is unfinished, log `picked up again from step N of 8 (<step>)` and resume it from its checkpoint first. Starts one job every `JOB_INTERVAL_MINUTES`. Issues already attempted are not tried again. If there is no work, log it and check again at the next interval. Keep going until `SHIFT_HOURS` have passed since the shift first started, then write the report and exit 0. Log a heartbeat every 10 minutes while idle. A lock file with a pid stops two crews running at once; a stale lock is taken over.
- `src/report.js`: writes `runs/<shiftId>/morning-report.md` and `morning-report.html` (one self-contained page, no scripts, escaped text). Honest: merged, rejected and why, crashes and resumes, waits, main's quality gate, open issues before and after, tokens used, and a "Needs you" list. Every number comes from recorded state, never from a model.
- `bin/night-crew.js`: `start`, `status`, `report`.
- `test/*.test.js`: `node:test` tests with fakes, no network: log, state, sonar client, guardrails, agent reply parsing, report escaping, and a crash test that kills a child process with SIGKILL during `fix`, restarts it, and asserts that `scout` and `prepare` ran exactly once.
- `.env.example` and `README.md` (what it does, setup, run, pull-the-plug test, how the two tools work together, limits). Keep the README's credit for `patient/`.
