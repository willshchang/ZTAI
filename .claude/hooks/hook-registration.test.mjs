// Checks that both Claude Code hooks are still registered. Run from the repo root:
//   node --test .claude/hooks/hook-registration.test.mjs
//
// The other hook tests spawn the hook files directly, so they stay green if a
// registration is deleted and the hook never runs. This file reads the two
// places the hooks are wired: .claude/settings.json (protect-paths) and the
// frontmatter of .claude/agents/verifier.md (verifier-commands).
//
// Default deny: a file that cannot be read or parsed fails the test.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS_DIR = fileURLToPath(new URL('.', import.meta.url));
const SETTINGS = path.resolve(HOOKS_DIR, '..', 'settings.json');
const VERIFIER = path.resolve(HOOKS_DIR, '..', 'agents', 'verifier.md');

// The lines between the two --- markers at the top of a markdown file.
function frontmatterLines(text) {
  const lines = text.split(/\r?\n/);
  assert.equal(lines[0], '---', 'the file should start with a --- line');
  const end = lines.indexOf('---', 1);
  assert.ok(end > 0, 'the frontmatter should end with a --- line');
  return lines.slice(1, end);
}

function value(text) {
  if (text.startsWith('[')) return JSON.parse(text);
  // A whole number, such as a timeout, is read as a number.
  return /^\d+$/.test(text) ? Number(text) : text;
}

// Reads the hooks block of a subagent's frontmatter into the same shape
// settings.json uses: { PreToolUse: [{ matcher, hooks: [{ type, command, args }] }] }.
// There is no YAML package here on purpose. The block must be laid out the way
// verifier.md writes it, and any line this reader does not know is a failure.
function hooksBlock(lines) {
  const start = lines.indexOf('hooks:');
  assert.notEqual(start, -1, 'the frontmatter should have a hooks: key');

  const events = {};
  let event;
  let entry;
  let hook;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // the next top-level key

    const eventLine = /^ {2}([A-Za-z]+):$/.exec(line);
    const matcherLine = /^ {4}- matcher: "([^"]*)"$/.exec(line);
    const firstKeyLine = /^ {8}- ([A-Za-z]+): (.+)$/.exec(line);
    const keyLine = /^ {10}([A-Za-z]+): (.+)$/.exec(line);

    if (eventLine) {
      event = [];
      events[eventLine[1]] = event;
      entry = undefined;
      hook = undefined;
    } else if (event && matcherLine) {
      entry = { matcher: matcherLine[1], hooks: [] };
      event.push(entry);
      hook = undefined;
    } else if (entry && line === '      hooks:') {
      hook = undefined;
    } else if (entry && firstKeyLine) {
      hook = { [firstKeyLine[1]]: value(firstKeyLine[2]) };
      entry.hooks.push(hook);
    } else if (hook && keyLine) {
      hook[keyLine[1]] = value(keyLine[2]);
    } else {
      assert.fail(`cannot read this line of the hooks block: ${JSON.stringify(line)}`);
    }
  }
  return events;
}

// Both hooks are guards, so each must also fail closed: a hook that cannot
// start, crashes, times out or prints output Claude Code cannot read blocks
// the tool call (onFailure, Claude Code 2.1.295 or later). A timeout blocks
// too, so the time limit is pinned: long enough for a slow start.
// https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails
const TIMEOUT_SECONDS = 30;

function assertRegistered(hooks, matcher, script, where) {
  const entries = hooks?.PreToolUse;
  assert.ok(Array.isArray(entries), `${where}: hooks.PreToolUse should be a list`);

  const scriptArg = `\${CLAUDE_PROJECT_DIR}/.claude/hooks/${script}`;
  const guards = entries
    .filter((entry) => entry?.matcher === matcher && Array.isArray(entry.hooks))
    .flatMap((entry) => entry.hooks)
    .filter((hook) =>
      hook?.type === 'command'
      && hook.command === 'node'
      && Array.isArray(hook.args)
      && hook.args.length === 1
      && hook.args[0] === scriptArg);
  assert.ok(guards.length > 0, `${where}: no PreToolUse entry with matcher "${matcher}" that runs node ${scriptArg}`);
  for (const hook of guards) {
    assert.equal(hook.onFailure, 'block', `${where}: ${script} should have onFailure set to block`);
    assert.equal(hook.timeout, TIMEOUT_SECONDS, `${where}: ${script} should have a timeout of ${TIMEOUT_SECONDS}`);
  }

  assert.ok(existsSync(path.join(HOOKS_DIR, script)), `${script} should exist next to this test`);
}

test('settings.json registers protect-paths on Edit and Write', () => {
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  assert.notEqual(settings?.disableAllHooks, true, 'disableAllHooks should not be on');
  assertRegistered(settings?.hooks, 'Edit|Write', 'protect-paths.mjs', '.claude/settings.json');
});

test('verifier.md registers verifier-commands on Bash and PowerShell', () => {
  const hooks = hooksBlock(frontmatterLines(readFileSync(VERIFIER, 'utf8')));
  assertRegistered(hooks, 'Bash|PowerShell', 'verifier-commands.mjs', '.claude/agents/verifier.md');
});

// Default deny in the reader itself.

test('the frontmatter reader refuses what it cannot read', () => {
  assert.throws(() => frontmatterLines('name: verifier\n---\n'), /should start with a --- line/);
  assert.throws(() => frontmatterLines('---\nname: verifier\n'), /should end with a --- line/);
  assert.throws(() => hooksBlock(['name: verifier']), /should have a hooks: key/);
  assert.throws(() => hooksBlock(['hooks:', '  # PreToolUse:']), /cannot read this line/);
  assert.throws(() => hooksBlock(['hooks:', '  PreToolUse:', '    - matcher: Bash']), /cannot read this line/);
  assert.throws(() => hooksBlock(['hooks:', '  PreToolUse:', '        - type: command']), /cannot read this line/);
  assert.throws(() => hooksBlock(['hooks:', '', '  PreToolUse:']), /cannot read this line/);
});

test('a registration check fails when the entry is missing or different', () => {
  const good = { PreToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/protect-paths.mjs'], timeout: 30, onFailure: 'block' }] }] };
  assertRegistered(good, 'Edit|Write', 'protect-paths.mjs', 'sample');

  const check = (hooks) => () => assertRegistered(hooks, 'Edit|Write', 'protect-paths.mjs', 'sample');
  const withHook = (hook) => ({ PreToolUse: [{ matcher: 'Edit|Write', hooks: [hook] }] });
  const hook = good.PreToolUse[0].hooks[0];

  assert.throws(check(undefined), /should be a list/);
  assert.throws(check({}), /should be a list/);
  assert.throws(check({ PreToolUse: [] }), /no PreToolUse entry/);
  assert.throws(check({ PostToolUse: good.PreToolUse }), /should be a list/);
  assert.throws(check({ PreToolUse: [{ matcher: 'Edit', hooks: [hook] }] }), /no PreToolUse entry/);
  assert.throws(check({ PreToolUse: [{ matcher: 'Edit|Write', hooks: [] }] }), /no PreToolUse entry/);
  assert.throws(check(withHook({ ...hook, type: 'prompt' })), /no PreToolUse entry/);
  assert.throws(check(withHook({ ...hook, command: 'echo' })), /no PreToolUse entry/);
  assert.throws(check(withHook({ ...hook, args: [] })), /no PreToolUse entry/);
  assert.throws(check(withHook({ ...hook, args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/other.mjs'] })), /no PreToolUse entry/);
  assert.throws(check(withHook({ ...hook, args: [...hook.args, '--help'] })), /no PreToolUse entry/);
});

test('a registration check fails when the hook does not fail closed', () => {
  const hook = { type: 'command', command: 'node', args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/protect-paths.mjs'], timeout: 30, onFailure: 'block' };
  const check = (...hooks) => () =>
    assertRegistered({ PreToolUse: [{ matcher: 'Edit|Write', hooks }] }, 'Edit|Write', 'protect-paths.mjs', 'sample');
  const without = (key) => Object.fromEntries(Object.entries(hook).filter(([name]) => name !== key));

  check(hook)();

  assert.throws(check(without('onFailure')), /onFailure set to block/);
  assert.throws(check({ ...hook, onFailure: 'continue' }), /onFailure set to block/);
  assert.throws(check({ ...hook, onFailure: 'Block' }), /onFailure set to block/);
  assert.throws(check({ ...hook, onFailure: true }), /onFailure set to block/);
  assert.throws(check({ ...hook, onfailure: 'block', onFailure: undefined }), /onFailure set to block/);

  assert.throws(check(without('timeout')), /timeout of 30/);
  assert.throws(check({ ...hook, timeout: 10 }), /timeout of 30/);
  assert.throws(check({ ...hook, timeout: '30' }), /timeout of 30/);
  assert.throws(check({ ...hook, timeout: 300 }), /timeout of 30/);

  // A second copy of the registration that does not fail closed is refused
  // too: either copy could be the one that runs.
  assert.throws(check(hook, { ...hook, onFailure: 'continue' }), /onFailure set to block/);
});

test('the frontmatter reader reads onFailure and a timeout as a number', () => {
  const hooks = hooksBlock([
    'hooks:',
    '  PreToolUse:',
    '    - matcher: "Bash|PowerShell"',
    '      hooks:',
    '        - type: command',
    '          command: node',
    '          args: ["${CLAUDE_PROJECT_DIR}/.claude/hooks/verifier-commands.mjs"]',
    '          timeout: 30',
    '          onFailure: block',
  ]);
  assert.deepEqual(hooks.PreToolUse[0].hooks[0], {
    type: 'command',
    command: 'node',
    args: ['${CLAUDE_PROJECT_DIR}/.claude/hooks/verifier-commands.mjs'],
    timeout: 30,
    onFailure: 'block',
  });
});
