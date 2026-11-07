// Which Postgres ran these tests, printed in the test log (registry #26 F-1).
// CI runs the official postgres:18.6 image; this line says so in each run. The
// membership options db:roles uses (WITH INHERIT, SET) need 16 or later.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { adminUrl, withClient } from './harness.ts';

test('the server is Postgres 16 or later, and its version is in the log', async (context) => {
  const { version, number } = await withClient(adminUrl('postgres'), async (client) => {
    const rows = (await client.query("SELECT current_setting('server_version') AS version, current_setting('server_version_num')::int AS number")).rows;
    return rows[0] as { version: string; number: number };
  });
  context.diagnostic(`server_version ${version}`);
  assert.ok(number >= 160000, `Postgres ${version} is older than 16`);
});
