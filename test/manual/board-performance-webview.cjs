// Run against an isolated VS Code Extension Development Host with a local
// Chromium debugging port. Pass port, project root and trial count.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function connect(port, workbench = false) {
  const targets = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(4000),
  }).then((response) => response.json());
  const target = workbench
    ? targets.find(({ type, title }) => type === 'page' && title.includes('Extension Development Host'))
    : targets.find(({ type, url }) =>
      type === 'iframe' && url.includes('extensionId=darrenjmcleod.mwnn-kanban'));
  assert.ok(target, 'Open the MWNN board in the Development Host first');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const contexts = [];
  const requests = new Map();
  let sequence = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Runtime.executionContextCreated') {
      contexts.push(message.params.context.id);
    }
    const request = requests.get(message.id);
    if (request) {
      requests.delete(message.id);
      if (message.error) {
        request.reject(new Error(message.error.message));
      } else {
        request.resolve(message.result);
      }
    }
  });
  socket.addEventListener('close', () => {
    for (const request of requests.values()) {
      request.reject(new Error('Development Host disconnected'));
    }
    requests.clear();
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++sequence;
    requests.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  let contextId;
  try {
    await send('Runtime.enable');
    for (const candidate of contexts) {
      const { result } = await send('Runtime.evaluate', {
        contextId: candidate,
        expression: workbench ? 'Boolean(document.body)' : 'Boolean(document.querySelector(".board-columns"))',
        returnByValue: true,
      });
      if (result.value) {
        contextId = candidate;
        break;
      }
    }
    assert.ok(contextId, 'The target has no rendered board or workbench');
  } catch (error) {
    socket.close();
    throw error;
  }
  return {
    send,
    async evaluate(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        contextId, expression, awaitPromise: true, returnByValue: true,
      });
      if (exceptionDetails) {
        throw new Error(result.description ?? exceptionDetails.text);
      }
      return result.value;
    },
    close: () => socket.close(),
  };
}

async function waitFor(read, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) {
      return value;
    }
    await delay(30);
  }
  throw new Error('Timed out waiting for Development Host feedback');
}

async function reopen(port, runner) {
  const request = String(Date.now());
  await fs.writeFile(`${runner}.request`, request);
  const report = await waitFor(async () => {
    const report = await fs.readFile(`${runner}.report`, 'utf8').then(JSON.parse).catch(() => undefined);
    return report?.request === request && report;
  });
  return waitFor(async () => {
    let client;
    try {
      client = await connect(port);
      const timing = await client.evaluate('window.__mwnnBoardOpen');
      return timing?.paintedAt >= report.startedAt && {
        openMs: timing.paintedAt - report.startedAt,
        renderMs: timing.renderMs,
      };
    } catch {
      return undefined;
    } finally {
      client?.close();
    }
  });
}

async function checkPersistence(port, project, runner) {
  const title = `Host persistence fixture ${Date.now()}`;
  const saved = `${title} edited`;
  const external = `${title} external`;
  const original = await connect(port);
  let file;
  try {
    const projectTitle = await original.evaluate('document.querySelector(\'[data-card-id="card-1"] .card-title\')?.textContent');
    assert.equal(projectTitle, `${path.basename(path.resolve(project))} card 1`);
    await original.evaluate('document.querySelector(".add-card").click()');
    const workbench = await connect(port, true);
    try {
      await waitFor(() => workbench.evaluate('document.activeElement.matches(".quick-input-widget input")'));
      await workbench.send('Input.insertText', { text: title });
      const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
      await workbench.send('Input.dispatchKeyEvent', { ...enter, type: 'keyDown' });
      await workbench.send('Input.dispatchKeyEvent', { ...enter, type: 'keyUp' });
    } finally {
      workbench.close();
    }
    const selector = (label) => JSON.stringify(`.card[aria-label="${label}"]`);
    const id = await waitFor(() =>
      original.evaluate(`document.querySelector(${selector(title)})?.dataset.cardId`));
    file = path.resolve(project, '.mwnn', 'cards', `${id}.md`);
    await original.evaluate(`
      document.querySelector(${selector(title)}).querySelector('[title="Open card details"]').click();
      document.querySelector('.card-modal input[type="text"]').value = ${JSON.stringify(saved)};
      document.querySelector('.card-modal .card-field-select').value = 'done';
    `);
    // The file watcher can repost an identical board during editing.
    await fs.writeFile(file, await fs.readFile(file));
    await delay(500);
    assert.equal(await original.evaluate('document.querySelector(\'.card-modal input[type="text"]\').value'), saved);
    await original.evaluate('document.querySelector(".card-modal-save").click()');
    const done = (label) => `document.querySelector(${selector(label)})?.closest('.cards').dataset.columnId === 'done'`;
    await waitFor(() => original.evaluate(done(saved)));
    await reopen(port, runner);

    const reopened = await connect(port);
    try {
      assert.equal(await reopened.evaluate(done(saved)), true);
      const before = await fs.readFile(file, 'utf8');
      assert.match(before, /^column: done$/m);
      await fs.writeFile(file, before.replace(saved, external));
      await waitFor(() => reopened.evaluate(done(external)));
      await fs.unlink(file);
      file = undefined;
      await waitFor(() => reopened.evaluate(`!document.querySelector(${selector(external)})`));
      console.log(`Created, edited, moved, reopened and observed live external changes in ${project}`);
    } finally {
      reopened.close();
    }
  } finally {
    original.close();
    if (file) {
      await fs.unlink(file);
    }
  }
}

async function webviewTrial(trial) {
  const samples = {};
  const cardSelector = '[data-card-id="card-0"]';
  const card = () => document.querySelector(cardSelector);
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  async function measure(name, action, visible) {
    const start = performance.now();
    action();
    while (!visible()) {
      if (performance.now() - start > 6000) {
        throw new Error(`Timed out waiting for ${name}`);
      }
      await frame();
    }
    // A frame boundary after the DOM observation gives the browser a paint opportunity.
    await frame();
    await frame();
    samples[name] = performance.now() - start;
  }

  await measure('openCard', () => card().querySelector('[title="Open card details"]').click(),
    () => document.querySelector('.card-modal'));
  const title = document.querySelector('.card-modal input[type="text"]');
  title.focus();
  title.select();
  await measure('type', () => document.execCommand('insertText', false, `Performance trial ${trial}`),
    () => title.value === `Performance trial ${trial}` && document.activeElement === title);
  const expectedTitle = title.value;
  await measure('saveEdit', () => document.querySelector('.card-modal-save').click(),
    () => card().getAttribute('aria-label') === expectedTitle);

  const destination = card().closest('.cards').dataset.columnId === 'ready' ? 'backlog' : 'ready';
  await measure('move', () => {
    const source = card();
    const header = document.querySelector(`.cards[data-column-id="${destination}"]`).previousElementSibling;
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
    header.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
  }, () => card().closest('.cards').dataset.columnId === destination);

  const list = document.querySelector('.cards[data-column-id="backlog"]');
  const before = list.scrollTop;
  await measure('scroll', () => list.scrollBy(0, before > 100 ? -120 : 120),
    () => list.scrollTop !== before);
  return samples;
}

async function main() {
  if (process.argv[2] === '--open') {
    const [, , , port, runner, count = '7'] = process.argv;
    for (let trial = 0; trial < Number(count); trial += 1) {
      console.log(JSON.stringify(await reopen(port, runner)));
    }
    return;
  }
  if (process.argv[2] === '--persistence') {
    const [, , , port, project, runner] = process.argv;
    await checkPersistence(port, project, runner);
    return;
  }
  const [, , port = 9338, project, count = '20', profile] = process.argv;
  const client = await connect(port);
  let timer;
  let pending = Promise.resolve();
  let writes = 0;
  let writeError;
  try {
    if (project) {
      let iteration = 0;
      timer = setInterval(() => {
        // Alternate through both source trees without touching the board.
        const folder = iteration % 2 === 0 ? 'alpha' : 'beta';
        const value = iteration++;
        pending = pending.then(() => fs.writeFile(
          path.resolve(project, folder, 'src', '0', `file-${value % 100}.ts`),
          `export const value = ${value};\n`,
        )).then(() => { writes += 1; }, (error) => { writeError = error; });
      }, 25);
    }
    if (profile) {
      await client.send('Profiler.enable');
      await client.send('Profiler.start');
    }
    const results = {};
    for (let trial = 0; trial < Number(count); trial += 1) {
      const samples = await client.evaluate(`(${webviewTrial})(${Date.now()})`);
      console.log(JSON.stringify(samples));
      for (const [name, value] of Object.entries(samples)) {
        (results[name] ??= []).push(value);
      }
      // Let the board's own file watcher settle between trials.
      await delay(250);
    }
    for (const [name, samples] of Object.entries(results)) {
      samples.sort((a, b) => a - b);
      const middle = Math.floor(samples.length / 2);
      const median = samples.length % 2 ? samples[middle] : (samples[middle - 1] + samples[middle]) / 2;
      console.log(`${name} median ${median.toFixed(1)} ms, ${samples.filter((value) => value <= 250).length}/${samples.length} within 250 ms`);
    }
    if (profile) {
      const { profile: cpuProfile } = await client.send('Profiler.stop');
      await fs.writeFile(profile, JSON.stringify(cpuProfile));
    }
  } finally {
    clearInterval(timer);
    client.close();
    await pending;
  }
  if (project) {
    if (writeError) {
      throw writeError;
    }
    console.log(`Changed unrelated project files ${writes} times during measurement`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
