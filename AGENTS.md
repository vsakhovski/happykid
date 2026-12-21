## Planning rules

- Use planning for complex features and significant refactoring.
- Inspect existing code before proposing architectural changes.
- Prefer the simplest solution satisfying the requirements.
- Reuse existing components where possible.
- Ask before introducing major dependencies.
- Identify assumptions and unresolved questions.
- Define measurable acceptance criteria.
- Break implementation into independently testable milestones.
- Preserve backward compatibility unless explicitly agreed otherwise.
- Record significant architectural decisions.
- Update the approved plan during implementation.
- Do not expand the scope without approval.
- Run relevant tests after each milestone.

## Coding Patterns and Best Practices

### Project structure

- Check [product requirements](docs/PRODUCT.md), [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md) and the [approved phase](docs/plans/README.md) when changing behavior. Flag conflicts with the current task.
- Keep browser interactions in `apps/web`, server workflows and external I/O in `apps/api`, and reusable contracts and pure domain rules in `packages/shared`.
- Import shared modules through `@happykid/shared` package exports. Keep shared code usable in both Node and the browser.
- Make focused changes. Preserve unrelated work and avoid repository-wide formatting or dependency upgrades during feature work.
- Run `npm run lint` for code changes. Use `npx prettier --check <paths>` or `npx prettier --write <paths>` for the files in scope. Reserve `npm run format` for intentional workspace-wide formatting.

### TypeScript and validation

- Keep strict TypeScript and unchecked-index protection enabled. Narrow `unknown` at boundaries and handle missing array or map entries explicitly. Avoid `any`, unchecked casts and non-null assertions.
- Use ESM, type-only imports and `.js` extensions for relative imports compiled by NodeNext. Follow the Angular project's import conventions in the browser.
- Define runtime contracts once with Zod. Infer types with `z.infer` and derive provider JSON schemas with `z.toJSONSchema` where supported. Test any differences between provider constraints and local validation.
- Use descriptive names, explicit units and readable control flow. Split dense expressions and nested conditionals into named steps. Comment on non-obvious decisions and invariants.
- Keep domain calculations deterministic. Pass in clocks, configuration and external services where results depend on them.

### Planning and search

- Preserve the distinction between omitted, cleared, unknown and zero values. Apply sparse edits to the current draft. An omitted adult count must never become zero adults.
- Route chat and form edits through the same validation and search rules. Keep the draft, pending clarification and last applied search distinct. Trigger at most one initial search per committed change.
- Keep venue feasibility, parental wishes and evidence separate. Enforce proven venue restrictions, keep food advisory and explain unmet requirements on alternatives. Never infer interests from gender.
- Calculate prices in integer minor units. Keep exact totals, estimates, minimums and unknown charges distinguishable. Use Bonn local calendar dates for event rules and UTC for provider accounting.
- Keep ordering stable across pages. When ranking or eligibility changes invalidate cursors, update the ranking version and test restart behavior.

### Angular and accessibility

- Reuse the existing reactive forms, signals, editors and search client. Derive display values from current state and keep expensive work out of templates.
- Cancel superseded requests and check revisions before applying responses. Ignore late replies after reset. Preserve readable results while a clarification is pending.
- Use native controls, accessible names, visible focus and keyboard navigation. Restore focus after dialogs close. Pair color cues with text and verify narrow screens and enlarged text.
- Keep user-facing copy in English and reuse existing date, currency and label formatters. Keep presentation strings separate from stable API codes.

### Fastify and PostgreSQL

- Keep route handlers small. Validate requests, delegate to domain services and return safe, consistent error responses. Wire dependencies at startup so tests can inject substitutes.
- Parameterize SQL values. Use one checked-out client per transaction, roll back failures and release the client in `finally`. Keep external network calls outside transactions.
- Add numbered migrations under `database/migrations`. Preserve applied migrations and review readiness checks when required database objects change. Keep fixture loading repeatable.
- Filter geographic candidates in PostgreSQL with PostGIS and reuse the existing pgvector search path. Batch related reads and check query plans for expensive changes.

### AI, privacy and observability

- Keep prompts separate from transport code. Treat user input and model output as untrusted. Validate supporting quotes, values and allowed actions before applying changes. Resolve venue claims from catalog evidence.
- Keep the form usable during provider failures. Bound request size, duration and cost. Preserve pending questions on failure and require explicit consent for widening.
- Keep credentials server-side. Document configuration in `.env.example` with placeholders. Never commit secrets, real family data or raw provider payloads.
- Use bounded event names, outcome codes and timings in logs, metrics and traces. Exclude messages, personal details, search criteria, credentials and raw error bodies.
- Keep the demo, CI and ordinary tests offline with synthetic data and fake transports. Run paid evaluations only with explicit authorization and configured spending limits.

### Testing and verification

Run applicable checks from the repository root. Use `npm.cmd` in Windows PowerShell. Use a dedicated `TEST_DATABASE_URL` for database-backed checks.

| Change                                        | Checks                                                              |
| --------------------------------------------- | ------------------------------------------------------------------- |
| Shared types, API or domain logic             | `npm run build:server` and `npm test`                               |
| Routes, migrations, queries or fixtures       | `npm run test:integration`                                          |
| Prompts, interpretation or conversation state | `npm run test:evaluations` and provider integration tests           |
| Angular UI or end-to-end behavior             | `npm run build` and `npm run test:e2e`                              |
| Search performance or ranking                 | `npm run benchmark:search` plus relevant unit and integration tests |

- Add a regression test for each bug fix where practical. Assert observable behavior, including preserved values and failure recovery. Keep expected outcomes independent of recordings.
- Review the diff and run `git diff --check`. Report checks run, failures, skipped checks and deviations. Distinguish offline results from live verification.

### TypeScript Type Safety

**Optional chaining for null safety**: Prefer optional chaining over verbose `typeof` checks when accessing potentially undefined properties:

```typescript
// Good: Optional chaining
return globalThis?.process?.env?.API_KEY;

// Bad: Verbose typeof checks
if (typeof process !== 'undefined' && typeof process.env !== 'undefined') {
  return process.env.API_KEY;
}
return undefined;
```

**Strict requirements**:

```typescript
// Good: Explicit return types
export function process(input: string): string {
  return input.toUpperCase();
}

// Bad: No return type
export function process(input: string) {
  return input.toUpperCase();
}

// Good: Proper typing
export function getData(): { id: number; name: string } {
  return { id: 1, name: 'test' };
}

// Bad: Using any
export function getData(): any {
  return { id: 1, name: 'test' };
}
```

**Rules**:

- Always provide explicit return types
- Never use `any` type (enforced by ESLint)
- Use TypeScript strict mode features
- Leverage type inference where appropriate

### Documentation Requirements

**TSDoc format** (required for all exported functions):

````typescript
/**
 * Brief description of what the function does.
 *
 * @param paramName - Description of the parameter
 * @param optionalParam - Description of optional parameter
 * @returns Description of what is returned
 *
 * @example
 * ```typescript
 * const result = functionName('input')
 * console.log(result) // "output"
 * ```
 */
export function functionName(paramName: string, optionalParam?: number): string {
  // Implementation
}
````

**Interface property documentation**:

```typescript
/**
 * Interface description.
 */
export interface MyConfig {
  /**
   * Single-line description of the property.
   */
  propertyName: string;

  /**
   * Single-line description with optional reference link.
   * @see https://docs.example.com/property-details
   */
  anotherProperty?: number;
}
```

**Requirements**:

- All exported functions, classes, and interfaces must have TSDoc
- Include `@param` for all parameters
- Include `@returns` for return values
- Include `@example` only for exported classes (main SDK entry points like BedrockModel, Agent)
- Do NOT include `@example` for type definitions, interfaces, or internal types
- Interface properties MUST have single-line descriptions
- Interface properties MAY include an optional `@see` link for additional details
- TSDoc validation enforced by ESLint

### Logging Style Guide

#### Structured application logs

- Use Pino for backend logs. Pass context as the first argument and a concise, lowercase message as the second. Omit terminal punctuation and separate distinct statements with `|`.
- Use stable dotted event identifiers and native JSON types. Keep variable values in fields. Reuse request, trace, span and job identifiers where available.
- Use info for routine activity, warn for recoverable degradation and error for failed operations. Keep CLI diagnostics on stderr and preserve command results on stdout.
- Allow only known, safe fields. Never log credentials, connection strings, family details, raw requests, URL queries, SQL parameters, model content or unfiltered errors.

```typescript
request.log.info({ event: 'http.completed', route, status }, 'request completed');
```

#### Plain-text diagnostics

- Where a structured logger is unavailable, use a lowercase message. Prefix any safe context with comma-separated `field=<value>` pairs and a pipe, as in `component=<web> | startup failed`.
- Preserve the spelling of identifiers, commands and configuration keys.

#### OpenTelemetry

- Keep span names, metric identifiers and semantic attributes independent of log message formatting. Use bounded metric dimensions and keep correlation IDs out of metric labels.
