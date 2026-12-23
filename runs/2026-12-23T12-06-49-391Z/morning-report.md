# Blackout: morning report

This shift recorded  jobs and ,, tokens.

Before: 31 of 57 kills lost the user's data. After: 22 of 66.

## Cases
| Case | Before lost / kills | After lost / kills |
| --- | ---: | ---: |
| jsonfile:writeFile | 2 / 5 | 2 / 5 |
| jsonfile:writeFileSync | 2 / 5 | 2 / 5 |
| simple-json-db:set | 3 / 5 | 3 / 5 |
| simple-json-db:setAsync | 3 / 5 | 3 / 5 |
| simple-json-db:delete | 3 / 5 | 3 / 5 |
| simple-json-db:sync | 3 / 5 | 3 / 5 |
| data-store:set | 3 / 5 | 0 / 8 |
| data-store:del | 3 / 5 | 0 / 8 |
| data-store:writeFile | 3 / 5 | 0 / 8 |
| node-persist:setItem | 3 / 5 | 3 / 5 |
| node-persist:updateItem | 3 / 5 | 3 / 5 |
| node-persist:removeItem | 0 / 2 | 0 / 2 |

## Overnight kills
Kills: 8120; survived: 5812; lost: 2308.

| Round | Kills | Survived | Lost | Why |
| ---: | ---: | ---: | ---: | --- |
| 1 | 120 | 66 | 54 | deterministic fallback |
| 2 | 120 | 66 | 54 | These case IDs are in the supplied history and known list. |
| 3 | 320 | 252 | 68 | The two history entries repeat the same three cases; choose other known case IDs. |
| 4 | 40 | 24 | 16 | This known case has not appeared in the supplied history. |
| 5 | 320 | 252 | 68 | This set had the highest kills in the supplied history (320). |
| 6 | 480 | 352 | 128 | This set had the highest kills in the supplied history (320), with 68 lost. |
| 7 | 480 | 344 | 136 | Case 6 has the highest reported kills (480) and includes only known case IDs. |
| 8 | 480 | 368 | 112 | This known set achieved the highest recorded kills (480) in history. |
| 9 | 480 | 312 | 168 | This full known set appeared in rounds 6–8 and yielded the highest kills (480), consistently outperforming smaller sets. |
| 10 | 480 | 360 | 120 | This full set achieved the highest recorded kills (480) in cases 6–9. |
| 11 | 480 | 376 | 104 | These known cases appeared together in the most recent history and had the highest recorded kills (480). |
| 12 | 480 | 352 | 128 | The full set was repeatedly used in rounds 6–11 and is entirely within the known case IDs. |
| 13 | 480 | 336 | 144 | These are the known case IDs repeatedly selected in the most recent history entries. |
| 14 | 480 | 320 | 160 | These are the supplied known case IDs, and they were consistently selected in the recent history. |
| 15 | 480 | 320 | 160 | These are the known case IDs repeated across the supplied history, and they achieved the highest recorded kills. |
| 16 | 480 | 304 | 176 | All 12 known case IDs appear in every history entry; selecting the full repeated set preserves the established coverage. |
| 17 | 480 | 320 | 160 | These are the known case IDs used consistently across the supplied history, with 480 kills in every run. |
| 18 | 480 | 360 | 120 | These are the known case IDs repeated in every supplied history entry. |
| 19 | 480 | 368 | 112 | These are the only known cases, and they were used in every supplied history entry; each run recorded 480 kills. |
| 20 | 480 | 360 | 120 | This exact set was used in every supplied history entry and consistently achieved 480 kills. |

## Jobs
- jsonfile:writeFile: rejected; The change overrides the caller’s `options.flag` with `'wx'` for both async and sync writes. `writeFile` previously honored that public option, so calls using flags such as `'a'` or `'r+'` change behavior. It also reports some write failures against the generated temporary path rather than the requested file, changing error reporting. The kill-test improvement does not satisfy the stated compatibility requirements.; no PR; before 4/10, after 0/16.
- simple-json-db:set: rejected; The change can alter file permissions. `fs.statSync(target).mode` is passed to `fs.open` for the temporary file, where the process umask is applied; unlike writing the existing file in place, this can silently remove permission bits (for example, an existing 0644 file may become 0600 under umask 077). This violates the requirement to preserve file permissions.; no PR; before 12/20, after 0/28.
- data-store:writeFile: rejected; `resolveTarget` follows symlinks in an unbounded loop without detecting cycles. A symlink loop that previously failed with a filesystem error can now hang `writeFile()` synchronously. Add cycle detection or a bounded traversal before approving.; no PR; before 9/15, after 0/18.
- data-store:set: rejected; check: library tests failed: link (4.586903ms)
✔ data-store leaves only its data file (4.293184ms)
✔ node-persist set/get/remove/keys/values/length/clear (6.083943ms)
✔ node-persist updateItem changes a value (3.006954ms)
✔ node-persist parallel setItem leaves a valid value (3.029521ms)
✔ node-persist second create instance reads persisted values (2.204263ms)
✔ node-persist expires a TTL item (11.429294ms)
✔ node-persist directory contains exactly one file per key (1.428938ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 190.186726

✖ failing tests:

test at test/libraries.test.js:88:1
✖ simple-json-db asyncWrite reaches disk (2.803515ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  undefined !== 2
  
      at file:///workspaces/night-crew/test/libraries.test.js:91:10
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 2,
    operator: 'strictEqual',
    diff: 'simple'
  }

; no PR; before 9/15, after 0/0.
- data-store:writeFile: rejected; check: library tests failed: link (3.354679ms)
✔ data-store leaves only its data file (1.876331ms)
✔ node-persist set/get/remove/keys/values/length/clear (5.689387ms)
✔ node-persist updateItem changes a value (5.410855ms)
✔ node-persist parallel setItem leaves a valid value (4.035246ms)
✔ node-persist second create instance reads persisted values (2.643156ms)
✔ node-persist expires a TTL item (11.928357ms)
✔ node-persist directory contains exactly one file per key (1.763765ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 235.556199

✖ failing tests:

test at test/libraries.test.js:88:1
✖ simple-json-db asyncWrite reaches disk (5.948141ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  undefined !== 2
  
      at file:///workspaces/night-crew/test/libraries.test.js:91:10
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 2,
    operator: 'strictEqual',
    diff: 'simple'
  }

; no PR; before 9/15, after 0/0.
- jsonfile:writeFile: rejected; The diff improves kill safety but does not preserve the existing public behavior. With `flag: 'a'` or another non-`w` flag, it falls back to the original write path, so those writes remain non-atomic. For default writes, it also resolves symlinks to their targets and renames over the target, changing symlink behavior, and may replace the target’s permissions with `options.mode` (including its type bits) rather than preserving them. These changes violate the requested options, symlink, and permission compatibility.; no PR; before 4/10, after 0/16.
- data-store:set: rejected; The atomic rename prevents torn writes, but changes behavior for hard-linked store files: previously writing updated the shared inode, while this replaces only the named path and leaves other hard links unchanged. That violates the requirement to preserve the public API/behavior.; no PR; before 9/15, after 0/21.
- simple-json-db:set: rejected; The new symlink handling resolves only one link. If the database path points to another symlink, the rename replaces that second symlink rather than updating its ultimate target, changing the existing symlink behavior. The kill-test results do not cover this compatibility issue.; no PR; before 12/20, after 0/32.
- simple-json-db:set: rejected; In asyncWrite mode, resolveTarget() and temporaryPath() run before any callback-based error handling. If path resolution fails (for example, lstat/readlink errors or a symlink loop), sync() now throws synchronously instead of reporting the error through the existing asynchronous callback path. That changes async error behavior, so the stated compatibility requirement is not met.; no PR; before 12/20, after 0/32.
- data-store:set: rejected; The atomic temp-file path can change existing file permissions: `openSync` applies the process umask to `stat.mode & 0o777`, so a restrictive umask may make the replacement more restrictive than the original. The diff does not preserve the required file-permission behavior.; no PR; before 9/15, after 0/21.
- data-store:del: rejected; A dangling symlink whose target’s parent directory is missing can be replaced by a regular file. In writeTarget(), realpath and the subsequent target-directory realpath both fail with ENOENT; the fallback returns this.path, so rename replaces the symlink. The previous writeFileSync would have failed while leaving the symlink intact, violating the requirement to preserve symlink behavior.; no PR; before 9/15, after 0/24.
- jsonfile:writeFile: rejected; check: library tests failed: )
✔ data-store leaves only its data file (1.246913ms)
✔ node-persist set/get/remove/keys/values/length/clear (5.84974ms)
✔ node-persist updateItem changes a value (3.523295ms)
✔ node-persist parallel setItem leaves a valid value (3.077909ms)
✔ node-persist second create instance reads persisted values (2.206219ms)
✔ node-persist expires a TTL item (11.602607ms)
✔ node-persist directory contains exactly one file per key (1.381672ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 187.686162

✖ failing tests:

test at test/libraries.test.js:48:1
✖ jsonfile preserves an existing file mode for both writers (4.162318ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  422 !== 416
  
      at file:///workspaces/night-crew/test/libraries.test.js:51:30
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 422,
    expected: 416,
    operator: 'strictEqual',
    diff: 'simple'
  }

; no PR; before 4/10, after 0/0.
- jsonfile:writeFileSync: rejected; The change does not preserve existing file permissions under a restrictive process umask. It passes the existing mode to creation of the temporary file, but that mode is still masked by umask; renaming the temp file can therefore replace (for example) a 0666 file with a 0600 file. The sync path also returns renameSync's result instead of writeFileSync's result, changing observable behavior for custom fs implementations.; no PR; before 4/10, after 0/12.
- jsonfile:writeFileSync: rejected; The change does not preserve write options. For `flag: 'wx'`, it writes a temp file and renames it over the target, so an existing target may be overwritten instead of raising `EEXIST`. Append-style flags are also not honored: copying the old file and then writing from the start can overwrite its contents. Symlink handling changes for dangling links, which can be replaced rather than followed. These are public behavior changes despite the improved kill-test results.; no PR; before 4/10, after 0/16.
- simple-json-db:delete: rejected; `sync()` now stringifies before the synchronous write `try` block. If `options.stringify` throws, callers receive the raw exception instead of the previously wrapped `Error while writing to path ...` error, changing error reporting.; no PR; before 12/20, after 0/32.
- data-store:del: rejected; Atomic replacement prevents the reported data loss, but replacing an existing regular file creates a new inode owned by the writing process and drops any existing ACLs or extended attributes. That changes file-access behavior, so file permissions are not fully preserved.; no PR; before 9/15, after 0/21.
- jsonfile:writeFileSync: rejected; The change replaces the target inode via rename, so it does not preserve all existing-file metadata or filesystem behavior. In particular, it can discard ownership, ACLs, extended attributes, and hard-link relationships; copying mode bits alone does not preserve file permissions in all cases. It also changes writes through symlinks to replace the resolved destination rather than updating the symlink path, which can differ under races. The diff therefore does not establish the required compatibility.; no PR; before 4/10, after 0/14.
- data-store:writeFile: merged; no reason recorded; https://github.com/Iyanuoluwayemi/night-crew/pull/7; before 9/15, after 0/24.
- simple-json-db:setAsync: rejected; The atomic-temp-file approach addresses the reported data-loss issue, and the diff preserves the target’s permission bits and resolves symlinks before replacing the target. However, asyncWrite changes stringify-error timing: previously, a stringify exception escaped synchronously from sync(); now it is rethrown on nextTick. That changes observable error behavior, contrary to the instruction to preserve error reporting and sync/async behavior.; no PR; before 12/20, after 0/32.
- simple-json-db:setAsync: rejected; check: library tests failed: le mode (6.214105ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  422 !== 416
  
      at file:///workspaces/night-crew/test/libraries.test.js:103:40
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 422,
    expected: 416,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at test/libraries.test.js:105:1
✖ simple-json-db saves through and retains symlink (3.498144ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  false !== true
  
      at file:///workspaces/night-crew/test/libraries.test.js:107:40
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }

; no PR; before 12/20, after 0/0.
- simple-json-db:setAsync: rejected; The atomic replacement does not preserve existing file permissions: passing the old mode to `open` still applies the process umask, so the renamed file can have fewer permissions than before. This violates the requirement to keep file permissions unchanged.; no PR; before 12/20, after 0/28.
- simple-json-db:delete: rejected; The change adds atomic replacement, but does not preserve the required behavior in all cases. In async mode, `resolvedTarget(filePath)` runs before any callback handling, so path-resolution errors are thrown synchronously instead of reported through the callback. Also, replacing a file with a temporary file can change ownership and other metadata, and the sync and async paths handle temp-file cleanup errors differently. These compatibility gaps mean the public error and file-behavior guarantees are not established.; no PR; before 12/20, after 0/32.
- node-persist:setItem: rejected; The replacement temp file is created with the existing mode, but `open` applies the process umask. If the existing file has permissions masked by that umask (for example, mode 0666 with umask 022), the rename changes its permissions to 0644. Replacing the inode also changes ownership/ACLs and breaks hard-link sharing, unlike writing the existing file in place. The diff therefore does not preserve file behavior as required.; no PR; before 6/12, after 0/16.
- simple-json-db:sync: rejected; check: library tests failed: 24.22.2/bin/node]
11: 0x8e2765 node::Start(int, char**) [/usr/local/share/nvm/versions/node/v24.22.2/bin/node]
12: 0x73d03a4631ca  [/lib/x86_64-linux-gnu/libc.so.6]
13: 0x73d03a46328b __libc_start_main [/lib/x86_64-linux-gnu/libc.so.6]
14: 0x7f66be _start [/usr/local/share/nvm/versions/node/v24.22.2/bin/node]
ℹ tests 13
ℹ suites 0
ℹ pass 12
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 402.601927

✖ failing tests:

test at test/libraries.test.js:84:1
✖ simple-json-db set/get/has/delete round trip (1.482969ms)
  Error: Error while writing to path "/tmp/libraries-test-iqjCrP/db.json": Error: ENOENT: no such file or directory, lstat '/tmp/libraries-test-iqjCrP/db.json'
      at JSONdb.sync (/workspaces/night-crew/.worktrees/57fff416-f59/libraries/simple-json-db/index.js:222:11)
      at JSONdb.set (/workspaces/night-crew/.worktrees/57fff416-f59/libraries/simple-json-db/index.js:103:54)
      at file:///workspaces/night-crew/test/libraries.test.js:85:69
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)

; no PR; before 12/20, after 0/0.
- simple-json-db:sync: rejected; The atomic replacement addresses torn writes, but does not preserve the full existing behavior. `resolveWriteTarget` follows only a symlink at the final path; if the path is reached through a symlinked parent directory, the temp file is created beside the unresolved target while rename uses that path, which can change permissions/behavior or fail. More importantly, async path-resolution and temp-path errors are now thrown on `nextTick` rather than reported through the prior write callback behavior, and async `existingMode(target)` runs outside error handling, so stat errors escape synchronously. The diff also changes replacement semantics for symlinks and does not preserve the old `EACCES`/path-wrapped error reporting in the async branch. Thus the required API, error-reporting, and symlink compatibility are not established.; no PR; before 12/20, after 0/32.
- simple-json-db:delete: rejected; The atomic replacement changes symlink behavior when the input symlink points to another symlink: resolveWriteTarget follows only one link, so rename can replace the intermediate symlink instead of updating the ultimate file as the previous writeFile did. It also changes hard-link behavior by replacing the inode rather than writing to it, and async stringify errors are now thrown on nextTick instead of synchronously. These violate the requirement to preserve symlink and sync/async behavior.; no PR; before 12/20, after 0/32.
- simple-json-db:sync: rejected; Existing file permissions are not reliably preserved: the temp file is opened with the existing mode, but the process umask can remove permission bits before the atomic rename replaces the original. This changes the file's permissions, contrary to the stated requirement.; no PR; before 12/20, after 0/28.
- node-persist:setItem: rejected; diff violates path/size guardrails; no PR; before 6/12, after 0/0.
- node-persist:setItem: rejected; check: library tests failed: /usr/local/share/nvm/versions/node/v24.22.2/bin/node exited 1: /workspaces/night-crew/.worktrees/023e3410-231/libraries/node-persist/src/local-storage.js:458
		}));
		  ^

SyntaxError: Unexpected token ')'
    at wrapSafe (node:internal/modules/cjs/loader:1861:18)
    at Module._compile (node:internal/modules/cjs/loader:1903:20)
    at Object..js (node:internal/modules/cjs/loader:2060:10)
    at Module.load (node:internal/modules/cjs/loader:1651:32)
    at Module._load (node:internal/modules/cjs/loader:1443:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.require (node:internal/modules/cjs/loader:1674:12)
    at require (node:internal/modules/helpers:157:16)
    at Object.<anonymous> (/workspaces/night-crew/.worktrees/023e3410-231/libraries/node-persist/src/node-persist.js:6:22)
    at Module._compile (node:internal/modules/cjs/loader:1929:14)

Node.js v24.22.2
✖ /workspaces/night-crew/test/libraries.test.js (56.509094ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66.044499

✖ failing tests:

test at test/libraries.test.js:1:1
✖ /workspaces/night-crew/test/libraries.test.js (56.509094ms)
  'test failed'

; no PR; before 6/12, after 0/0.
- node-persist:updateItem: rejected; The atomic-write approach addresses torn-file loss, but it can regress writes to files writable through group permissions: it unconditionally calls `chown` on the temporary file to match the existing file’s owner, which can fail with `EPERM` for an otherwise permitted writer. That changes error behavior and prevents the update. Preserve ownership when possible without making a failed `chown` fatal, or otherwise ensure this case remains writable.; no PR; before 6/12, after 0/20.
- node-persist:updateItem: rejected; The atomic replacement changes file ownership semantics. For an existing file, the temporary file is owned by the writing process; the code ignores `fs.chown` errors and proceeds to rename it over the original. A caller unable to restore the original owner can therefore silently change ownership, violating the requirement to preserve file permissions/metadata. The reported crash-loss improvement does not outweigh that behavior change.; no PR; before 6/12, after 0/18.
- node-persist:updateItem: rejected; check: library tests failed: local/share/nvm/versions/node/v24.22.2/bin/node exited 1: /workspaces/night-crew/.worktrees/0841782b-eaa/libraries/node-persist/src/local-storage.js:451
			};
			^

SyntaxError: missing ) after argument list
    at wrapSafe (node:internal/modules/cjs/loader:1861:18)
    at Module._compile (node:internal/modules/cjs/loader:1903:20)
    at Object..js (node:internal/modules/cjs/loader:2060:10)
    at Module.load (node:internal/modules/cjs/loader:1651:32)
    at Module._load (node:internal/modules/cjs/loader:1443:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.require (node:internal/modules/cjs/loader:1674:12)
    at require (node:internal/modules/helpers:157:16)
    at Object.<anonymous> (/workspaces/night-crew/.worktrees/0841782b-eaa/libraries/node-persist/src/node-persist.js:6:22)
    at Module._compile (node:internal/modules/cjs/loader:1929:14)

Node.js v24.22.2
✖ /workspaces/night-crew/test/libraries.test.js (48.02683ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.298958

✖ failing tests:

test at test/libraries.test.js:1:1
✖ /workspaces/night-crew/test/libraries.test.js (48.02683ms)
  'test failed'

; no PR; before 6/12, after 0/0.

## Shift facts
Started: 2026-12-23T12:06:49.392Z
Finished: 2026-12-23T18:12:55.147Z
Hours worked: 6.10
Crashes: 0
Resumes: 0
Waits: 0
Tokens: 3744965
Main quality gate: OK

## Needs you
- jsonfile:writeFile: still lost data in 2 of 5 kills
- jsonfile:writeFileSync: still lost data in 2 of 5 kills
- simple-json-db:set: still lost data in 3 of 5 kills
- simple-json-db:setAsync: still lost data in 3 of 5 kills
- simple-json-db:delete: still lost data in 3 of 5 kills
- simple-json-db:sync: still lost data in 3 of 5 kills
- node-persist:setItem: still lost data in 3 of 5 kills
- node-persist:updateItem: still lost data in 3 of 5 kills
- jsonfile:writeFile: rejected — The change overrides the caller’s `options.flag` with `'wx'` for both async and sync writes. `writeFile` previously honored that public option, so calls using flags such as `'a'` or `'r+'` change behavior. It also reports some write failures against the generated temporary path rather than the requested file, changing error reporting. The kill-test improvement does not satisfy the stated compatibility requirements.
- simple-json-db:set: rejected — The change can alter file permissions. `fs.statSync(target).mode` is passed to `fs.open` for the temporary file, where the process umask is applied; unlike writing the existing file in place, this can silently remove permission bits (for example, an existing 0644 file may become 0600 under umask 077). This violates the requirement to preserve file permissions.
- data-store:writeFile: rejected — `resolveTarget` follows symlinks in an unbounded loop without detecting cycles. A symlink loop that previously failed with a filesystem error can now hang `writeFile()` synchronously. Add cycle detection or a bounded traversal before approving.
- data-store:set: rejected — check: library tests failed: link (4.586903ms)
✔ data-store leaves only its data file (4.293184ms)
✔ node-persist set/get/remove/keys/values/length/clear (6.083943ms)
✔ node-persist updateItem changes a value (3.006954ms)
✔ node-persist parallel setItem leaves a valid value (3.029521ms)
✔ node-persist second create instance reads persisted values (2.204263ms)
✔ node-persist expires a TTL item (11.429294ms)
✔ node-persist directory contains exactly one file per key (1.428938ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 190.186726

✖ failing tests:

test at test/libraries.test.js:88:1
✖ simple-json-db asyncWrite reaches disk (2.803515ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  undefined !== 2
  
      at file:///workspaces/night-crew/test/libraries.test.js:91:10
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 2,
    operator: 'strictEqual',
    diff: 'simple'
  }


- data-store:writeFile: rejected — check: library tests failed: link (3.354679ms)
✔ data-store leaves only its data file (1.876331ms)
✔ node-persist set/get/remove/keys/values/length/clear (5.689387ms)
✔ node-persist updateItem changes a value (5.410855ms)
✔ node-persist parallel setItem leaves a valid value (4.035246ms)
✔ node-persist second create instance reads persisted values (2.643156ms)
✔ node-persist expires a TTL item (11.928357ms)
✔ node-persist directory contains exactly one file per key (1.763765ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 235.556199

✖ failing tests:

test at test/libraries.test.js:88:1
✖ simple-json-db asyncWrite reaches disk (5.948141ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  undefined !== 2
  
      at file:///workspaces/night-crew/test/libraries.test.js:91:10
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 2,
    operator: 'strictEqual',
    diff: 'simple'
  }


- jsonfile:writeFile: rejected — The diff improves kill safety but does not preserve the existing public behavior. With `flag: 'a'` or another non-`w` flag, it falls back to the original write path, so those writes remain non-atomic. For default writes, it also resolves symlinks to their targets and renames over the target, changing symlink behavior, and may replace the target’s permissions with `options.mode` (including its type bits) rather than preserving them. These changes violate the requested options, symlink, and permission compatibility.
- data-store:set: rejected — The atomic rename prevents torn writes, but changes behavior for hard-linked store files: previously writing updated the shared inode, while this replaces only the named path and leaves other hard links unchanged. That violates the requirement to preserve the public API/behavior.
- simple-json-db:set: rejected — The new symlink handling resolves only one link. If the database path points to another symlink, the rename replaces that second symlink rather than updating its ultimate target, changing the existing symlink behavior. The kill-test results do not cover this compatibility issue.
- simple-json-db:set: rejected — In asyncWrite mode, resolveTarget() and temporaryPath() run before any callback-based error handling. If path resolution fails (for example, lstat/readlink errors or a symlink loop), sync() now throws synchronously instead of reporting the error through the existing asynchronous callback path. That changes async error behavior, so the stated compatibility requirement is not met.
- data-store:set: rejected — The atomic temp-file path can change existing file permissions: `openSync` applies the process umask to `stat.mode & 0o777`, so a restrictive umask may make the replacement more restrictive than the original. The diff does not preserve the required file-permission behavior.
- data-store:del: rejected — A dangling symlink whose target’s parent directory is missing can be replaced by a regular file. In writeTarget(), realpath and the subsequent target-directory realpath both fail with ENOENT; the fallback returns this.path, so rename replaces the symlink. The previous writeFileSync would have failed while leaving the symlink intact, violating the requirement to preserve symlink behavior.
- jsonfile:writeFile: rejected — check: library tests failed: )
✔ data-store leaves only its data file (1.246913ms)
✔ node-persist set/get/remove/keys/values/length/clear (5.84974ms)
✔ node-persist updateItem changes a value (3.523295ms)
✔ node-persist parallel setItem leaves a valid value (3.077909ms)
✔ node-persist second create instance reads persisted values (2.206219ms)
✔ node-persist expires a TTL item (11.602607ms)
✔ node-persist directory contains exactly one file per key (1.381672ms)
ℹ tests 31
ℹ suites 0
ℹ pass 30
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 187.686162

✖ failing tests:

test at test/libraries.test.js:48:1
✖ jsonfile preserves an existing file mode for both writers (4.162318ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  422 !== 416
  
      at file:///workspaces/night-crew/test/libraries.test.js:51:30
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 422,
    expected: 416,
    operator: 'strictEqual',
    diff: 'simple'
  }


- jsonfile:writeFileSync: rejected — The change does not preserve existing file permissions under a restrictive process umask. It passes the existing mode to creation of the temporary file, but that mode is still masked by umask; renaming the temp file can therefore replace (for example) a 0666 file with a 0600 file. The sync path also returns renameSync's result instead of writeFileSync's result, changing observable behavior for custom fs implementations.
- jsonfile:writeFileSync: rejected — The change does not preserve write options. For `flag: 'wx'`, it writes a temp file and renames it over the target, so an existing target may be overwritten instead of raising `EEXIST`. Append-style flags are also not honored: copying the old file and then writing from the start can overwrite its contents. Symlink handling changes for dangling links, which can be replaced rather than followed. These are public behavior changes despite the improved kill-test results.
- simple-json-db:delete: rejected — `sync()` now stringifies before the synchronous write `try` block. If `options.stringify` throws, callers receive the raw exception instead of the previously wrapped `Error while writing to path ...` error, changing error reporting.
- data-store:del: rejected — Atomic replacement prevents the reported data loss, but replacing an existing regular file creates a new inode owned by the writing process and drops any existing ACLs or extended attributes. That changes file-access behavior, so file permissions are not fully preserved.
- jsonfile:writeFileSync: rejected — The change replaces the target inode via rename, so it does not preserve all existing-file metadata or filesystem behavior. In particular, it can discard ownership, ACLs, extended attributes, and hard-link relationships; copying mode bits alone does not preserve file permissions in all cases. It also changes writes through symlinks to replace the resolved destination rather than updating the symlink path, which can differ under races. The diff therefore does not establish the required compatibility.
- simple-json-db:setAsync: rejected — The atomic-temp-file approach addresses the reported data-loss issue, and the diff preserves the target’s permission bits and resolves symlinks before replacing the target. However, asyncWrite changes stringify-error timing: previously, a stringify exception escaped synchronously from sync(); now it is rethrown on nextTick. That changes observable error behavior, contrary to the instruction to preserve error reporting and sync/async behavior.
- simple-json-db:setAsync: rejected — check: library tests failed: le mode (6.214105ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  422 !== 416
  
      at file:///workspaces/night-crew/test/libraries.test.js:103:40
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 422,
    expected: 416,
    operator: 'strictEqual',
    diff: 'simple'
  }

test at test/libraries.test.js:105:1
✖ simple-json-db saves through and retains symlink (3.498144ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  
  false !== true
  
      at file:///workspaces/night-crew/test/libraries.test.js:107:40
      at async inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:16)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: false,
    expected: true,
    operator: 'strictEqual',
    diff: 'simple'
  }


- simple-json-db:setAsync: rejected — The atomic replacement does not preserve existing file permissions: passing the old mode to `open` still applies the process umask, so the renamed file can have fewer permissions than before. This violates the requirement to keep file permissions unchanged.
- simple-json-db:delete: rejected — The change adds atomic replacement, but does not preserve the required behavior in all cases. In async mode, `resolvedTarget(filePath)` runs before any callback handling, so path-resolution errors are thrown synchronously instead of reported through the callback. Also, replacing a file with a temporary file can change ownership and other metadata, and the sync and async paths handle temp-file cleanup errors differently. These compatibility gaps mean the public error and file-behavior guarantees are not established.
- node-persist:setItem: rejected — The replacement temp file is created with the existing mode, but `open` applies the process umask. If the existing file has permissions masked by that umask (for example, mode 0666 with umask 022), the rename changes its permissions to 0644. Replacing the inode also changes ownership/ACLs and breaks hard-link sharing, unlike writing the existing file in place. The diff therefore does not preserve file behavior as required.
- simple-json-db:sync: rejected — check: library tests failed: 24.22.2/bin/node]
11: 0x8e2765 node::Start(int, char**) [/usr/local/share/nvm/versions/node/v24.22.2/bin/node]
12: 0x73d03a4631ca  [/lib/x86_64-linux-gnu/libc.so.6]
13: 0x73d03a46328b __libc_start_main [/lib/x86_64-linux-gnu/libc.so.6]
14: 0x7f66be _start [/usr/local/share/nvm/versions/node/v24.22.2/bin/node]
ℹ tests 13
ℹ suites 0
ℹ pass 12
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 402.601927

✖ failing tests:

test at test/libraries.test.js:84:1
✖ simple-json-db set/get/has/delete round trip (1.482969ms)
  Error: Error while writing to path "/tmp/libraries-test-iqjCrP/db.json": Error: ENOENT: no such file or directory, lstat '/tmp/libraries-test-iqjCrP/db.json'
      at JSONdb.sync (/workspaces/night-crew/.worktrees/57fff416-f59/libraries/simple-json-db/index.js:222:11)
      at JSONdb.set (/workspaces/night-crew/.worktrees/57fff416-f59/libraries/simple-json-db/index.js:103:54)
      at file:///workspaces/night-crew/test/libraries.test.js:85:69
      at inTemp (file:///workspaces/night-crew/test/libraries.test.js:18:22)
      at async Test.run (node:internal/test_runner/test:1409:7)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7)


- simple-json-db:sync: rejected — The atomic replacement addresses torn writes, but does not preserve the full existing behavior. `resolveWriteTarget` follows only a symlink at the final path; if the path is reached through a symlinked parent directory, the temp file is created beside the unresolved target while rename uses that path, which can change permissions/behavior or fail. More importantly, async path-resolution and temp-path errors are now thrown on `nextTick` rather than reported through the prior write callback behavior, and async `existingMode(target)` runs outside error handling, so stat errors escape synchronously. The diff also changes replacement semantics for symlinks and does not preserve the old `EACCES`/path-wrapped error reporting in the async branch. Thus the required API, error-reporting, and symlink compatibility are not established.
- simple-json-db:delete: rejected — The atomic replacement changes symlink behavior when the input symlink points to another symlink: resolveWriteTarget follows only one link, so rename can replace the intermediate symlink instead of updating the ultimate file as the previous writeFile did. It also changes hard-link behavior by replacing the inode rather than writing to it, and async stringify errors are now thrown on nextTick instead of synchronously. These violate the requirement to preserve symlink and sync/async behavior.
- simple-json-db:sync: rejected — Existing file permissions are not reliably preserved: the temp file is opened with the existing mode, but the process umask can remove permission bits before the atomic rename replaces the original. This changes the file's permissions, contrary to the stated requirement.
- node-persist:setItem: rejected — diff violates path/size guardrails
- node-persist:setItem: rejected — check: library tests failed: /usr/local/share/nvm/versions/node/v24.22.2/bin/node exited 1: /workspaces/night-crew/.worktrees/023e3410-231/libraries/node-persist/src/local-storage.js:458
		}));
		  ^

SyntaxError: Unexpected token ')'
    at wrapSafe (node:internal/modules/cjs/loader:1861:18)
    at Module._compile (node:internal/modules/cjs/loader:1903:20)
    at Object..js (node:internal/modules/cjs/loader:2060:10)
    at Module.load (node:internal/modules/cjs/loader:1651:32)
    at Module._load (node:internal/modules/cjs/loader:1443:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.require (node:internal/modules/cjs/loader:1674:12)
    at require (node:internal/modules/helpers:157:16)
    at Object.<anonymous> (/workspaces/night-crew/.worktrees/023e3410-231/libraries/node-persist/src/node-persist.js:6:22)
    at Module._compile (node:internal/modules/cjs/loader:1929:14)

Node.js v24.22.2
✖ /workspaces/night-crew/test/libraries.test.js (56.509094ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 66.044499

✖ failing tests:

test at test/libraries.test.js:1:1
✖ /workspaces/night-crew/test/libraries.test.js (56.509094ms)
  'test failed'


- node-persist:updateItem: rejected — The atomic-write approach addresses torn-file loss, but it can regress writes to files writable through group permissions: it unconditionally calls `chown` on the temporary file to match the existing file’s owner, which can fail with `EPERM` for an otherwise permitted writer. That changes error behavior and prevents the update. Preserve ownership when possible without making a failed `chown` fatal, or otherwise ensure this case remains writable.
- node-persist:updateItem: rejected — The atomic replacement changes file ownership semantics. For an existing file, the temporary file is owned by the writing process; the code ignores `fs.chown` errors and proceeds to rename it over the original. A caller unable to restore the original owner can therefore silently change ownership, violating the requirement to preserve file permissions/metadata. The reported crash-loss improvement does not outweigh that behavior change.
- node-persist:updateItem: rejected — check: library tests failed: local/share/nvm/versions/node/v24.22.2/bin/node exited 1: /workspaces/night-crew/.worktrees/0841782b-eaa/libraries/node-persist/src/local-storage.js:451
			};
			^

SyntaxError: missing ) after argument list
    at wrapSafe (node:internal/modules/cjs/loader:1861:18)
    at Module._compile (node:internal/modules/cjs/loader:1903:20)
    at Object..js (node:internal/modules/cjs/loader:2060:10)
    at Module.load (node:internal/modules/cjs/loader:1651:32)
    at Module._load (node:internal/modules/cjs/loader:1443:12)
    at wrapModuleLoad (node:internal/modules/cjs/loader:261:19)
    at Module.require (node:internal/modules/cjs/loader:1674:12)
    at require (node:internal/modules/helpers:157:16)
    at Object.<anonymous> (/workspaces/night-crew/.worktrees/0841782b-eaa/libraries/node-persist/src/node-persist.js:6:22)
    at Module._compile (node:internal/modules/cjs/loader:1929:14)

Node.js v24.22.2
✖ /workspaces/night-crew/test/libraries.test.js (48.02683ms)
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 57.298958

✖ failing tests:

test at test/libraries.test.js:1:1
✖ /workspaces/night-crew/test/libraries.test.js (48.02683ms)
  'test failed'



## Limits
- We kill programs, not the power to a disk.
- We fixed our own copies, not the published packages.
- Only the listed operations were tested.
