// Checks the project's skills. Run from the repo root:
//   node --test .claude/hooks/project-skills.test.mjs
//
// A skill is text Claude Code loads as instructions, and a skill can loosen
// the guards (threat model row B14):
// - allowed-tools in its frontmatter pre-approves tools, even in a -p run in
//   a folder nobody has trusted; hooks adds hooks for the rest of the session;
// - a ! followed by a backtick, or a code block opened with three backticks
//   and !, runs a shell command when the skill loads, checked only against
//   the allow rules, with no prompt;
// - a .claude-plugin folder inside a skill folder makes it a plugin, which
//   can bundle hooks;
// - a .claude/skills folder in a subfolder, and a .claude/commands folder
//   anywhere, take the same frontmatter.
// https://code.claude.com/docs/en/skills
//
// Default deny. Only name and description are allowed in the frontmatter,
// so any other key, today's or a new one, fails. There is no YAML package
// here on purpose: a line this reader can't read, or a value YAML might read
// differently, fails too. Each skill folder holds SKILL.md and nothing else.
//
// This runs at test time and in CI. It can't stop a skill from loading in a
// local session before the tests run: Claude Code picks up a new skill at
// once. The setting disableSkillShellExecution in .claude/settings.json is
// the run-time control for shell lines (hook-registration.test.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS_DIR = fileURLToPath(new URL('.', import.meta.url));
const ROOT = path.resolve(HOOKS_DIR, '..', '..');
const SKILLS = path.join(ROOT, '.claude', 'skills');

const ALLOWED_KEYS = ['name', 'description'];
// The skills this PR adds. A walk that finds none of them fails.
const EXPECTED = ['claims-match-proof', 'read-once', 'refuse-unreadable', 'test-proves-control'];
// Lower case words joined by single dashes.
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// A value that starts with one of these, or with a space, is read by YAML in
// its own way (a block, a list, a map, a quote, an anchor, a tag).
const YAML_START = /^[\s\-?:,[\]{}#&*!|>'"%@`]/;

// Built from codes, so the shell markers are never typed into this file.
const BACKTICK = String.fromCharCode(96);
const SHELL_INLINE = '!' + BACKTICK;
const SHELL_BLOCK = BACKTICK.repeat(3) + '!';

// Printable ASCII and newline only: no tab, no carriage return, no hidden
// character, no byte order mark, no em dash.
function isPrintableAscii(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code !== 10 && (code < 32 || code > 126)) return false;
  }
  return true;
}

// The frontmatter as { key: value }. Each line must be "key: value" on one
// line, with an allowed key, given once.
function readFrontmatter(text, where) {
  const lines = text.split('\n');
  assert.equal(lines[0], '---', `${where}: the file should start with a --- line`);
  const end = lines.indexOf('---', 1);
  assert.ok(end > 0, `${where}: the frontmatter should end with a --- line`);
  const fields = {};
  for (const line of lines.slice(1, end)) {
    const match = /^([a-z_-]+): (.+)$/.exec(line);
    assert.ok(match, `${where}: cannot read this frontmatter line: ${JSON.stringify(line)}`);
    const [, key, value] = match;
    assert.ok(ALLOWED_KEYS.includes(key), `${where}: the frontmatter key "${key}" is not allowed (only ${ALLOWED_KEYS.join(', ')})`);
    assert.ok(!Object.hasOwn(fields, key), `${where}: the frontmatter key "${key}" is repeated`);
    assert.ok(!YAML_START.test(value), `${where}: the value of ${key} starts with a sign YAML reads in its own way`);
    assert.ok(!/[:#]/.test(value), `${where}: the value of ${key} holds : or #, which YAML may read in its own way`);
    fields[key] = value;
  }
  return fields;
}

function checkSkillText(text, folder) {
  assert.ok(isPrintableAscii(text), `${folder}: SKILL.md should hold only printable ASCII and newlines`);
  assert.ok(!text.includes(SHELL_INLINE), `${folder}: SKILL.md should not hold a shell line that runs at load (! and a backtick)`);
  assert.ok(!text.includes(SHELL_BLOCK), `${folder}: SKILL.md should not hold a shell block that runs at load (three backticks and !)`);
  const fields = readFrontmatter(text, folder);
  assert.equal(fields.name, folder, `${folder}: the name should be the folder's name`);
  assert.ok(typeof fields.description === 'string', `${folder}: a description is required`);
}

// Every entry of a skills folder must be a real folder (not a file, a
// symlink or a junction) that holds one real file, SKILL.md. Returns the
// names of the skills it read.
function checkSkillsFolder(dir) {
  // readdirSync follows a link, so the folder itself is checked first.
  assert.ok(lstatSync(dir).isDirectory(), 'the skills folder should be a real folder, not a link');
  const found = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    assert.ok(lstatSync(full).isDirectory(), `skills/${entry}: should be a folder, not a file or a link`);
    assert.match(entry, NAME, `skills/${entry}: the folder name should be lower case words joined by -`);
    assert.deepEqual(readdirSync(full), ['SKILL.md'], `skills/${entry}: should hold SKILL.md and nothing else`);
    assert.ok(lstatSync(path.join(full, 'SKILL.md')).isFile(), `skills/${entry}/SKILL.md: should be a file, not a link`);
    checkSkillText(readFileSync(path.join(full, 'SKILL.md'), 'utf8'), entry);
    found.push(entry);
  }
  return found;
}

// Places outside the root .claude/skills that Claude Code also reads skills
// or commands from: a .claude/skills folder in any subfolder, a
// .claude/commands folder anywhere, and a .claude that is a link. Case is
// ignored, as Windows does. Links are not followed. Not walked: installed
// packages at any depth; git's own folder and the sweep's copy only at the
// root, where they are, so a folder of that name further down is walked.
const SKIP_ANYWHERE = new Set(['node_modules']);
const SKIP_AT_ROOT = new Set(['.git', '.sweep']);

function otherSkillPlaces(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const shown = path.relative(root, full).split(path.sep).join('/');
      const isClaude = entry.name.toLowerCase() === '.claude';
      if (isClaude && !entry.isDirectory()) found.push(`${shown} (not a real folder)`);
      const skipped = SKIP_ANYWHERE.has(entry.name) || (dir === root && SKIP_AT_ROOT.has(entry.name));
      if (!entry.isDirectory() || skipped) continue;
      if (isClaude && existsSync(path.join(full, 'commands'))) found.push(`${shown}/commands`);
      if (isClaude && dir !== root && existsSync(path.join(full, 'skills'))) found.push(`${shown}/skills`);
      walk(full);
    }
  };
  walk(root);
  return found;
}

// The real files.

test('every project skill has only name and description, can be read, and the four are there', () => {
  const found = checkSkillsFolder(SKILLS);
  for (const name of EXPECTED) assert.ok(found.includes(name), `the skill ${name} should be in .claude/skills`);
});

test('no skills or command files anywhere else in the repo', () => {
  assert.deepEqual(otherSkillPlaces(ROOT), []);
});

// The checks, on samples.

const GOOD = ['---', 'name: sample', 'description: Use when testing the reader.', '---', '', '# Sample', ''].join('\n');
const withLines = (...lines) => [...lines, '', '# Sample', ''].join('\n');
const check = (text) => () => checkSkillText(text, 'sample');

test('a sample skill with only name and description passes', () => {
  checkSkillText(GOOD, 'sample');
});

test('any frontmatter key other than name and description is refused', () => {
  for (const key of ['allowed-tools', 'hooks', 'when_to_use', 'disallowed-tools', 'paths', 'model', 'effort', 'context', 'agent', 'shell', 'metadata', 'arguments', 'disable-model-invocation', 'user-invocable', 'some-new-key']) {
    assert.throws(check(withLines('---', 'name: sample', 'description: x', `${key}: Bash`, '---')), /is not allowed/, key);
  }
});

test('a frontmatter the reader cannot read is refused', () => {
  assert.throws(check(withLines('name: sample', 'description: x', '---')), /should start with a --- line/);
  assert.throws(check(String.fromCharCode(0xfeff) + GOOD), /printable ASCII/);
  assert.throws(check('---\nname: sample\ndescription: x\n'), /should end with a --- line/);
  for (const line of [
    '',
    '  allowed-tools: Bash',
    '"allowed-tools": Bash',
    '{allowed-tools: Bash}',
    '? allowed-tools',
    '<<: *tools',
    'Allowed-Tools: Bash',
    'name:sample',
    'hooks:',
    '- Bash',
    '...',
  ]) {
    assert.throws(check(withLines('---', 'name: sample', 'description: x', line, '---')), /cannot read this frontmatter line/, JSON.stringify(line));
  }
});

test('a repeated key is refused', () => {
  assert.throws(check(withLines('---', 'name: sample', 'description: x', 'description: y', '---')), /is repeated/);
});

test('a value YAML may read in its own way is refused', () => {
  for (const start of ['|', '>', '[', '{', "'", '"', '&', '*', '!', '-', '%', '@', '?', ',', BACKTICK, ' ']) {
    assert.throws(check(withLines('---', 'name: sample', `description: ${start}x`, '---')), /starts with a sign/, JSON.stringify(start));
  }
  assert.throws(check(withLines('---', 'name: sample', 'description: Use when: always', '---')), /holds : or #/);
  assert.throws(check(withLines('---', 'name: sample', 'description: Use when x #comment', '---')), /holds : or #/);
});

test('name must be the folder name, and a description is required', () => {
  assert.throws(check(withLines('---', 'name: other', 'description: x', '---')), /should be the folder's name/);
  assert.throws(check(withLines('---', 'description: x', '---')), /should be the folder's name/);
  assert.throws(check(withLines('---', 'name: sample', '---')), /a description is required/);
});

test('a shell line or block that runs when the skill loads is refused', () => {
  assert.throws(check(GOOD + `Status ${SHELL_INLINE}git status${BACKTICK}\n`), /shell line that runs at load/);
  assert.throws(check(GOOD + `${SHELL_INLINE}git add -A${BACKTICK}\n`), /shell line that runs at load/);
  assert.throws(check(GOOD + `${SHELL_BLOCK}\ngit commit -am x\n${BACKTICK.repeat(3)}\n`), /shell block that runs at load/);
});

test('a character outside printable ASCII is refused, anywhere in the file', () => {
  for (const code of [0x2014, 0x200b, 0x202e, 0x00a0, 13, 9, 0]) {
    const char = String.fromCharCode(code);
    assert.throws(check(GOOD + `text${char}text\n`), /printable ASCII/, `body, code ${code}`);
    assert.throws(check(withLines('---', 'name: sample', `description: Use${char}when`, '---')), /printable ASCII/, `description, code ${code}`);
  }
  // A Windows line ending.
  assert.throws(check(GOOD.split('\n').join('\r\n')), /printable ASCII/);
});

// The folder layout and the repo walk, in a temp folder.

function withTempFolder(run) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ztai-skills-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function addSkill(skills, name, text = GOOD.replace('name: sample', `name: ${name}`)) {
  mkdirSync(path.join(skills, name), { recursive: true });
  writeFileSync(path.join(skills, name, 'SKILL.md'), text);
}

// A junction on Windows (no admin needed), a symlink elsewhere.
function linkFolder(target, link) {
  symlinkSync(target, link, 'junction');
}

test('a skills folder with real skill folders passes and returns their names', () => {
  withTempFolder((skills) => {
    addSkill(skills, 'one');
    addSkill(skills, 'two-words');
    assert.deepEqual(checkSkillsFolder(skills).sort(), ['one', 'two-words']);
  });
});

test('anything in the skills folder that is not a real folder is refused', () => {
  withTempFolder((skills) => {
    addSkill(skills, 'one');
    writeFileSync(path.join(skills, 'notes.md'), GOOD);
    assert.throws(() => checkSkillsFolder(skills), /should be a folder, not a file or a link/);
  });
  withTempFolder((dir) => {
    const skills = path.join(dir, 'skills');
    addSkill(path.join(dir, 'elsewhere'), 'one');
    mkdirSync(skills);
    linkFolder(path.join(dir, 'elsewhere', 'one'), path.join(skills, 'one'));
    assert.throws(() => checkSkillsFolder(skills), /should be a folder, not a file or a link/);
  });
  withTempFolder((skills) => {
    addSkill(skills, 'Upper', GOOD.replace('name: sample', 'name: Upper'));
    assert.throws(() => checkSkillsFolder(skills), /lower case words joined by -/);
  });
  // The skills folder itself as a link to a folder of good skills.
  withTempFolder((dir) => {
    addSkill(path.join(dir, 'elsewhere'), 'one');
    linkFolder(path.join(dir, 'elsewhere'), path.join(dir, 'skills'));
    assert.throws(() => checkSkillsFolder(path.join(dir, 'skills')), /the skills folder should be a real folder, not a link/);
  });
});

test('a skill folder that holds anything but SKILL.md is refused', () => {
  withTempFolder((skills) => {
    addSkill(skills, 'one');
    writeFileSync(path.join(skills, 'one', 'run.sh'), 'git add -A\n');
    assert.throws(() => checkSkillsFolder(skills), /should hold SKILL.md and nothing else/);
  });
  withTempFolder((skills) => {
    addSkill(skills, 'one');
    mkdirSync(path.join(skills, 'one', '.claude-plugin'));
    writeFileSync(path.join(skills, 'one', '.claude-plugin', 'plugin.json'), '{}\n');
    assert.throws(() => checkSkillsFolder(skills), /should hold SKILL.md and nothing else/);
  });
  withTempFolder((skills) => {
    mkdirSync(path.join(skills, 'one'));
    assert.throws(() => checkSkillsFolder(skills), /should hold SKILL.md and nothing else/);
  });
  withTempFolder((dir) => {
    const skills = path.join(dir, 'skills');
    mkdirSync(path.join(skills, 'one'), { recursive: true });
    mkdirSync(path.join(dir, 'target'));
    linkFolder(path.join(dir, 'target'), path.join(skills, 'one', 'SKILL.md'));
    assert.throws(() => checkSkillsFolder(skills), /should be a file, not a link/);
  });
});

test('a skill in the folder is checked like a sample', () => {
  withTempFolder((skills) => {
    addSkill(skills, 'one', GOOD.replace('name: sample', 'name: one') + `${SHELL_INLINE}git add -A${BACKTICK}\n`);
    assert.throws(() => checkSkillsFolder(skills), /shell line that runs at load/);
  });
  withTempFolder((skills) => {
    addSkill(skills, 'one', withLines('---', 'name: one', 'description: x', 'allowed-tools: Bash', '---'));
    assert.throws(() => checkSkillsFolder(skills), /is not allowed/);
  });
});

test('skills and commands outside the root .claude/skills are found', () => {
  withTempFolder((root) => {
    addSkill(path.join(root, '.claude', 'skills'), 'one');
    mkdirSync(path.join(root, 'docs'));
    assert.deepEqual(otherSkillPlaces(root), []);

    addSkill(path.join(root, 'engine', '.claude', 'skills'), 'two');
    mkdirSync(path.join(root, '.claude', 'commands'));
    mkdirSync(path.join(root, 'apps', 'req', '.claude', 'commands'), { recursive: true });
    mkdirSync(path.join(root, 'docs', '.CLAUDE', 'skills'), { recursive: true });
    mkdirSync(path.join(root, 'tools'));
    linkFolder(path.join(root, 'engine', '.claude'), path.join(root, 'tools', '.claude'));
    // Not walked: installed packages at any depth, git's own folder and the
    // sweep's copy at the root.
    for (const skipped of ['node_modules/pkg', 'apps/node_modules/pkg', '.git', '.sweep']) {
      mkdirSync(path.join(root, skipped, '.claude', 'skills'), { recursive: true });
    }
    // Walked: a folder named .git or .sweep below the root.
    mkdirSync(path.join(root, 'docs', '.sweep', '.claude', 'commands'), { recursive: true });
    mkdirSync(path.join(root, 'docs', '.git', '.claude', 'commands'), { recursive: true });

    assert.deepEqual(otherSkillPlaces(root).sort(), [
      '.claude/commands',
      'apps/req/.claude/commands',
      'docs/.CLAUDE/skills',
      'docs/.git/.claude/commands',
      'docs/.sweep/.claude/commands',
      'engine/.claude/skills',
      'tools/.claude (not a real folder)',
    ]);
  });
});
