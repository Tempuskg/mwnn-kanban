# MWNN board performance

Measured on December 2, 2026 with VS Code 1.149.0 x64 on Windows 10.0.26300, an AMD Ryzen 7 7800X3D (16 logical CPUs), and 31.1 GiB RAM. The store probe used Node 24.21.0. Both versions used the same machine, drive, generated data and isolated Development Host configuration.

The multi-root fixture contains two projects, Alpha and Beta. Each has 10,000 source files across 100 directories, plus a board with 500 Markdown cards and three columns. The main board uses the first workspace root, Alpha. The single-project smoke test uses Beta on its own. Both workspaces set `mwnn-kanban.boardFolder` to `.mwnn` and disable Run with AI. The fixture has no external extensions.

## Development Host measurements

Timings are milliseconds, from the command or input to a frame after the expected DOM change. Each baseline value and final comparison value is the median of seven complete trials with the same actions. The final interaction test continued through 20 trials. It made 347 unrelated source-file writes across both roots at a 25 ms interval.

| Operation | Baseline median | Updated median, first 7 | Updated median, all 20 | ≤250 ms, all 20 |
| --- | ---: | ---: | ---: | ---: |
| Open the board after extension activation | 63.5 | 58.6 | — | — |
| Open a card | 35.2 | 38.9 | 36.8 | 20/20 |
| Type in the editor | 22.0 | 26.3 | 24.7 | 20/20 |
| Save the edited title | 366.7 | 100.0 | 100.0 | 20/20 |
| Drop into another column | 366.5 | 99.9 | 92.6 | 20/20 |
| Scroll the Backlog column | 33.4 | 33.4 | 33.4 | 20/20 |

Saving an edit was the slowest baseline operation. Its median fell by **73%**. The seven save samples were 383.4, 399.9, 366.7, 383.5, 333.4, 349.9 and 350.0 ms before the fix, and 100.1, 100.0, 100.0, 83.2, 100.1, 83.4 and 100.1 ms after it. The move median also fell by 73%.

In the single-project Development Host, board-open median was 60.0 ms. All seven trials per interaction were within 250 ms. The medians were 39.1 ms for open card, 29.5 ms for typing, 99.9 ms for save, 87.0 ms for move, and 33.3 ms for scroll.

In both Development Hosts, the test added a card through the board, edited its title, moved it into Done, reopened the board, and verified the saved title and column. Rewriting the current file with identical bytes kept the editor draft. A subsequent on-disk title edit and deletion both reached the open board. Alpha and Beta displayed distinct board contents despite sharing the same fixture card IDs. The store probe also verified that an Alpha card created, moved, and externally edited during the test never appeared in Beta.

## Profiling

The store probe times card I/O through the real filesystem using the same two generated root directories. Baseline startup read 500 card files. A move or title edit read 1,500 card files in three serial passes. Two passes refreshed and validated the files. The third pass read the same files again to compare their bytes before writing. In the initial capture, serial card reads accounted for about 97% of mutation time. The Development Host extension-host CPU sample was 98% idle over 8.6 seconds, consistent with I/O wait. The webview CPU sample was 82% idle over 7.8 seconds and showed `render` as the largest active JavaScript cost. The initial state render took a median 24.1 ms before and 24.6 ms after. These measurements distinguish the store bottleneck from warm board opening and webview layout.

In the paired store run, seven trials per version after one warm-up gave these medians. These timings isolate persistence and exclude the webview.

| Store operation | Baseline | Updated |
| --- | ---: | ---: |
| Load 500 cards | 67.5 ms | 9.7 ms |
| Move a card | 208.7 ms | 25.6 ms |
| Edit a card title | 207.3 ms | 22.8 ms |

The store now reads up to 32 files concurrently in directory order. Mutations still refresh from disk and validate existing files before writing. They reuse the raw preflight contents to detect unchanged files, which reduces the count to 1,000 reads for a 500-card mutation. The webview also skips identical incoming states, which keeps an echoed watcher update from resetting the editor or scroll position. A separate baseline run reproduced the draft-reset failure during repeated interactions.

## Reproduction

Generate the fixture in an unused directory. For a baseline comparison, run the build and extension-copy steps against the original store and webview sources before applying this change. Use the same fixture and give each build a separate development extension folder and VS Code profile.

```powershell
npm.cmd run compile-tests
$root = [IO.Path]::GetFullPath('.vscode-test/board-performance')
node test/manual/board-performance.cjs $root --prepare
$dev = Join-Path $root 'current-extension'
node test/manual/board-performance.cjs $dev --prepare-extension
node test/manual/board-performance.cjs $root
```

To compare the stores back to back, run the last command first with `MWNN_PERF_STORE_MODULE` set to the absolute path of `src/boardStore.js` in the baseline copy, then clear that environment variable and run it again.

Launch the copied extension in a separate profile. This copy adds a timing probe to the first webview render and accepts a reopen request from the smoke script.

```powershell
$port = 9343
$runner = Join-Path $dev 'smoke.cjs'
code --new-window --user-data-dir "$root/current-profile" --extensions-dir "$root/isolated-extensions" --disable-workspace-trust "--remote-debugging-port=$port" "--extensionDevelopmentPath=$dev" "--extensionTestsPath=$runner" "$root/two-projects.code-workspace"
```

Wait for the MWNN board to open. The webview script drives its actual editor, drag/drop and scroll handlers in Chromium and records a CPU profile. Its second command writes unrelated source files in both fixture roots while the board is in use.

```powershell
node test/manual/board-performance-webview.cjs --open $port $runner 7
node test/manual/board-performance-webview.cjs $port $root 20 "$root/current-webview.cpuprofile"
node test/manual/board-performance-webview.cjs --persistence $port "$root/alpha" $runner
'stop' | Set-Content "$runner.request" -NoNewline
```

For the single-project smoke test, prepare a fresh extension copy and launch with a fresh profile and port. Pass `"$root/beta"` as the workspace and as the project argument to `--persistence`. To collect an extension-host CPU profile during interactions, also launch with `--inspect-extensions=9342` and record a CPU profile on that Node inspector port.
