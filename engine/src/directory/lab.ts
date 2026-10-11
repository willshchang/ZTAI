// The lab list: example data with made-up ids. It is what the engine runs
// against until Entra backs the directory (M1b), and it is safe to commit.
//
// Nothing here is real. No tenant id, no name, no address. Every person and
// agent id starts with "lab-" and every team with "lab_", and a test fails
// if that stops being true. Real lab ids arrive in M1b from config that is
// not committed.

import { createStaticDirectory } from './static.ts';
import type { DirectoryData } from './static.ts';
import type { Directory } from './types.ts';

export const LAB_DIRECTORY_DATA: DirectoryData = {
  people: [
    { id: 'lab-person-01', roles: ['owner'], pending_cap: 10 },
    { id: 'lab-person-02', roles: ['security'], pending_cap: 10 },
    { id: 'lab-person-03', roles: ['it_admin'], pending_cap: 10 },
    { id: 'lab-person-04', roles: [], pending_cap: 3 },
    { id: 'lab-person-05', roles: [], pending_cap: 3 },
    { id: 'lab-person-06', roles: ['intern'], pending_cap: 3 },
  ],
  agents: [
    {
      id: 'lab-agent-jml',
      owner: 'lab-person-03',
      allowed_types: ['access', 'agent_permission'],
      pending_cap: 1,
    },
    {
      id: 'lab-agent-ticket',
      owner: 'lab-person-03',
      allowed_types: ['access'],
      pending_cap: 1,
    },
  ],
  teams: [
    { id: 'lab_it', members: ['lab-person-03'] },
    { id: 'lab_security', members: ['lab-person-02'] },
    { id: 'lab_finance', members: ['lab-person-04', 'lab-person-05'] },
  ],
};

export const LAB_DIRECTORY: Directory = createStaticDirectory(LAB_DIRECTORY_DATA);
