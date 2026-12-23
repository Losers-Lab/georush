# Holdout Trajectory Judge (Isolated Session)

> **Isolation Rule:** The coding agent running implementation sessions must **never**
> read, list, search, or modify `GEORUSH_HOLDOUT_DIR` (default `../georush-holdouts`).
> Judging runs in a **separate isolated session** using **Carbon or Neon**.

## External Holdout Directory Layout (`../georush-holdouts/`)

Keep real scenarios outside this repository:

```text
../georush-holdouts/
  01-mid-round-host-drop.json
  02-blitz-buzzer-beater.md
  03-discord-oauth-recovery.json
  ...
```

Each file may be:
- **`.json`** matching `HoldoutScenario` in `sim/holdouts/schema.ts`, or
- **`.md`** containing a fenced ```` ```json ```` block plus a `## Satisfaction Criterion` section.

## Running Holdouts

```sh
# Against external hidden scenarios (gracefully exits 0 if directory is missing)
npm run sim:holdouts

# Strict mode (fails if directory is missing or empty)
npm run sim:holdouts -- --strict

# Custom location
GEORUSH_HOLDOUT_DIR=/path/to/holdouts npm run sim:holdouts -- --strict

# Against the 2 public smoke fixtures inside this repo
npm run sim:holdouts:smoke
```

Trajectories are written to `sim/trajectories/<scenarioId>.trajectory.json` (gitignored).

## Judge Prompt & Rubric (Carbon / Neon)

In an isolated judge session, pass the packet produced by `sim/judge/stub.ts`:

1. Read `satisfactionCriterion` from the scenario.
2. Read the recorded JSON `trajectory` (`steps[]`, `emittedMessages`, `uiSnapshot`, `errors`, `invariantViolations`, `finalState`).
3. Score **probabilistic satisfaction** strictly from trajectory evidence — never guess unobserved behavior.
4. Emit **only** valid JSON matching:

```json
{
  "scenarioId": "<id>",
  "score": 0.92,
  "passed": true,
  "confidence": "high",
  "evidence": [
    "Step 7 emitted win with reason='cleared' and foundCount=2"
  ],
  "defects": []
}
```

### Scoring Scale
- `0.90–1.00`: Criterion clearly satisfied with direct evidence and no defects.
- `0.70–0.89`: Mostly satisfied; minor non-blocking UX/timing quirk noted in `defects[]`.
- `0.40–0.69`: Partial satisfaction or ambiguous evidence; requires investigation.
- `0.00–0.39`: Criterion violated, soft-lock, silent failure, or invariant violation.

Validate any emitted verdict JSON with:

```sh
node sim/judge/stub.ts validate path/to/verdict.json
```
