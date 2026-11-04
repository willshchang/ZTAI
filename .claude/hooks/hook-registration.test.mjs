// Checks that both Claude Code hooks are still registered. Run from the repo root:
//   node --test .claude/hooks/hook-registration.test.mjs
//
// The other hook tests spawn the hook files directly, so they stay green if a
// registration is deleted and the hook never runs. This file reads the two
// places the hooks are wired: .claude/settings.json (protect-paths) and the
// frontmatter of .claude/agents/verifier.md (verifier-commands).
//
// It also reads .claude/user-settings.snippet.json: the lines the owner
// pastes into his own ~/.claude/settings.json for the user-level guard
// (session-root-guard) and the deny rules that go with it. See the end of
// this file.
//
// And it checks one setting in .claude/settings.json that is not a hook:
// disableSkillShellExecution, which stops a skill from running shell lines.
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

// The run-time control for shell lines in skills (threat model row B14): with
// this setting, Claude Code replaces a skill's shell line with a fixed text
// instead of running it. project-skills.test.mjs refuses such lines at test
// time; this holds when a skill is live before any test has run.
// https://code.claude.com/docs/en/settings-reference#disableskillshellexecution
function assertSkillShellOff(settings, where) {
  assert.equal(settings?.disableSkillShellExecution, true, `${where}: disableSkillShellExecution should be true`);
}

test('settings.json turns off shell lines in skills', () => {
  assertSkillShellOff(JSON.parse(readFileSync(SETTINGS, 'utf8')), '.claude/settings.json');
});

test('the skill shell check fails when the setting is missing or not true', () => {
  assertSkillShellOff({ disableSkillShellExecution: true }, 'sample');
  for (const settings of [undefined, {}, { disableSkillShellExecution: false }, { disableSkillShellExecution: 'true' }, { disableSkillShellExecution: 1 }, { disableskillshellexecution: true }]) {
    assert.throws(() => assertSkillShellOff(settings, 'sample'), /disableSkillShellExecution should be true/, JSON.stringify(settings));
  }
});

// A merged migration never changes, so Will sees every migration edit Claude
// makes (ADR 0004, threat model row B15). The rule covers Claude's file tools,
// and the CI check on changed files stands behind it. This shows the rule is
// there and exact; the live check in the plan shows that it asks.
// https://code.claude.com/docs/en/permissions#read-and-edit
const MIGRATION_RULE = 'Edit(/engine/migrations/**)';

function assertMigrationsAsk(permissions) {
  assert.ok(permissions?.ask?.includes(MIGRATION_RULE), `${MIGRATION_RULE} should be in the ask list`);
  // A matching allow rule stays below ask, but it says something else was meant.
  assert.equal(permissions?.allow?.includes(MIGRATION_RULE), false, `${MIGRATION_RULE} should not be in the allow list`);
}

test('settings.json asks before an edit under engine/migrations', () => {
  assertMigrationsAsk(JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions);
});

test('the migrations check fails when the rule is missing, narrowed or also allowed', () => {
  assertMigrationsAsk({ ask: [MIGRATION_RULE], allow: [] });
  for (const permissions of [undefined, {}, { ask: [] }, { ask: ['Edit(/engine/migrations/*.sql)'], allow: [] }, { ask: ['Edit(engine/migrations/**)'], allow: [] }]) {
    assert.throws(() => assertMigrationsAsk(permissions), /should be in the ask list/, JSON.stringify(permissions));
  }
  assert.throws(() => assertMigrationsAsk({ ask: [MIGRATION_RULE], allow: [MIGRATION_RULE] }), /should not be in the allow list/);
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

// The user-level part (threat model row B12). The session guard and the deny
// rules for env and key files are registered in the owner's own
// ~/.claude/settings.json, which no test can read. What can be checked is
// the file he pastes from, .claude/user-settings.snippet.json: a test fails
// if those lines stop being the ones the guard needs.

const SNIPPET = path.resolve(HOOKS_DIR, '..', 'user-settings.snippet.json');
const USER_GUARD = 'session-root-guard.mjs';

// A file rule of the project, rewritten for user settings. In project
// settings "/**/x" starts at the repo root. In user settings a single slash
// starts at ~/.claude, so the same rule is written "//**/x": any folder on
// any drive.
// https://code.claude.com/docs/en/permissions#read-and-edit
function userLevel(rule) {
  return rule.replace('(/**/', '(//**/');
}

function projectFileRules(settings) {
  const rules = (settings?.permissions?.deny ?? []).filter((rule) => /^(Read|Edit)\(/.test(rule));
  for (const rule of rules) {
    assert.match(rule, /^(Read|Edit)\(\/\*\*\/[^/)]+\)$/, `a project file rule this test cannot rewrite: ${rule}`);
  }
  return rules;
}

// The guard's own two places: the file that registers it and the folder that
// holds the copy that runs. Claude Code already asks before a write under
// ~/.claude in the modes that prompt; a deny rule refuses it in every mode.
// https://code.claude.com/docs/en/permission-modes#protected-paths
const OWN_PLACES = ['Edit(~/.claude/settings.json)', 'Edit(~/.claude/hooks/**)'];

// The deny list for user settings: every file rule of the project, in every
// folder; the guard's own two places; and Cd, which turns off /cd (a second
// way into a subfolder).
function assertUserDeny(permissions, projectRules, where) {
  assert.deepEqual(Object.keys(permissions ?? {}), ['deny'], `${where}: permissions should hold a deny list and nothing else (no allow, no ask)`);
  assert.ok(projectRules.length > 0, 'the project should have file rules to mirror');
  assert.deepEqual(permissions.deny, [...projectRules.map(userLevel), ...OWN_PLACES, 'Cd'], `${where}: the deny list should be the project's file rules written with //**/, then the guard's own two places, then Cd`);
}

// Both registrations of the guard: one entry each, the installed copy by its
// full path in the user's own .claude folder, failing closed.
function assertUserGuard(hooks, where) {
  assert.deepEqual(Object.keys(hooks ?? {}).sort(), ['PreToolUse', 'UserPromptSubmit'], `${where}: hooks should register UserPromptSubmit and PreToolUse, and nothing else`);
  for (const event of ['UserPromptSubmit', 'PreToolUse']) {
    const entries = hooks[event];
    assert.ok(Array.isArray(entries) && entries.length === 1, `${where}: ${event} should have one entry`);
    const handlers = entries[0]?.hooks;
    assert.ok(Array.isArray(handlers) && handlers.length === 1, `${where}: ${event} should run one hook`);
    const [hook] = handlers;
    // No other key: "async" would take the block away, "if" would narrow it.
    assert.deepEqual(Object.keys(hook ?? {}).sort(), ['args', 'command', 'onFailure', 'timeout', 'type'], `${where}: ${event} hook keys`);
    assert.equal(hook.type, 'command', `${where}: ${event} type`);
    assert.equal(hook.command, 'node', `${where}: ${event} command`);
    assert.ok(Array.isArray(hook.args) && hook.args.length === 1, `${where}: ${event} should pass one argument`);
    // The copy in the user's own folder, never a file inside a repo: a
    // branch could change that one.
    assert.match(hook.args[0], /^[A-Z]:\/Users\/[^/$]+\/\.claude\/hooks\/session-root-guard\.mjs$/, `${where}: ${event} should run the installed copy of ${USER_GUARD} by its full path`);
    assert.equal(hook.onFailure, 'block', `${where}: ${event} should have onFailure set to block`);
    assert.equal(hook.timeout, TIMEOUT_SECONDS, `${where}: ${event} should have a timeout of ${TIMEOUT_SECONDS}`);
  }
  // Every tool. UserPromptSubmit takes no matcher.
  assert.deepEqual(Object.keys(hooks.PreToolUse[0]).sort(), ['hooks', 'matcher'], `${where}: PreToolUse entry keys`);
  assert.equal(hooks.PreToolUse[0].matcher, '*', `${where}: PreToolUse should match every tool`);
  assert.deepEqual(Object.keys(hooks.UserPromptSubmit[0]), ['hooks'], `${where}: UserPromptSubmit entry keys`);
}

test('the user settings snippet denies the project\'s env and key files in every folder, and registers the guard', () => {
  const snippet = JSON.parse(readFileSync(SNIPPET, 'utf8'));
  const project = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  assert.deepEqual(Object.keys(snippet).sort(), ['hooks', 'permissions'], 'the snippet should hold permissions and hooks, and nothing else');
  assertUserDeny(snippet.permissions, projectFileRules(project), 'the snippet');
  assertUserGuard(snippet.hooks, 'the snippet');
  assert.ok(existsSync(path.join(HOOKS_DIR, USER_GUARD)), `${USER_GUARD} should exist next to this test`);
});

test('the user deny check fails when a rule is missing, loose or joined by an allow', () => {
  const project = ['Read(/**/.env)', 'Edit(/**/*.key)'];
  const own = ['Edit(~/.claude/settings.json)', 'Edit(~/.claude/hooks/**)'];
  const good = { deny: ['Read(//**/.env)', 'Edit(//**/*.key)', ...own, 'Cd'] };
  assertUserDeny(good, project, 'sample');

  const check = (permissions) => () => assertUserDeny(permissions, project, 'sample');
  assert.throws(check(undefined), /a deny list and nothing else/);
  assert.throws(check({ ...good, allow: [] }), /a deny list and nothing else/);
  assert.throws(check({ ...good, ask: [] }), /a deny list and nothing else/);
  // A rule dropped.
  assert.throws(check({ deny: ['Read(//**/.env)', ...own, 'Cd'] }), /written with \/\/\*\*\//);
  // One slash: in user settings that starts at ~/.claude, not in a project.
  assert.throws(check({ deny: ['Read(/**/.env)', 'Edit(//**/*.key)', ...own, 'Cd'] }), /written with \/\/\*\*\//);
  // No slash: that misses an env file in a parent folder.
  assert.throws(check({ deny: ['Read(.env)', 'Edit(//**/*.key)', ...own, 'Cd'] }), /written with \/\/\*\*\//);
  // No Cd.
  assert.throws(check({ deny: ['Read(//**/.env)', 'Edit(//**/*.key)', ...own] }), /written with \/\/\*\*\//);
  // The guard's own places: the settings file, or the folder of the copy, left open.
  assert.throws(check({ deny: ['Read(//**/.env)', 'Edit(//**/*.key)', own[1], 'Cd'] }), /the guard's own two places/);
  assert.throws(check({ deny: ['Read(//**/.env)', 'Edit(//**/*.key)', own[0], 'Cd'] }), /the guard's own two places/);
  // One slash here would start at ~/.claude/.claude, which is nowhere.
  assert.throws(check({ deny: ['Read(//**/.env)', 'Edit(//**/*.key)', 'Edit(/settings.json)', own[1], 'Cd'] }), /the guard's own two places/);
  // The folder rule without ** would cover no file in it.
  assert.throws(check({ deny: ['Read(//**/.env)', 'Edit(//**/*.key)', own[0], 'Edit(~/.claude/hooks)', 'Cd'] }), /the guard's own two places/);

  assert.throws(() => projectFileRules({ permissions: { deny: ['Read(/secrets/**)'] } }), /cannot rewrite/);
  assert.deepEqual(projectFileRules({ permissions: { deny: ['Bash(git push -f *)', 'Read(/**/.env)'] } }), ['Read(/**/.env)']);
  assert.throws(() => assertUserDeny(good, [], 'sample'), /file rules to mirror/);
});

test('the user guard check fails when a registration is missing, narrowed or does not fail closed', () => {
  const hook = { type: 'command', command: 'node', args: ['C:/Users/sample/.claude/hooks/session-root-guard.mjs'], timeout: 30, onFailure: 'block' };
  const good = { UserPromptSubmit: [{ hooks: [hook] }], PreToolUse: [{ matcher: '*', hooks: [hook] }] };
  assertUserGuard(good, 'sample');

  const check = (hooks) => () => assertUserGuard(hooks, 'sample');
  const both = (changed) => ({ UserPromptSubmit: [{ hooks: [changed] }], PreToolUse: [{ matcher: '*', hooks: [changed] }] });
  const without = (key) => Object.fromEntries(Object.entries(hook).filter(([name]) => name !== key));

  assert.throws(check(undefined), /and nothing else/);
  assert.throws(check({ PreToolUse: good.PreToolUse }), /and nothing else/);
  assert.throws(check({ UserPromptSubmit: good.UserPromptSubmit }), /and nothing else/);
  assert.throws(check({ ...good, SessionStart: good.UserPromptSubmit }), /and nothing else/);
  assert.throws(check({ ...good, PreToolUse: [] }), /PreToolUse should have one entry/);
  assert.throws(check({ ...good, PreToolUse: [...good.PreToolUse, ...good.PreToolUse] }), /PreToolUse should have one entry/);
  assert.throws(check({ ...good, UserPromptSubmit: [{ hooks: [] }] }), /UserPromptSubmit should run one hook/);
  assert.throws(check({ ...good, UserPromptSubmit: [{ hooks: [hook, hook] }] }), /UserPromptSubmit should run one hook/);
  assert.throws(check({ ...good, PreToolUse: [{ matcher: 'Bash', hooks: [hook] }] }), /should match every tool/);
  assert.throws(check({ ...good, PreToolUse: [{ matcher: 'Edit|Write', hooks: [hook] }] }), /should match every tool/);
  assert.throws(check({ ...good, PreToolUse: [{ hooks: [hook] }] }), /PreToolUse entry keys/);
  assert.throws(check({ ...good, UserPromptSubmit: [{ matcher: '*', hooks: [hook] }] }), /UserPromptSubmit entry keys/);

  assert.throws(check(both(without('onFailure'))), /hook keys/);
  assert.throws(check(both({ ...hook, onFailure: 'continue' })), /onFailure set to block/);
  assert.throws(check(both(without('timeout'))), /hook keys/);
  assert.throws(check(both({ ...hook, timeout: 10 })), /timeout of 30/);
  assert.throws(check(both({ ...hook, async: true })), /hook keys/);
  assert.throws(check(both({ ...hook, if: 'Bash(git *)' })), /hook keys/);
  assert.throws(check(both({ ...hook, type: 'prompt' })), /UserPromptSubmit type/);
  assert.throws(check(both({ ...hook, command: 'echo' })), /UserPromptSubmit command/);
  assert.throws(check(both({ ...hook, args: [] })), /should pass one argument/);
  for (const elsewhere of [
    '${CLAUDE_PROJECT_DIR}/.claude/hooks/session-root-guard.mjs',
    'C:/Users/sample/Dev/ZTAI/.claude/hooks/session-root-guard.mjs',
    'C:/Users/sample/.claude/hooks/other.mjs',
    '~/.claude/hooks/session-root-guard.mjs',
    'C:\\Users\\sample\\.claude\\hooks\\session-root-guard.mjs',
    '.claude/hooks/session-root-guard.mjs',
  ]) {
    assert.throws(check(both({ ...hook, args: [elsewhere] })), /installed copy/, elsewhere);
  }

  // One event fails closed and the other does not: still refused.
  assert.throws(
    check({ ...good, PreToolUse: [{ matcher: '*', hooks: [{ ...hook, onFailure: 'continue' }] }] }),
    /PreToolUse should have onFailure set to block/,
  );
  assert.throws(
    check({ ...good, UserPromptSubmit: [{ hooks: [{ ...hook, onFailure: 'continue' }] }] }),
    /UserPromptSubmit should have onFailure set to block/,
  );
});
