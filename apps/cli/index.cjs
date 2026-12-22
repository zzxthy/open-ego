#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { connect, defaultFolder, validateServerName, SDK_VERSION } = require('../../packages/sdk/index.cjs');
const { runInSession, listSessions, stopSession } = require('../../packages/sdk/session.cjs');
const { listImportableBrowsers, importBookmarks } = require('../../packages/storage/browser-import.cjs');
const { releasesRoot, upgradeStatus, applyRelease, rollbackRelease } = require('../../packages/storage/updater.cjs');
const { shortText, safeError, check, fault } = require('../../packages/policy/index.cjs');
const { writeSecretJson, readSecretJson } = require('../../packages/storage/dpapi.cjs');
const { version: PKG_VERSION } = require('../../package.json');

const usage = [
  `Open Ego ${PKG_VERSION} / protocol ${SDK_VERSION}`,
  '  open-ego doctor | help | version',
  '  open-ego pair          Read {"code":"...","label":"My Agent"} from stdin',
  '  open-ego run           Read JSON command from stdin (no arbitrary scripts)',
  '  open-ego session --id=<name> [--timeout-ms=<ms>] [-e <js> | < script.js]',
  '  open-ego session list | stop <id> | reset <id>',
  '  open-ego status        List task spaces approved for this local client',
  '  open-ego cancel <id>   Stop a specific task space',
  '  open-ego skill [show | list | install <host> | remove <host>]',
  '  open-ego import list | --browser <name> [--profile <dir>] [--data-path <dir>] [--keep-query]',
  '  open-ego upgrade status | list | apply <version> [--sig <file> --pubkey <file>] | rollback',
  '  open-ego mcp           Run the stdio MCP server for TaskSpace and Page tools',
  '',
  'Global Options:',
  '  --server-name=<name>   Target a named local Open Ego instance',
  '',
  'Pairings must be initiated in the Open Ego Task Center ("Local Clients").',
  'Never paste pairing codes or tokens into chats, logs, or repositories.',
].join('\n');

const out = (v) => process.stdout.write(JSON.stringify(v) + '\n');

function atomicWriteJson(file, data) {
  writeSecretJson(file, data);
}

async function input() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    check(text.length < 200000, 'REQUEST_LIMIT');
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw fault('BAD_JSON');
  }
}

let roundTask;
let isMcpMode = false;

async function main() {
  const rawArgs = process.argv.slice(2);
  const args = [];
  let serverName = '';
  for (const token of rawArgs) {
    if (token.startsWith('--server-name=')) {
      check(!serverName, 'BAD_ARGUMENT');
      serverName = validateServerName(token.slice('--server-name='.length));
    } else {
      args.push(token);
    }
  }
  const [op, arg, host] = args;
  if (!op || ['help', '--help', '-h'].includes(op)) {
    console.log(usage);
    return;
  }
  if (['version', '--version', '-v'].includes(op)) {
    return out({ version: PKG_VERSION, protocol: SDK_VERSION });
  }
  if (op === 'doctor') {
    const doctorPath = path.resolve(__dirname, '../../tools/doctor.cjs');
    const res = spawnSync(process.execPath, [doctorPath], {
      encoding: 'utf8',
      windowsHide: true,
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    process.exitCode = res.status ?? 1;
    return;
  }
  const folder = defaultFolder(process.env, process.platform, serverName);
  const dataDir = path.dirname(folder);
  if (op === 'mcp') {
    isMcpMode = true;
    return require('../../tools/host-browser.cjs').serve(folder);
  }
  if (op === 'skill') {
    const skills = require('../../tools/skills.cjs');
    if (!arg || arg === 'show' || arg === 'guide') {
      process.stdout.write(skills.guide());
      return;
    }
    return out(skills.manage(arg, host));
  }
  if (op === 'session') {
    if (arg === 'list') return out(await listSessions(folder));
    if (arg === 'stop' || arg === 'reset') {
      check(host, 'BAD_SESSION_ID');
      return out(await stopSession(folder, host));
    }
    let sessionId = 'default';
    let timeoutMs = 60000;
    let code = '';
    let hasInlineCode = false;
    for (let i = 1; i < args.length; i++) {
      const tok = args[i];
      if (tok.startsWith('--id=')) sessionId = tok.slice(5);
      else if (tok === '--id' && args[i + 1]) sessionId = args[++i];
      else if (tok.startsWith('--timeout-ms=')) timeoutMs = Number(tok.slice(13));
      else if (tok === '--timeout-ms' && args[i + 1]) timeoutMs = Number(args[++i]);
      else if ((tok === '-e' || tok === '--eval') && args[i + 1] !== undefined) {
        code = args[++i];
        hasInlineCode = true;
      } else {
        throw fault('BAD_ARGUMENT');
      }
    }
    if (!hasInlineCode) {
      let buf = '';
      process.stdin.setEncoding('utf8');
      for await (const chunk of process.stdin) {
        buf += chunk;
        check(buf.length <= 4 * 1024 * 1024, 'REQUEST_LIMIT');
      }
      code = buf.replace(/^\uFEFF/, '');
    }
    const res = await runInSession(folder, sessionId, code, { timeoutMs });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.rebuilt) process.stderr.write(`[session "${sessionId}" rebuilt]\n`);
    if (res.ok) {
      if (res.result !== null && res.result !== undefined) process.stdout.write(res.result + '\n');
      return;
    }
    out({ ok: false, code: res.code || 'SESSION_ERROR', error: res.error || 'SESSION_ERROR' });
    process.exitCode = res.code === 'EGO_DEADLINE' ? 4 : 2;
    return;
  }
  if (op === 'import') {
    if (!arg || arg === 'list') {
      return out(listImportableBrowsers());
    }
    let browser = '';
    let profile = 'Default';
    let dataPath = '';
    let stripQuery = true;
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--browser' && args[i + 1]) browser = args[++i];
      else if (args[i] === '--profile' && args[i + 1]) profile = args[++i];
      else if (args[i] === '--data-path' && args[i + 1]) dataPath = args[++i];
      else if (args[i] === '--keep-query') stripQuery = false;
      else throw fault('BAD_ARGUMENT');
    }
    check(browser, 'BAD_ARGUMENT');
    return out(importBookmarks({ browser, profile, dataPath: dataPath || undefined, outputDir: dataDir, stripQuery }));
  }
  if (op === 'upgrade') {
    const root = releasesRoot(dataDir);
    if (!arg || arg === 'status' || arg === 'list') {
      return out(upgradeStatus(root));
    }
    if (arg === 'rollback') {
      return out(rollbackRelease(root));
    }
    if (arg === 'apply') {
      const version = host;
      check(version, 'BAD_RELEASE_VERSION');
      let signatureFile = '';
      let publicKeyFile = '';
      for (let i = 3; i < args.length; i++) {
        if (args[i] === '--sig' && args[i + 1]) signatureFile = args[++i];
        else if (args[i] === '--pubkey' && args[i + 1]) publicKeyFile = args[++i];
        else throw fault('BAD_ARGUMENT');
      }
      return out(
        applyRelease(root, version, {
          signatureFile: signatureFile || undefined,
          publicKeyFile: publicKeyFile || undefined,
        })
      );
    }
    throw fault('UNSUPPORTED_ACTION');
  }

  const file = path.join(folder, 'client.json');
  if (op === 'pair') {
    const { code, label } = await input();
    check(typeof code === 'string', 'INVALID_PAIRING');
    const api = await connect({ folder, code, label: shortText(label, 48) });
    atomicWriteJson(file, { credentials: api.credentials, handles: {} });
    return out({ ok: true, expires: api.credentials.expires });
  }

  check(fs.existsSync(file), 'NOT_PAIRED');
  const data = readSecretJson(file);
  const api = await connect({ folder, credentials: data.credentials });

  if (op === 'status') return out(await api.listTaskSpaces());
  if (op === 'cancel') {
    check(Object.hasOwn(data.handles, arg), 'ACCESS_DENIED');
    const task = await api.useTaskSpace(data.handles[arg]);
    roundTask = task;
    return out(await task.cancel());
  }

  check(op === 'run', 'UNKNOWN_COMMAND');
  const req = await input();
  if (req.op === 'createTaskSpace' || req.op === 'claimTaskSpace') {
    const task = await api[req.op](req);
    roundTask = task;
    data.handles[task.spaceId] = task.handle();
    atomicWriteJson(file, data);
    return out({ spaceId: task.spaceId, name: task.name, ownership: task.ownership });
  }
  if (['hello', 'profiles', 'listTaskSpaces'].includes(req.op)) {
    return out(await api[req.op]());
  }
  check(Object.hasOwn(data.handles, req.spaceId), 'ACCESS_DENIED');
  const task = await api.useTaskSpace(data.handles[req.spaceId]);
  roundTask = task;
  if (req.op === 'batch') return out(await task.batch(req.steps));
  return out(
    await task.send(req.op, {
      page: req.page,
      args: req.args,
      url: req.url,
      keep: req.keep,
      timeout: req.timeout,
      requestId: req.requestId,
    })
  );
}

main()
  .catch((error) => {
    const err = safeError(error);
    if (isMcpMode) {
      // Never pollute MCP JSON-RPC stdout with non-JSON-RPC payloads
      process.stderr.write(JSON.stringify({ ok: false, ...err }) + '\n');
    } else {
      out({ ok: false, ...err });
    }
    process.exitCode =
      err.code === 'OUTCOME_UNKNOWN'
        ? 4
        : ['NOT_PAIRED', 'ACCESS_DENIED', 'APP_NOT_RUNNING'].includes(err.code)
          ? 3
          : 2;
  })
  .finally(async () => {
    if (roundTask) {
      const row = await roundTask.roundStatus();
      process.stderr.write(JSON.stringify({ taskStatus: row }) + '\n');
    }
  });
