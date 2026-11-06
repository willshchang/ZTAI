// The outage alert (proposal B4, ADR 0012, threat model row E15). When the
// engine can't decide at all because the database (from M1-6) or the
// directory (from M1b) is down, someone is paged now: one alert per outage,
// not one per request, on its own channel, apart from friction reports.
//
// This module only decides when to raise. The engine gives it the function
// that raises. Until deploy that function writes one JSON line to stderr
// (stderrLine), and at deploy an Azure Monitor log search alert rule pages on
// that line (M4):
// https://learn.microsoft.com/azure/azure-monitor/alerts/alerts-types#log-search-alerts
//
// An alert holds the component and the failure's reference id, never the
// error's text. The latch is per process: two engine processes raise one each
// (registry #27 P-51).

export type OutageComponent = 'database' | 'directory';

export interface OutageAlert {
  readonly alert: 'outage';
  readonly component: OutageComponent;
  readonly ref: string;
}

// One line for the engine's log: an event name and text fields only.
export type LogLine = Readonly<Record<string, string>>;

export interface OutageWatch {
  // A failure that is an outage. Raises the alert unless this component is
  // already down.
  failed(component: OutageComponent, ref: string): void;
  // The component worked again. The next failure is a new outage.
  recovered(component: OutageComponent): void;
}

export function createOutageWatch(raise: (alert: OutageAlert) => void, log: (line: LogLine) => void): OutageWatch {
  const down = new Set<OutageComponent>();
  return Object.freeze({
    failed(component: OutageComponent, ref: string): void {
      if (down.has(component)) return;
      try {
        raise(Object.freeze({ alert: 'outage', component, ref }));
        down.add(component);
      } catch {
        // Not raised, so the latch stays open and the next failure tries
        // again. A log that throws too leaves nothing more to do here.
        try {
          log(Object.freeze({ event: 'outage.alert_failed', component, ref }));
        } catch {
          // nothing
        }
      }
    },
    recovered(component: OutageComponent): void {
      down.delete(component);
    },
  });
}

// Writes one line of JSON to stderr: the engine's log until deploy, for an
// alert and for a log line alike.
export function stderrLine(line: OutageAlert | LogLine): void {
  process.stderr.write(`${JSON.stringify(line)}\n`);
}
