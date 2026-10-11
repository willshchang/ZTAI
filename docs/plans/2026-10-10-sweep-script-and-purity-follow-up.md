# Plan: the sweep script, two more purity words and one threat-model line

Accepted by Will on 2026-10-10, with three changes that are folded in and listed under "Changes at acceptance". A small follow-up to M1 PR 3 (#7), which merged on 2026-10-10. Branch: `chore/sweep-script`, off `main` after that merge.

## Context

PR 3 ended with a hand mutation sweep of 203 mutations, run from a script that lived in the session's scratchpad. A reviewer could read the table in the PR body but could not rerun it. The M1 plan's drift section holds the decision to commit the script in its own PR.

Two smaller things ride along, both decided with Will on 2026-10-10 while closing PR 3:

- `Temporal.Now` and `AbortSignal.timeout` were on the verifier's list of impure code that the purity rules miss. The other five on that list were closed in PR 3.
- One line for the threat model, so nobody reads the purity checks as more than they are.

No new dependency. Nothing in `engine/src` changes.

## Files

| File | What it holds |
|---|---|
| `engine/sweep/sweep.ts` | The runner |
| `engine/sweep/mutations.ts` | The list: id, file, the text to find, the text to put in its place, a plain description. The 203 entries from PR 3 plus the new ones |
| `engine/sweep/apply.ts` | The one rule every entry must meet: its "find" text occurs exactly once in its file |
| `engine/test/unit/sweep-entries.test.ts` | Fails if any entry breaks that rule, or if two entries share an id. So a stale entry is caught by `npm test` on the day the code changes, without running the sweep |
| `engine/package.json` | A `sweep` script: `node sweep/sweep.ts` |
| `.gitignore` | `.sweep/` |
| `eslint.config.mjs` | `.sweep/` ignored; `Temporal` and `AbortSignal` added to the restricted globals |
| `engine/test/unit/policy/purity.test.ts`, `lint-rules.test.ts` | The two words in the text scan, and a sample each |
| `docs/THREAT_MODEL.md` | One line in row E8 |
| `CLAUDE.md` | The command, and one line under Conventions |
| `docs/plans/2026-10-04-m1-engine-core.md` | The follow-up note marked done |

The sweep files are TypeScript, run directly by Node like the rest of the engine, so `tsc` and ESLint check them and the entries test can import the list.

## Design choices

**The sweep mutates a copy, never the real tree.** The runner copies `engine/` and `eslint.config.mjs` into `.sweep/` at the repo root, a folder git ignores. Every mutation is applied to the copy, the tests run in the copy, and the mutated file is put back from the real tree, which is never written to. The copy is deleted at the end. If the run is killed halfway, the worst case is a leftover `.sweep/` folder, which the next run deletes before it starts. A mutated file can never be left in the code you commit.

**Why inside the repo and not in the system temp folder.** Node finds packages by walking up from the file that imports them. From `.sweep/engine/...` it reaches the repo's own `node_modules`, so `fast-check` and `eslint` resolve with no install and no link. From a temp folder they would not. The build checks this first; if it does not work cleanly, the fallback is the backup-and-restore the session script used, and this plan's drift section says why.

**What is left out of the copy.** `node_modules`, the `sweep/` folder itself, and the entries test. The entries test must not run inside the copy: once a mutation has replaced an entry's "find" text, that test would fail for every mutation and every one would look caught.

**It refuses to start on a dirty working tree,** and prints the commit hash at the top of its output and in the Markdown table. A sweep result is a statement about one exact commit.

**How it decides.** Before the first mutation it runs the tests in the copy; they must pass. For each mutation it applies one text change, runs `node --test "test/**/*.test.ts"` in the copy and reads how many tests failed and which. A mutation that fails no test is a survivor. A mutation that only property tests catch is reported apart, since those depend on a random seed.

**Exit code.** 0 when every mutation fails a test. 1 when any survives, when an entry's "find" text is missing or occurs more than once, or when the tests fail before the first mutation. 2 when it refuses to start.

**Arguments.** Ids to run only those (`npm run sweep -- X1 X2`). `--markdown` to print the table as Markdown for a PR body.

**Not in CI.** It takes minutes. The M1 plan gives mutation testing in CI to StrykerJS (PR 12). This script is the hand sweep made repeatable, for the writer and the reviewer.

**Not named `test:sweep`.** The verifier's hook allows `npm run test*`, and the verifier must stay read-only. Under the name `sweep` it can't run it.

**The two purity words.** `Temporal` and `AbortSignal` as restricted globals in the lint block (policy, directory and `canonical/canonical.ts`) and as words in the text scan, on word boundaries. Samples: `Temporal.Now.instant()` and `AbortSignal.timeout(1)`.

**The threat-model line,** word for word, in row E8, where the purity checks are described:

> Type policies are trusted, reviewed code. The purity checks catch mistakes, not a determined author. Untrusted type policies would need a sandbox.

## Tests

1. The entries test: every entry's "find" text occurs exactly once in its file; ids are unique; every file an entry names exists; the list is not empty.
2. `apply.ts`: one occurrence is replaced; zero and two occurrences are refused; a replacement that holds `$&` or `$1` is put in as plain text.
3. The two new words: caught by lint in all three places, caught by the scan, and fine as part of a longer word.
4. The runner itself is exercised by running it: `npm run sweep` must end with every mutation failing a test.

## Sweep of the new controls

New entries in the list, so the script sweeps its own additions:

| # | File | Mutation |
|---|---|---|
| W1 | `eslint.config.mjs` | Remove `Temporal` from the restricted globals |
| W2 | `eslint.config.mjs` | Remove `AbortSignal` from the restricted globals |
| W3 | `purity.test.ts` | Remove the word `Temporal` from the scan |
| W4 | `purity.test.ts` | Remove the word `AbortSignal` from the scan |

By hand, since the script can't sweep the test that guards it: break `apply.ts` so it accepts two occurrences, and break the entries test's id check; each must fail a test. Restored from scratchpad copies, never `git checkout --`.

## Steps

1. Branch `chore/sweep-script` off `main` after #7 merged. Commit this plan (`docs:`).
2. Check that tests run from a copy under `.sweep/`. Stop and fall back if they don't.
3. The runner, the list, the entries test (`chore:`).
4. The two words in both nets, with samples and entries W1 to W4 (`fix:`).
5. The threat-model line, `CLAUDE.md`, the M1 plan note (`docs:`).
6. Verification below, output pasted.
7. Both gitleaks scans. Push only if both are clean.
8. Push, open the PR with the plan link, the sweep table and the checks.
9. Update the handoff file. Review runs in a fresh session; the reviewer runs the sweep on Linux as the independent check. Will merges.

## Verification

- `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:hooks`.
- `npm run sweep`: every mutation fails a test; the commit hash is printed; `git status` is clean afterwards and no `.sweep/` folder is left.
- Killing the runner halfway leaves the real tree untouched (`git status` clean).
- On a dirty tree it refuses to start.

## Not in this PR

Running the sweep in CI (StrykerJS, PR 12). Any change under `engine/src`. PR 4.

## Changes at acceptance

Will accepted the plan on 2026-10-10 with these changes, all folded in above:

1. **Mutate a copy.** The first plan mutated the real files and restored them from backup copies. Will asked for the copy to be what is mutated, in a gitignored folder inside the repo, so a hard crash can never leave a mutated file in the real tree, with the backup-and-restore as the fallback if packages don't resolve from there.
2. **Keep the dirty-tree refusal,** and print the commit hash in the output and in the Markdown table.
3. **No verifier run for this PR.** The reviewer's sweep on Linux is the independent check.

The open items went as recommended: the script lives in `engine/sweep/`; the threat-model line goes in row E8 only; the entries test is kept.

## Drift from the plan

Kept current as the build goes.

- **The copy works; no fallback was needed.** All 348 tests ran from a copy under `.sweep/` on the first try, with `fast-check` and `eslint` found in the repo's `node_modules` by walking up. The lint test works there too, because the lint config is copied next to the engine.
- **The `sweep/` folder is in the copy after all.** The plan left it out. The ASCII guard now scans `engine/sweep` (below), so in the copy that folder has to exist. Only `node_modules` and the entries test are left out.
- **The ASCII guard covers `engine/sweep`.** While writing the runner, the file-writing tool turned a `\u` escape into the real character, the trap `CLAUDE.md` names. I found it by scanning the file by hand. The character is now built from its code, and `source-ascii.test.ts` scans the sweep folder, so a test catches it next time.
- **The lint config ignores `.sweep/`,** so a leftover copy is never linted as source.
- **Only "caught by a fixed test" is a pass.** A mutation that only property tests catch makes the runner exit 1, like a survivor. The plan said it would be "reported apart"; a pass that depends on a random seed is not a pass.
- **The command from the repo root was `npm run sweep --workspace engine`** in the first build. The plan gave `npm run sweep`, which then worked only inside `engine/`. The review added a root script, so the short form works at the root now (see below).
- **One commit holds the runner and the two purity words,** where the steps listed two. The list file carries entries for both, so they could not be split cleanly.
- **Measured.** The full sweep takes 348 seconds on this machine (Windows, Node 24.21.0) for 207 mutations. Three mutations take 7.5 seconds.
- **Checked by hand:** a run killed after 12 seconds left `git status` clean and a leftover `.sweep/`, which the next run removed. On a dirty tree the runner refuses and exits 2. An unknown id exits 2. On a throwaway branch, an entry that only changes a comment was reported as SURVIVED and the runner exited 1; the branch was deleted.
- **Hand sweep of the sweep's own guards, six mutations, each fails a test:** `apply.ts` accepting more than one occurrence; the replacement passed as a pattern; an empty "find" counted as found; two entries with one id; a stale entry; a path that leaves the repo. Restored from scratchpad copies.
- **A mistake of mine, caught before any push.** The working tree is shared with Will's terminal. After the merge it was switched from `chore/sweep-script` back to `main` while this session was working, and my next two commits (the plan and the code) landed on local `main`. I noticed when a later `git log` showed the wrong commit. Nothing was pushed. I fast-forwarded `chore/sweep-script` to the two commits and pointed local `main` back at `origin/main`. `CLAUDE.md` now says to check the branch in the same command as every commit.
- **Not exercised:** the "caught by property tests only" path has code but no case that triggers it, since every entry today is caught by a fixed test.

### After the review of PR 8

The reviewer ran the PR on Linux with Node 24.21.0: 355 tests pass, the sweep ends with 207 of 207 caught by a fixed test, exit 0, the tree is clean and `.sweep/` is removed. Six small fixes before merge, aligned with Will on 2026-10-11 and built in the same turn. No verifier run; the reviewer reruns on Linux.

1. **The test reporter is named.** The runner passes `--test-reporter=spec`. The reviewer found that on Node 22 the default output had no lines the runner could read, and every mutation read as "property tests only".
2. **A run that does not complete has its own verdict.** `DID NOT COMPLETE`, which makes the sweep exit 1, where before it counted as caught. It covers a run with no summary line and a run where tests failed but none could be named (what item 1's bug looked like). The test run has a time limit of 180 seconds; a run stopped at the limit counts as caught, with the detail "timed out", because a mutation that makes the tests run forever has been noticed.
3. **The entries test checks where an entry points:** under `engine/`, or one of the named extra files the runner copies.
4. **One comment in the runner:** don't run two sweeps at once in the same repo. They share the one `.sweep/` folder.
5. **`npm run sweep` works from the repo root.** A script in the root `package.json` hands over to the engine's.
6. **The pre-commit hook refuses a commit on `main`.** It asks git which branch `HEAD` is on, refuses `main`, refuses if git can't answer, and lets a detached `HEAD` through (a rebase commits there). The check runs before the secret scan. Eight new hook tests. This is the guard for the mistake recorded above: commits landing on local `main`.

What had to change to make sweep lines possible for items 1, 2 and 6:

- **A new module, `engine/sweep/judge.ts`,** holds how a test run is read: the test arguments, the time limit, the verdict, and what counts as a pass. It has its own tests (`sweep-judge.test.ts`), one of which runs Node the way the sweep does and reads the real output, so the reporter check is not against a canned string. Entries J1 to J9 break it.
- **The sweep can check an entry against the git hook tests.** An entry may say `suite: 'hooks'`; the runner copies `.githooks/` into its working copy and runs `git-hooks.test.mjs` there. Entries K1 to K6 break the pre-commit hook.
- **The hook test asks git where the repo is,** where before it worked that out from its own folder. Run from the copy, it must still check the real repo's index.
- **The hook tests put git on the hook's PATH through a folder that holds only git.** The hook now needs git, and git's own folder may hold gitleaks, which those tests must not find.

Not done, and why:

- **No sweep line for the `timeout` option itself** being passed to the child process. That line is in the runner, which has no test of its own; `judge.ts` holds the limit and what a timeout means, and those are swept (J4, J9). Removing the option from the runner would only show up as a hang.
- **Two sweeps at once are warned against, not prevented.** A lock file was not asked for.

**Counts.** Engine tests: 367 (355 before). Hook tests: 98 (91 before). Sweep: 222 entries (207 before): J1 to J9 and K1 to K6 are new. The full run and its time are in the PR body.

### After the reviewer's rerun of the review fixes

The reviewer reran commit `1be7d8b` on Linux: 367 and 98 tests pass, the sweep ends 222 of 222, the tree is clean, and the pre-commit hook blocks a commit on `main` in a live clone. One minor finding, fixed:

- **J1 was caught only by the time limit on Linux.** J1 removes the reporter flag. The test that runs Node the way the sweep does took its arguments from `testArgs('engine')`; with the flag gone, the second argument was the engine's test glob, so the inner run started the whole suite, that test included, again and again until the 180 second limit. So the entry was caught, but for the wrong reason and slowly. On Windows the same entry was reported under the name of another test, which is why I did not see it.
- **The fix:** the test checks the two arguments before it starts anything, and the inner run has a limit of its own, 30 seconds. J1 now fails by name: the whole run for that one entry, baseline included, takes 5 seconds here.

### A time for every entry, and the SLOW mark

The reviewer confirmed the J1 fix on Linux at `6c8d691`: caught by name in 14 seconds including the baseline, 367 tests pass. Will then aligned on the open item that finding pointed at, on 2026-10-11: the sweep showed which test failed first and not how long an entry took, so a catch for the wrong reason looked like a clean one.

- **Every entry shows how long its test run took,** in the console output and in the Markdown table.
- **An entry is SLOW when it takes more than 3 times the baseline run,** the run of the same tests before any mutation. Each suite (the engine tests, the hook tests) has its own baseline. Exactly 3 times is not slow.
- **SLOW is counted in the summary line** and each slow entry is listed again under it.
- **SLOW is reported, not a failure.** The exit code is unchanged, because how long a run takes depends on the machine. With no usable baseline nothing is called slow.
- **The rule is in `judge.ts`** (`SLOW_FACTOR`, `isSlow`, `formatTime`, `summaryLine`), with tests. Entries L1 to L5 break it.
- The time is measured in the runner with `performance.now()` around the child process. The runner is not policy code, so the purity rules don't apply to it.

What the first full run with times showed (commit `a6511ef`, Windows): 227 entries, all caught by a fixed test, none slow. Baseline 2.3 seconds for the engine tests and 4.5 for the hook tests. The slowest entries are the six hook entries at about 4 seconds, which is their own baseline. Not exercised: no real entry is slow today, so the SLOW mark has only been seen in unit tests.

### Naming, from 2026-10-11

Decided by Will while this PR was open, and added to `CLAUDE.md` under Conventions. A plan step and its GitHub number are written together: M1-4 (#9). A follow-up outside the plan is named after the step it follows: this PR is **M1-3 follow-up (#8)**, and PR 3 of the M1 plan is M1-3 (#7). PR titles start with the step. Merged PRs and past commits keep the names they have, so the text above this section still says "PR 3" and "PR 8"; from here on the new form is used.

A lesson for later entries, also true of StrykerJS when it comes: a test that starts a child process from a value under test needs to check that value first, or a mutation can turn it into a loop.
