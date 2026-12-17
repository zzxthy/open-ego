#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { connect, defaultFolder, SDK_VERSION } = require('../../packages/sdk/index.cjs');
const { shortText, safeError, check, fault } = require('../../packages/policy/index.cjs');
const { writeSecretJson, readSecretJson } = require('../../packages/storage/dpapi.cjs');
const { version: PKG_VERSION } = require('../../package.json');

const usage = [
  `Open Ego ${PKG_VERSION} / protocol ${SDK_VERSION}`,
  '  open-ego doctor | help | version',
  '  open-ego pair          Read {"code":"...","label":"My Agent"} from stdin',
  '  open-ego run           Read JSON command from stdin (no arbitrary scripts)',
  '  open-ego status        List task spaces approved for this local client',
  '  open-ego cancel <id>   Stop a specific task space',
  '  open-ego skill list | install <host> | remove <host>',
  '  open-ego mcp           Run the stdio MCP server for TaskSpace and Page tools',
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
  const [, , op, arg, host] = process.argv;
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
  if (op === 'mcp') {
    isMcpMode = true;
    return require('../../tools/host-browser.cjs').serve();
  }
  if (op === 'skill') {
    return out(require('../../tools/skills.cjs').manage(arg, host));
  }

  const folder = defaultFolder();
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
