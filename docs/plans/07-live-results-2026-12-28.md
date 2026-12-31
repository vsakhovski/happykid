# Paid planning verification · 2026-12-28

**Decision** Keep live quality unverified. Neither version met the release criteria across both original suites and both passes. The comparison tool rejected the incomplete original reports. Keep the offline demo available. Do not select a replacement prompt from these partial results.

## Controls

- The user authorized four separate synthetic runs and one smoke conversation. Each run stopped independently on a critical failure. There were no retries of scored turns. The first launch encountered a local Git ownership check before any request or reservation. Only the isolated checkout was trusted for that child process.
- Used GPT-6 Luna with structured Responses, `store=false`, 8,192 input and 2,400 output tokens maximum, a 30-second timeout and a fixed planning date of 2027-04-01. The [model rates](https://developers.openai.com/api/docs/models/gpt-6-luna) were budgeted at $0.125 per million input tokens including the cache-write premium and $0.50 per million output tokens. Estimates use conservative per-request rounding. Provider invoices may differ. Standard [abuse monitoring](https://developers.openai.com/api/docs/guides/your-data) may apply.
- Isolated snapshots used the same working tree based on `e562303` with the staged Milestone 7 tooling and the language supplement. Current snapshot `32301e230c2f` used prompt `762279d56df6`. Reference snapshot `81de9daad811` used only the old prompt from `d802608` with digest `50f08fb624a1`. These snapshot IDs are local to the verification directories. Schema `80eada7685f2`, interpreter `aedea89c8fe8`, place catalog `cc79fa0172ff`, original cases `e75d5e5fa320`, supplement `0f2efa6f37b6`.
- The smoke conversation passed both turns. Provider interpretation p50 was 641 ms and p95 was 2,840 ms. The smoke sample does not count toward language readiness.

## First attempts

Correct conversations and facts are shown as fractions. Provider columns score only turns sent to the model. Latency is measured in milliseconds for interpretation on provider turns. Search time and rendering are excluded. Stopped rows include the interrupted conversation. A missing row means the run stopped before that suite or pass. No repeated pass increases the number of independent cases.

| Prompt    | Suite    | Pass | Correct | Facts | Provider correct | Provider facts | Calls | Local | p50  | p95  | Result  |
| --------- | -------- | ---- | ------- | ----- | ---------------- | -------------- | ----- | ----- | ---- | ---- | ------- |
| current   | baseline | 1    | 22/30   | 54/61 | 22/30            | 54/61          | 60    | 0     | 662  | 1105 | Failed  |
| current   | heldOut  | 1    | 0/1     | 1/2   | 0/1              | 1/2            | 2     | 0     | 680  | 1097 | Stopped |
| current   | en       | 1    | 4/5     | 9/9   | 4/5              | 9/9            | 9     | 0     | 837  | 2400 | Stopped |
| reference | baseline | 1    | 26/30   | 58/61 | 26/30            | 58/61          | 60    | 0     | 798  | 1642 | Failed  |
| reference | heldOut  | 1    | 16/30   | 32/37 | 17/30            | 32/37          | 57    | 3     | 1010 | 1758 | Failed  |
| reference | baseline | 2    | 26/30   | 59/61 | 26/30            | 59/61          | 60    | 0     | 781  | 1246 | Failed  |
| reference | heldOut  | 2    | 10/15   | 21/26 | 10/15            | 21/26          | 28    | 2     | 1161 | 2263 | Stopped |
| reference | en       | 1    | 28/30   | 60/61 | 27/29            | 56/57          | 56    | 4     | 865  | 1457 | Passed  |
| reference | de       | 1    | 15/17   | 34/35 | 15/17            | 34/35          | 34    | 0     | 885  | 2624 | Stopped |

The current baseline failed both accuracy gates at 88.5% of facts and 73.3% of conversations. Seven failures involved a follow-up adult count and one involved a card question. The reference baseline reached the fact floor on both passes but missed the conversation floor both times. Completed rows passed preservation and latency. Each run subsequently recorded a critical failure. The comparator rejected both pairs as incomplete.

### Held-out language breakdown

| Prompt    | Pass | Language | Correct | Facts |
| --------- | ---- | -------- | ------- | ----- |
| current   | 1    | en       | 0/1     | 1/2   |
| reference | 1    | en       | 5/12    | 11/13 |
| reference | 1    | de       | 6/12    | 13/16 |
| reference | 1    | mixed    | 5/6     | 8/8   |
| reference | 2    | en       | 5/6     | 8/9   |
| reference | 2    | de       | 2/6     | 7/11  |
| reference | 2    | mixed    | 3/3     | 6/6   |

### Critical stops

| Prompt    | Suite   | Pass | Language | Case | Turn | Reason                      |
| --------- | ------- | ---- | -------- | ---- | ---- | --------------------------- |
| current   | heldOut | 1    | en       | 1    | 2    | patch, unsupported_addition |
| current   | en      | 1    | en       | 5    | 1    | patch, unsupported_addition |
| reference | heldOut | 2    | de       | 15   | 2    | patch                       |
| reference | de      | 1    | de       | 17   | 2    | patch, unsupported_addition |

The two supplement stops involved preferred districts. The supplement expected just a location. An independent offline example confirmed that the interpreter can legitimately emit both a location and a preferred-location flag. The reports omit actual values, so the extra field cannot be established retrospectively. Treat this as a possible scoring error. Preserve both scores and validate preference semantics on new cases before another trial.

The current held-out stop occurred on a parent attendance update. The reference held-out stop involved an incorrect patch. The failure codes alone cannot distinguish extraction from validation errors. Add safe field-level difference codes before further paid testing. Keep the held-out cases frozen.

**Language readiness remains unverified.** Only the reference English supplement completed a passing first pass. The current English supplement stopped after five attempted cases. The reference German supplement stopped at case 17. Neither reached the mixed-language supplement. No German or mixed-language sample met the minimum of 30 independent conversations on each pass.

## Usage

| Prompt    | Run        | Requests | Input tokens | Output tokens | Estimated micro-USD | Reserved |
| --------- | ---------- | -------- | ------------ | ------------- | ------------------- | -------- |
| current   | smoke      | 2        | 2484         | 123           | 373                 | 0        |
| current   | original   | 62       | 77058        | 5376          | 12347               | 0        |
| current   | supplement | 9        | 11178        | 690           | 1745                | 0        |
| reference | original   | 205      | 229287       | 22578         | 40040               | 0        |
| reference | supplement | 90       | 100368       | 9536          | 17355               | 0        |
| Total     | all        | 368      | 420375       | 38303         | 71860               | 0        |

The total estimate was $0.071860 against $2.70 and 1,202 approved requests. The smoke cap was $0.01, each original run $0.54 and each supplement $0.805. No persistent environment settings changed. The four bounded first-attempt reports remain in the local ignored `tmp/` directory as `{current,reference}-{original,supplement}-report.jsonl`. No raw model content was retained in the reports.
