// Run from the repository root after npm run compile-tests.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { createBoardStore } = require(process.env.MWNN_PERF_STORE_MODULE ?? '../../dist-test/src/boardStore');

const projectFiles = 10000;
const cardCount = 500;
const boardFolder = '.mwnn';
const columns = [
  { id: 'backlog', title: 'Backlog', role: 'backlog' },
  { id: 'ready', title: 'Ready', role: 'ready' },
  { id: 'done', title: 'Done', role: 'done' },
].map((column) => ({ ...column, wipLimit: null, reverseWip: null }));

function cardText(project, index) {
  return [
    '---', `id: card-${index}`, `title: ${project} card ${index}`,
    'column: backlog', `position: ${1000 * (index + 1)}`,
    'createdAt: 1796217596611', '---', '', '## Description',
    'A sample card for the board performance fixture.', '',
    '## Acceptance criteria', '- [ ] Check fixture behavior', '', '## Activity', '',
  ].join('\n');
}

async function prepareProject(root, project) {
  const folder = path.join(root, project);
  const cards = path.join(folder, boardFolder, 'cards');
  await fs.mkdir(cards, { recursive: true });
  await fs.writeFile(path.join(folder, boardFolder, 'columns.json'), JSON.stringify({ version: 2, columns }));
  await Promise.all(Array.from({ length: cardCount }, (_, index) =>
    fs.writeFile(path.join(cards, `card-${index}.md`), cardText(project, index))));
  for (let directory = 0; directory < projectFiles / 100; directory += 1) {
    const sources = path.join(folder, 'src', String(directory));
    await fs.mkdir(sources, { recursive: true });
    await Promise.all(Array.from({ length: 100 }, (_, index) =>
      fs.writeFile(path.join(sources, `file-${index}.ts`), 'export const value = 1;\n')));
  }
}

function storeDeps(root, io) {
  const resolve = (relative) => path.join(root, relative);
  return {
    boardFolder,
    defaultColumns: columns.map(({ title }) => title),
    defaultReadyReverseWip: 3,
    fileSystem: {
      exists: (relative) => fs.access(resolve(relative)).then(() => true, () => false),
      async readFile(relative) {
        const start = performance.now();
        const card = relative.endsWith('.md') && relative.includes('/cards/');
        if (card) {
          io.reads += 1;
          io.active += 1;
          io.peak = Math.max(io.peak, io.active);
        }
        try {
          return await fs.readFile(resolve(relative), 'utf8');
        } finally {
          if (card) {
            io.active -= 1;
            io.readMs += performance.now() - start;
          }
        }
      },
      writeFile: (relative, content) => fs.writeFile(resolve(relative), content),
      deleteFile: (relative) => fs.unlink(resolve(relative)),
      readDirectory: (relative) => fs.readdir(resolve(relative)),
      createDirectory: (relative) => fs.mkdir(resolve(relative), { recursive: true }),
    },
  };
}

async function main() {
  const root = path.resolve(process.argv[2] ?? '.vscode-test/board-performance');
  const workspace = path.join(root, 'two-projects.code-workspace');
  if (process.argv.includes('--prepare-extension')) {
    // Copy the compiled code so timing probes never change the product assets.
    await fs.mkdir(root, { recursive: true });
    await fs.cp('dist-test/src', path.join(root, 'src'), { recursive: true });
    await fs.cp('media', path.join(root, 'media'), { recursive: true });
    await fs.copyFile('test/manual/board-performance-host.cjs', path.join(root, 'smoke.cjs'));
    const manifest = JSON.parse(await fs.readFile('package.json', 'utf8'));
    manifest.main = './src/extension.js';
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify(manifest));

    const boardPath = path.join(root, 'media', 'board.js');
    const board = await fs.readFile(boardPath, 'utf8');
    const pattern = /      render\(\);\r?\n    } else if \(message && message.type === 'openCard'\) \{/;
    assert.match(board, pattern);
    await fs.writeFile(boardPath, board.replace(pattern, (match) => `
      const start = performance.now();
${match.slice(0, match.indexOf('    } else'))}      if (!window.__mwnnBoardOpen) {
        const timing = { renderMs: performance.now() - start };
        window.__mwnnBoardOpen = timing;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          timing.paintedAt = performance.timeOrigin + performance.now();
        }));
      }
${match.slice(match.indexOf('    } else'))}`));
    return;
  }
  if (process.argv.includes('--prepare')) {
    await prepareProject(root, 'alpha');
    await prepareProject(root, 'beta');
    await fs.writeFile(workspace, JSON.stringify({
      folders: [{ path: 'alpha' }, { path: 'beta' }],
      settings: { 'mwnn-kanban.boardFolder': boardFolder, 'mwnn-kanban.enableRunWithAI': false },
    }, null, 2));
    await fs.mkdir(path.join(root, 'beta', '.vscode'), { recursive: true });
    await fs.writeFile(path.join(root, 'beta', '.vscode', 'settings.json'), JSON.stringify({
      'mwnn-kanban.boardFolder': boardFolder,
      'mwnn-kanban.enableRunWithAI': false,
    }, null, 2));
    console.log(workspace);
    return;
  }

  console.log(JSON.stringify({
    node: process.version, os: os.release(), cpu: os.cpus()[0].model.trim(),
    threads: os.cpus().length, ramBytes: os.totalmem(), projectFiles, cardCount,
  }));
  const io = { reads: 0, active: 0, peak: 0, readMs: 0 };
  const alpha = storeDeps(path.join(root, 'alpha'), io);
  const beta = storeDeps(path.join(root, 'beta'), io);
  const results = { load: [], move: [], edit: [] };
  async function time(operation, run, action) {
    Object.assign(io, { reads: 0, active: 0, peak: 0, readMs: 0 });
    const start = performance.now();
    const result = await action();
    const ms = performance.now() - start;
    if (run > 0) {
      results[operation].push(ms);
      console.log(JSON.stringify({ run, operation, ms, ...io }));
    }
    return result;
  }
  // Warm up once, then alternate destinations and titles so every operation writes.
  for (let run = 0; run <= 7; run += 1) {
    const store = await time('load', run, () => createBoardStore(alpha));
    const destination = run % 2 === 0 ? 'ready' : 'backlog';
    await time('move', run, () => store.moveCard('card-0', destination, 0));
    await time('edit', run, () => store.editCard('card-0', `Alpha edited ${Date.now()}`));
  }
  console.log('Medians (ms)', Object.fromEntries(Object.entries(results).map(([name, samples]) =>
    [name, samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(1)])));

  const original = await createBoardStore(alpha);
  const created = await original.addCard('ready', 'Persistence check');
  const card = created.columns.find(({ id }) => id === 'ready').cards.find(({ title }) => title === 'Persistence check');
  assert.ok(card);
  try {
    await original.editCard(card.id, 'Edited persistence check');
    await original.moveCard(card.id, 'done', 0);
    const reopened = await createBoardStore(alpha);
    assert.equal(reopened.getState().columns.find(({ id }) => id === 'done').cards[0].title, 'Edited persistence check');
    const relative = `${boardFolder}/cards/${card.id}.md`;
    const raw = await alpha.fileSystem.readFile(relative);
    await alpha.fileSystem.writeFile(relative, raw.replace('Edited persistence check', 'External edit check'));
    const refreshed = await reopened.reload();
    assert.equal(refreshed.columns.find(({ id }) => id === 'done').cards[0].title, 'External edit check');
    const other = await createBoardStore(beta);
    const otherCards = other.getState().columns.flatMap((column) => column.cards);
    assert.equal(otherCards.length, cardCount);
    assert.equal(otherCards.find(({ id }) => id === 'card-1').title, 'beta card 1');
    assert.equal(otherCards.some(({ id }) => id === card.id), false);
  } finally {
    await original.deleteCard(card.id);
  }
  console.log('Persistence, external reload and project isolation verified');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
