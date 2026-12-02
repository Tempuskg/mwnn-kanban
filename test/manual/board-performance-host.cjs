// Copy beside the test extension manifest, then pass it as --extensionTestsPath.
const fs = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const vscode = require('vscode');

exports.run = async function run() {
  const extension = vscode.extensions.getExtension('darrenjmcleod.mwnn-kanban');
  await extension.activate();
  const requestFile = `${__filename}.request`;
  const reportFile = `${__filename}.report`;

  async function open(request, reopen = false) {
    if (reopen) {
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await delay(300);
    }
    const startedAt = Date.now();
    await vscode.commands.executeCommand('mwnn-kanban.openBoard');
    await fs.writeFile(reportFile, JSON.stringify({ request, startedAt }));
  }

  let lastRequest = await fs.readFile(requestFile, 'utf8').catch(() => '');
  await open(lastRequest);
  const stopAt = Date.now() + 10 * 60 * 1000;
  while (Date.now() < stopAt) {
    await delay(100);
    const request = await fs.readFile(requestFile, 'utf8').catch(() => '');
    if (request === 'stop') {
      return;
    }
    if (request && request !== lastRequest) {
      lastRequest = request;
      await open(request, true);
    }
  }
};
