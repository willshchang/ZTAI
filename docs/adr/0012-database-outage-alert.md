# 0012. The database outage alert

**Status:** Accepted  
**Date:** November 5, 2026  
**Source:** Proposal B4, `intent/m1-database.md` (open question 1), the M1-6 plan (`docs/plans/2026-11-05-m1-6-record-chain.md`, decision 2)

## Context

Proposal B4: when the engine can't decide because the directory or the database is down, someone is paged now, on a channel of its own, apart from friction reports, with one alert per outage and not one per request. The requester sees only "temporarily unavailable, try again" and a reference id, and nothing is stored. The database side is built with the first PR that writes to the database, which is M1-6.

The question the intent left open: where does the alert go when the database itself is down? It can't be a row in the database.

## Decision

**The store decides what a failure is** (`engine/src/store/store.ts`). A failure to connect is an outage, whatever its code: a database the engine can't log in to or that isn't there (`28P01`, `28000`, `3D000`) can't be used at all. A statement the database didn't answer, or answered with a code of class 08, 53, 57P, 58 or XX, is an outage too (https://www.postgresql.org/docs/current/errcodes-appendix.html). Any other answer is a refusal. A statement that failed fails the transaction, even when the caller's code caught it or didn't wait for it: Postgres answers COMMIT on such a transaction with a ROLLBACK and no error (https://www.postgresql.org/docs/current/sql-commit.html), so the store looks for a failed statement after COMMIT, and a COMMIT answered with anything but COMMIT, with no failed statement to explain it, is an outage (`NOT_COMMITTED`, review C-1 of #28). An error the caller's own code threw comes back as it was, unless a statement had failed first: then the database's failure wins, so an outage still alerts (review R1-3 of #28). A statement that runs past the query timeout (pg's `query_timeout`, 10 seconds by default) is an outage (review R1-2). Every failure gets a reference id, and its log line holds the reference id and the code, never the message.

**The outage watch decides when to raise** (`engine/src/outage/outage.ts`). One alert per component until it recovers; a successful commit is the recovery. An alert holds the component and the reference id, never the error's text. If raising fails, that is logged and the next failure tries again.

**Until deploy, the alert is one JSON line on stderr**, `{"alert":"outage","component":"database","ref":"..."}`, apart from the failure's log line. At deploy (M4) an Azure Monitor log search alert rule pages on that line (https://learn.microsoft.com/azure/container-apps/alerts, https://learn.microsoft.com/azure/azure-monitor/alerts/alerts-types#log-search-alerts). The directory side (M1b) uses the same watch.

Not chosen: a file on disk for a later sender (disk in the failure path, one more file to secure), or a chat or webhook channel now (a webhook secret on a developer's machine, and a retry design).

## Consequences

- No dependency, no secret and no network in a failure path.
- Nobody is paged before M4 (registry #28 P-50).
- The latch is per engine process, so several processes raise one each. A stopped engine raises nothing; Azure's docs point to metric alerts to detect missing data (registry #28 P-51).
- The store needs a log and an outage watch to start, so a failure can't go unheard by default.
- A bug in the engine that Postgres answers with a class 08 code, such as `08P01` for a wrong number of parameters, pages as an outage (registry #28 P-60; reasoned, not tested).
