// docs/THREAT_MODEL.md keeps one shape (intent/threat-model-structure.md,
// docs/plans/2026-11-08-threat-model-structure.md). Every row has Threat,
// OWASP, Where, Control, Status (one word, then Built, Missing and Limits),
// Check it and History, in that order. The status word is one of six and is
// the first word of the row's index line. A date in running text marks a
// live-check story, which belongs in a review record that History links
// to; a date inside parentheses is a citation and stays. The NIST table
// names NIST's ten tenets exactly and gives each the weakest status of the
// rows it cites.
//
// Every check runs on the real file, and on a copy of it with one thing
// broken, where it must return exactly the problems expected. So a check
// that stops working fails by name. The Q entries in
// engine/sweep/mutations.ts break each check in turn. The sweep copies the
// threat model and the records History names (EXTRA_FILES in
// engine/sweep/judge.ts).
//
// Section anchors: https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#section-links

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const DOCS = join(import.meta.dirname, '..', '..', '..', 'docs');
const MODEL = readFileSync(join(DOCS, 'THREAT_MODEL.md'), 'utf8');

// Strongest first. A NIST tenet takes the weakest word of its rows.
const STATUS_WORDS: readonly string[] = ['Built', 'Partial', 'Manual', 'Planned', 'Later', 'Gap'];
const FIELDS: readonly string[] = [
  'Threat',
  'OWASP',
  'Where',
  'Control',
  'Status',
  'Built',
  'Missing',
  'Limits',
  'Check it',
  'History',
];
const UNDER_STATUS: readonly string[] = ['Built', 'Missing', 'Limits'];

// NIST's names, as its page writes them:
// https://www.nist.gov/blogs/cybersecurity-insights/design-tenets-agent-identity-management-systems
const NIST_TENETS: readonly string[] = [
  '01 Distinct Agent Identification',
  '02 Agent Linking, Delegation & Attenuation',
  '03 Least & Zero Standing Privilege',
  '04 Short-Lived, Dynamic & Revocable Authorization',
  '05 Human-in-the-Loop Triggers',
  '06 Mandates and Constraints',
  '07 Architectural Separation of Policy from Reasoning',
  '08 Deterministic Access Decisions',
  '09 Continuous Monitoring',
  '10 Immutable Evidence',
];

const ROW_HEADING = /^### ([PEB]\d+): (.+)$/;
const FIELD_LINE = /^( {2})?- \*\*([^*]+):\*\* (.*)$/;
const INDEX_LINE = /^\| \[([PEB]\d+)\]\(#([^)]*)\) \|.*\| ([^|]+) \|$/;
const HISTORY_LINK = /^\[[^\]]+\]\(reviews\/(PR-\d+\.md)#([a-z0-9-]+)\)$/;
const TENET_LINK = /^\[([PEB]\d+)\]\(#([^)]*)\)$/;
// A date that is not part of a name: no letter, digit, ".", "/" or "-"
// touches it, so a dated file name is not a date.
const ISO_DATE = /(?<![\w./-])\d{4}-\d{2}-\d{2}(?![\w-])/;
const MONTH_DATE =
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? \d{1,2}\b/;
const PARENTHESES = /\([^()]*\)/g;

interface Field {
  readonly name: string;
  readonly value: string;
  readonly underStatus: boolean;
}

interface Row {
  readonly id: string;
  readonly title: string;
  readonly fields: readonly Field[];
  readonly stray: readonly string[];
}

// GitHub's anchor for a heading of plain ASCII: lower case, everything but
// letters, digits, spaces, "_" and "-" dropped, each space a "-".
function slug(heading: string): string {
  return heading.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replaceAll(' ', '-');
}

function headingSlugs(text: string): string[] {
  return [...text.matchAll(/^#{1,6} (.+)$/gm)].map((match) => slug(match[1] ?? ''));
}

// The weakest of the words, by the order above.
function weakestOf(words: readonly string[]): string {
  return words.reduce(
    (weakest, word) => (STATUS_WORDS.indexOf(word) > STATUS_WORDS.indexOf(weakest) ? word : weakest),
    STATUS_WORDS[0] ?? '',
  );
}

// A date in running text, once everything in parentheses is gone, innermost
// first: a dated citation and a link's address are left out.
function storyDate(value: string): string | undefined {
  let text = value;
  let before = '';
  while (before !== text) {
    before = text;
    text = text.replace(PARENTHESES, '');
  }
  return ISO_DATE.exec(text)?.[0] ?? MONTH_DATE.exec(text)?.[0];
}

// The rows: a "### P1: ..." heading and the lines under it, up to the next
// heading or rule.
function rowsOf(text: string): Row[] {
  const rows: { id: string; title: string; fields: Field[]; stray: string[] }[] = [];
  let current: (typeof rows)[number] | undefined;
  for (const line of text.split('\n')) {
    const heading = ROW_HEADING.exec(line);
    if (heading !== null) {
      current = { id: heading[1] ?? '', title: heading[2] ?? '', fields: [], stray: [] };
      rows.push(current);
    } else if (line.startsWith('#') || line === '---') {
      current = undefined;
    } else if (current !== undefined && line.trim() !== '') {
      const field = FIELD_LINE.exec(line);
      if (field === null) current.stray.push(line);
      else current.fields.push({ name: field[2] ?? '', value: field[3] ?? '', underStatus: field[1] !== undefined });
    }
  }
  return rows;
}

function valueOf(row: Row, name: string): string | undefined {
  return row.fields.find((field) => field.name === name)?.value;
}

function rowProblems(row: Row, readRecord: (file: string) => string | undefined): string[] {
  const problems: string[] = [];
  const say = (text: string): void => {
    problems.push(`${row.id}: ${text}`);
  };
  for (const line of row.stray) say(`a line that is not a field: ${line}`);
  const names = row.fields.map((field) => field.name);
  if (names.join(', ') !== FIELDS.join(', ')) say(`the fields are ${names.join(', ')}; the shape is ${FIELDS.join(', ')}`);
  for (const field of row.fields) {
    const under = UNDER_STATUS.includes(field.name);
    if (under && !field.underStatus) say(`${field.name} is not a bullet under Status`);
    if (!under && field.underStatus) say(`${field.name} is a bullet under Status`);
    if (field.value.trim() === '') say(`${field.name} is empty; a field with nothing to say says None`);
    if (field.name !== 'History') {
      const date = storyDate(field.value);
      if (date !== undefined) {
        say(`${field.name} holds a date in running text (${date}); a story goes to a review record, and History links to it`);
      }
    }
  }
  const status = valueOf(row, 'Status');
  if (status !== undefined && !STATUS_WORDS.includes(status)) {
    say(`the status "${status}" is not one of ${STATUS_WORDS.join(', ')}`);
  }
  const history = valueOf(row, 'History');
  if (history !== undefined && history !== 'None') {
    for (const link of history.split('; ')) {
      const match = HISTORY_LINK.exec(link);
      const file = match?.[1];
      const anchor = match?.[2];
      if (file === undefined || anchor === undefined) say(`History is not None or links to review records: ${link}`);
      else {
        const record = readRecord(file);
        if (record === undefined) say(`History links to ${file}, which does not exist`);
        else if (!headingSlugs(record).includes(anchor)) say(`History links to ${file}#${anchor}, a section that does not exist`);
      }
    }
  }
  return problems;
}

// Each row has one index line, with the row's status word first, and each
// index line leads to its row.
function indexProblems(text: string, rows: readonly Row[]): string[] {
  const problems: string[] = [];
  const counts = new Map<string, number>();
  for (const line of text.split('\n')) {
    const match = INDEX_LINE.exec(line);
    if (match === null) continue;
    const [, id = '', anchor = '', cell = ''] = match;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    const row = rows.find((one) => one.id === id);
    if (row === undefined) {
      problems.push(`${id}: an index line with no row`);
      continue;
    }
    if (anchor !== slug(`${row.id}: ${row.title}`)) problems.push(`${id}: the index links to #${anchor}, not to its row`);
    const word = cell.trim().split(' ')[0];
    const status = valueOf(row, 'Status');
    if (word !== status) problems.push(`${id}: the index line's word is ${word}, the row's status is ${status}`);
  }
  for (const row of rows) {
    const count = counts.get(row.id) ?? 0;
    if (count !== 1) problems.push(`${row.id}: ${count} index lines, not one`);
  }
  return problems;
}

function nistProblems(text: string, rows: readonly Row[]): string[] {
  const section = text.split('\n## NIST agent identity tenets\n')[1]?.split('\n## ')[0];
  if (section === undefined) return ['NIST: there is no section named NIST agent identity tenets'];
  const problems: string[] = [];
  const cells = section
    .split('\n')
    .filter((line) => /^\| \d\d /.test(line))
    .map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()));
  const length = Math.max(cells.length, NIST_TENETS.length);
  for (let i = 0; i < length; i += 1) {
    const name = cells[i]?.[0];
    if (name !== NIST_TENETS[i]) {
      problems.push(`NIST: line ${i + 1} is ${name ?? 'missing'}; NIST's tenet is ${NIST_TENETS[i] ?? 'none'}`);
    }
  }
  for (const [name = '', status = '', cited = ''] of cells) {
    const words: string[] = [];
    for (const link of cited.split(', ')) {
      const match = TENET_LINK.exec(link);
      const row = rows.find((one) => one.id === match?.[1]);
      if (match === null || row === undefined) {
        problems.push(`${name}: ${link} is not a link to a row`);
        continue;
      }
      if (match[2] !== slug(`${row.id}: ${row.title}`)) problems.push(`${name}: the link to ${row.id} goes to #${match[2]}`);
      words.push(valueOf(row, 'Status') ?? '');
    }
    const weakest = weakestOf(words);
    if (status !== weakest) problems.push(`${name}: says ${status}; the weakest of its rows is ${weakest}`);
  }
  return problems;
}

// History only ever names a file "PR-<n>.md": the link's pattern says so.
function readRecord(file: string): string | undefined {
  const path = join(DOCS, 'reviews', file);
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

function problemsOf(text: string): string[] {
  const rows = rowsOf(text);
  return [
    ...rows.flatMap((row) => rowProblems(row, readRecord)),
    ...indexProblems(text, rows),
    ...nistProblems(text, rows),
  ];
}

// The text with one piece replaced, which must occur once.
function replacedOnce(find: string, replace: string, text: string = MODEL): string {
  assert.equal(text.split(find).length, 2, `${find} should occur once`);
  return text.replace(find, () => replace);
}

// The text with one row's lines changed.
function withRow(id: string, change: (lines: string[]) => string[], text: string = MODEL): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`### ${id}: `));
  assert.notEqual(start, -1, `no row ${id}`);
  let end = start + 1;
  while (end < lines.length && !/^(#|---)/.test(lines[end] ?? '')) end += 1;
  return [...lines.slice(0, start), ...change(lines.slice(start, end)), ...lines.slice(end)].join('\n');
}

// The text with one field line of a row replaced, or removed.
function setField(id: string, name: string, line: string | undefined, text: string = MODEL): string {
  return withRow(
    id,
    (lines) => {
      const at = lines.findIndex((one) => FIELD_LINE.exec(one)?.[2] === name);
      assert.notEqual(at, -1, `${id} has no ${name}`);
      return line === undefined ? lines.toSpliced(at, 1) : lines.toSpliced(at, 1, line);
    },
    text,
  );
}

const SHAPE = 'Threat, OWASP, Where, Control, Status, Built, Missing, Limits, Check it, History';
const SIX = 'Built, Partial, Manual, Planned, Later, Gap';
const STORY = 'a story goes to a review record, and History links to it';
const P4_INDEX = '| [P4](#p4-a-lost-or-stolen-phone-approves) | A lost or stolen phone approves | n/a | Planned (M3) |\n';

test('docs/THREAT_MODEL.md: every row has the shape, every index line matches, the NIST table holds', () => {
  const rows = rowsOf(MODEL);
  assert.ok(rows.length >= 46, `found ${rows.length} rows`);
  assert.deepEqual(problemsOf(MODEL), []);
});

test('a row with a field missing is named', () => {
  assert.deepEqual(problemsOf(setField('P4', 'Limits', undefined)), [
    `P4: the fields are Threat, OWASP, Where, Control, Status, Built, Missing, Check it, History; the shape is ${SHAPE}`,
  ]);
});

test('a row with two fields in the wrong order is named', () => {
  const swapped = withRow('P4', (lines) => {
    const owasp = lines.findIndex((line) => line.startsWith('- **OWASP:**'));
    const where = lines.findIndex((line) => line.startsWith('- **Where:**'));
    return lines.map((line, at) => (at === owasp ? (lines[where] ?? '') : at === where ? (lines[owasp] ?? '') : line));
  });
  assert.deepEqual(problemsOf(swapped), [
    `P4: the fields are Threat, Where, OWASP, Control, Status, Built, Missing, Limits, Check it, History; the shape is ${SHAPE}`,
  ]);
});

test('a line in a row that is not a field is named', () => {
  const stray = withRow('P4', (lines) => [...lines.slice(0, 3), 'A sentence on its own.', ...lines.slice(3)]);
  assert.deepEqual(problemsOf(stray), ['P4: a line that is not a field: A sentence on its own.']);
});

test('Built, Missing or Limits outside Status is named, and so is another field under it', () => {
  assert.deepEqual(problemsOf(setField('P4', 'Built', '- **Built:** None')), ['P4: Built is not a bullet under Status']);
  assert.deepEqual(problemsOf(setField('P4', 'Check it', '  - **Check it:** Named when built')), [
    'P4: Check it is a bullet under Status',
  ]);
});

test('an empty field is named', () => {
  assert.deepEqual(problemsOf(setField('P4', 'Limits', '  - **Limits:** ')), [
    'P4: Limits is empty; a field with nothing to say says None',
  ]);
});

test('a status that is not exactly one of the six words is named', () => {
  assert.deepEqual(problemsOf(setField('P4', 'Status', '- **Status:** Done')), [
    `P4: the status "Done" is not one of ${SIX}`,
    "P4: the index line's word is Planned, the row's status is Done",
  ]);
  assert.deepEqual(problemsOf(setField('P4', 'Status', '- **Status:** Planned (M3)')), [
    `P4: the status "Planned (M3)" is not one of ${SIX}`,
    "P4: the index line's word is Planned, the row's status is Planned (M3)",
  ]);
});

test('a status word that differs from its index line is named', () => {
  assert.deepEqual(problemsOf(setField('P4', 'Status', '- **Status:** Partial')), [
    "P4: the index line's word is Planned, the row's status is Partial",
  ]);
});

test('a row with no index line, or two, is named', () => {
  assert.deepEqual(problemsOf(replacedOnce(P4_INDEX, '')), ['P4: 0 index lines, not one']);
  assert.deepEqual(problemsOf(replacedOnce(P4_INDEX, `${P4_INDEX}${P4_INDEX}`)), ['P4: 2 index lines, not one']);
});

test('an index line with no row is named', () => {
  const extra = replacedOnce(P4_INDEX, `${P4_INDEX}| [P99](#p99-none) | None | n/a | Built |\n`);
  assert.deepEqual(problemsOf(extra), ['P99: an index line with no row']);
});

test('an index line that does not lead to its row is named', () => {
  const wrong = replacedOnce(P4_INDEX, P4_INDEX.replace('(#p4-a-lost-or-stolen-phone-approves)', '(#p4-wrong)'));
  assert.deepEqual(problemsOf(wrong), ['P4: the index links to #p4-wrong, not to its row']);
});

test('a dated story in a Status bullet is named', () => {
  const story = setField('B9', 'Limits', '  - **Limits:** Seen on 2026-11-09, a deploy ran from a branch.');
  assert.deepEqual(problemsOf(story), [`B9: Limits holds a date in running text (2026-11-09); ${STORY}`]);
});

test('a dated story in Control or in Threat is named', () => {
  const control = setField('B9', 'Control', '- **Control:** OIDC on `main`. Live on 2026-11-09, Azure refused a token');
  assert.deepEqual(problemsOf(control), [`B9: Control holds a date in running text (2026-11-09); ${STORY}`]);
  const threat = setField('B9', 'Threat', '- **Threat:** A deploy from a branch, seen on 2026-11-09');
  assert.deepEqual(problemsOf(threat), [`B9: Threat holds a date in running text (2026-11-09); ${STORY}`]);
});

test('a date written with the name of its month is named', () => {
  const long = setField('B9', 'Limits', '  - **Limits:** Seen on November 9, after the merge.');
  assert.deepEqual(problemsOf(long), [`B9: Limits holds a date in running text (November 9); ${STORY}`]);
  const short = setField('B9', 'Missing', '  - **Missing:** Planned (M4). Seen on Nov 9.');
  assert.deepEqual(problemsOf(short), [`B9: Missing holds a date in running text (Nov 9); ${STORY}`]);
});

test('a date in parentheses and a dated file name are not stories', () => {
  const cited = setField('B9', 'Limits', '  - **Limits:** It held (seen 2026-11-09), and (a probe (on 2026-11-09)) agreed.');
  const named = setField('B9', 'Control', '- **Control:** See `docs/plans/2026-11-08-threat-model-structure.md`', cited);
  assert.deepEqual(problemsOf(named), []);
});

test('History that is not None or links to review records is named', () => {
  assert.deepEqual(problemsOf(setField('B9', 'History', '- **History:** see PR-14')), [
    'B9: History is not None or links to review records: see PR-14',
  ]);
});

test('a History link to a record or a section that does not exist is named', () => {
  assert.deepEqual(problemsOf(setField('B9', 'History', '- **History:** [x](reviews/PR-999.md#row-b9)')), [
    'B9: History links to PR-999.md, which does not exist',
  ]);
  assert.deepEqual(problemsOf(setField('B9', 'History', '- **History:** [x](reviews/PR-14.md#row-b9)')), [
    'B9: History links to PR-14.md#row-b9, a section that does not exist',
  ]);
});

test("a tenet that is missing or not named as NIST names it is named", () => {
  const renamed = replacedOnce('| 06 Mandates and Constraints |', '| 06 Mandates & Constraints |');
  assert.deepEqual(problemsOf(renamed), [
    "NIST: line 6 is 06 Mandates & Constraints; NIST's tenet is 06 Mandates and Constraints",
  ]);
  const tenth = MODEL.split('\n').find((line) => line.startsWith('| 10 Immutable Evidence |')) ?? '';
  assert.deepEqual(problemsOf(replacedOnce(`${tenth}\n`, '')), [
    "NIST: line 10 is missing; NIST's tenet is 10 Immutable Evidence",
  ]);
});

test('a tenet whose status is not the weakest of its rows is named, stronger or weaker', () => {
  const stronger = replacedOnce('| 10 Immutable Evidence | Later |', '| 10 Immutable Evidence | Partial |');
  assert.deepEqual(problemsOf(stronger), ['10 Immutable Evidence: says Partial; the weakest of its rows is Later']);
  const weaker = replacedOnce('| 10 Immutable Evidence | Later |', '| 10 Immutable Evidence | Gap |');
  assert.deepEqual(problemsOf(weaker), ['10 Immutable Evidence: says Gap; the weakest of its rows is Later']);
});

test('a tenet that cites a row that does not exist is named', () => {
  const first = '| 01 Distinct Agent Identification | Partial | [E7](#e7-agent-impersonation) |';
  const unknown = replacedOnce(first, `${first.slice(0, -2)}, [E99](#e99-none) |`);
  assert.deepEqual(problemsOf(unknown), ['01 Distinct Agent Identification: [E99](#e99-none) is not a link to a row']);
});

test("a tenet's link that does not lead to its row is named", () => {
  const seventh = '| 07 Architectural Separation of Policy from Reasoning | Partial | [E8](#e8-a-model-decides) |';
  const wrong = replacedOnce(seventh, seventh.replace('(#e8-a-model-decides)', '(#e8-wrong)'));
  assert.deepEqual(problemsOf(wrong), ['07 Architectural Separation of Policy from Reasoning: the link to E8 goes to #e8-wrong']);
});

test('a threat model with no NIST section is named', () => {
  const none = replacedOnce('\n## NIST agent identity tenets\n', '\n## NIST tenets\n');
  assert.deepEqual(problemsOf(none), ['NIST: there is no section named NIST agent identity tenets']);
});

test('a tenet takes the weakest word, strongest to weakest Built, Partial, Manual, Planned, Later, Gap', () => {
  assert.equal(weakestOf(['Built']), 'Built');
  assert.equal(weakestOf(['Built', 'Partial']), 'Partial');
  assert.equal(weakestOf(['Partial', 'Manual']), 'Manual');
  assert.equal(weakestOf(['Planned', 'Manual']), 'Planned');
  assert.equal(weakestOf(['Later', 'Planned']), 'Later');
  assert.equal(weakestOf(['Gap', 'Later']), 'Gap');
});

test('an anchor is the heading in lower case, with punctuation dropped and spaces as -', () => {
  assert.equal(slug("P2: Approving your own request, or your own agent's"), 'p2-approving-your-own-request-or-your-own-agents');
  assert.equal(slug('B2: A direct push to `main`'), 'b2-a-direct-push-to-main');
  assert.equal(slug('Row B4'), 'row-b4');
});
