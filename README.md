# night-crew

An overnight crew that selects SonarQube Cloud issues, asks Tirion to make small fixes, runs the `patient/` test suite, and records auditable shift results. Nothing should merge unless the pull request passes SonarQube's quality gate. The project is an unattended-workflow scaffold: configure the GitHub and Sonar integrations before using it for real work.

## Setup

Requires Node.js >=22.18, Git, the `tirion` CLI, `gh`, a SonarQube Cloud project, and an authorized GitHub checkout. Install dependencies with `npm install`, then copy `.env.example` to `.env` and export its values in your shell (the program does not automatically read dotenv files). Set `SONAR_TOKEN` only in the environment when required; tokens are never logged. `SONAR_PROJECT_KEY` and `GITHUB_REPO` are required.

## Run

- `node bin/night-crew.js start` runs the shift.
- `node bin/night-crew.js status` displays recorded state.
- `node bin/night-crew.js report` regenerates the Markdown and self-contained HTML report.
- `npm test` runs offline tests.

Use `DRY_RUN=true` to avoid creating a worktree. State is stored in `.state/`; logs and reports go under `runs/<shift-id>/`. Pull the plug test: run the test suite's child-process SIGKILL test (`npm test`) to verify checkpoint resume during a fix. Do not kill a real shift just to test recovery.

## How the tools work together

Omega provides the model-provider contract; its provider delegates reasoning to the Tirion CLI. SonarQube supplies candidate issues and quality-gate status. Git, Mocha and GitHub CLI provide the local test and review workflow. Model-authored text is not used as a source for report counts.

## Limits

The bot is intentionally scoped to `patient/*.js` and `patient/helper/*.js`, never tests, and diffs over 200 lines are rejected. A reviewer can reject behavior-changing diffs. A missing or unanalysed quality gate is not a pass. Keep credentials out of files and do not enable a shift without validating credentials, branch protections, and the remote repository workflow.

`patient/` is a copy of [underscore.string](https://github.com/esamattis/underscore.string) 3.3.6 (MIT, by Esa-Matti Suuronen and contributors): an old, real library the crew maintains. It is not our work.
