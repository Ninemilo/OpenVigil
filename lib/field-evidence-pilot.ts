const latencyUpperBounds = [250, 500, 1000, 2000, 5000, 10_000, 30_000, 60_000, 120_000, 300_000];

type RecoveryOutcome =
  "verified" | "conflict" | "blocked" | "pending" | "storage_error" | "censored";

export function createFieldReconnectPilot(clock = () => performance.now()) {
  let attempts = 0;
  const outcomes: Record<RecoveryOutcome, number> = {
    verified: 0,
    conflict: 0,
    blocked: 0,
    pending: 0,
    storage_error: 0,
    censored: 0,
  };
  const bucketCounts = Array<number>(latencyUpperBounds.length + 1).fill(0);

  const latencyPercentile = (fraction: number) => {
    if (!outcomes.verified) return null;
    let rank = Math.ceil(outcomes.verified * fraction);
    for (const [index, count] of bucketCounts.entries()) {
      rank -= count;
      if (rank <= 0) return latencyUpperBounds[index] ?? null;
    }
    return null;
  };

  return {
    start(reconnectedAt: number) {
      attempts++;
      let finished = false;
      return (outcome: RecoveryOutcome) => {
        if (finished) return;
        finished = true;
        outcomes[outcome]++;
        if (outcome === "verified") {
          const elapsed = clock() - reconnectedAt;
          const index = latencyUpperBounds.findIndex((bound) => elapsed <= bound);
          bucketCounts[index < 0 ? latencyUpperBounds.length : index]++;
        }
      };
    },
    report() {
      const finished = Object.values(outcomes).reduce((sum, count) => sum + count, 0);
      const observed = finished - outcomes.censored;
      return {
        schema: "openvigil-field-reconnect.v1",
        observation: "single-drawer-foreground-online-recovery",
        attempts,
        inProgress: attempts - finished,
        outcomes: { ...outcomes },
        observedAttempts: observed,
        verifiedPerObservedAttempt: observed ? outcomes.verified / observed : null,
        verifiedLatency: {
          sampleCount: outcomes.verified,
          bucketUpperBoundsMs: [...latencyUpperBounds, null],
          bucketCounts: [...bucketCounts],
          p50UpperBoundMs: latencyPercentile(0.5),
          p95UpperBoundMs: latencyPercentile(0.95),
        },
      };
    },
  };
}
