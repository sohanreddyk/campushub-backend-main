# Lab 10: Security scan results

Recorded from runs at the repository root on macOS. Output is copied or summarized from the terminal; nothing here is estimated.

## Scan 1: before dependency remediation

### Static analysis: `npm run lint` (typescript-eslint + `eslint-plugin-security`)

```
src/config/env.ts
  21:17  warning  Variable Assigned to Object Injection Sink  security/detect-object-injection

✖ 1 problem (0 errors, 1 warning)
```

The warning is a false positive: `process.env[name]` in `requireEnv`, where `name` is a literal passed by `getMongoUri` / `getJwtSecret`, never request data. It is suppressed with a justified `eslint-disable-next-line` comment. No other security rule fired on `src/`.

### Build and tests

| Check                | Result                                                    |
| -------------------- | --------------------------------------------------------- |
| `npm run typecheck`  | passed                                                    |
| `npm test`           | 5 suites, 84 tests passed (includes the new auth, access-control and sanitization tests) |

### Dependency scan: `npm audit`

`23 vulnerabilities (20 moderate, 2 high, 1 critical)`; `npm audit --audit-level=high` exits non-zero.

| Package      | Severity | Advisory (summary)                                                                                          | Fix                              |
| ------------ | -------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `cross-spawn` 7.0.0 - 7.0.6 | **critical** | GHSA-ghv9-86vm-4v8m: command injection on Windows when spawning batch files                 | `npm audit fix`                  |
| `body-parser` 2.0.0 - 2.3.0 | **high**     | GHSA-27r3-jxmh-p828: denial of service via trailing bytes after a compressed request body   | `npm audit fix`                  |
| `mongoose` 9.0.0 - 9.11.3   | **high**     | GHSA-gg4r-jv3p-qx3c (connection-level `sanitizeFilter` not applied), GHSA-wr5m-5jph-8m96 (discriminator key bypass of casting), GHSA-8332-j7wj-wjw4 (walks inherited properties, can overwrite built-ins), GHSA-6972-9mcm-vhwj (prototype pollution via `Schema.prototype.virtual()`) | `npm audit fix` |
| `glob` 9.0.0 - 14.0.5, `minimatch` 7.0.0 - 11.0.0 and their dependents (`jest` and its sub-packages, `eslint`, `@eslint/config-array`) | moderate (20 of the 23) | GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c (glob); GHSA-g3hv-75wg-m249 (minimatch ReDoS-style amplification) | only `npm audit fix --force`, which npm says installs `jest@30.4.2` (a breaking change) |

`body-parser` and `mongoose` sit on the request path (`express.json()` and every query), so they are the findings that matter at runtime. The moderate group is all test/lint tooling (`jest`, `eslint`) and does not ship in `dist/`.

## Scan 2: after `npm audit fix`

`npm audit fix` (without `--force`) was applied. It stays inside the version ranges already in `package.json`, so no package was added or removed by it.

| Check                           | Result                                                         |
| ------------------------------- | -------------------------------------------------------------- |
| `npm run typecheck`             | passed                                                         |
| `npm test`                      | 5 suites, 84 tests passed                                      |
| `npm run lint`                  | clean: 0 errors, 0 warnings                                    |
| `npm audit --audit-level=high`  | reports only `18 moderate severity vulnerabilities`; no high or critical advisory remains |

The `cross-spawn` (critical), `body-parser` (high) and `mongoose` (high) advisories from Scan 1 no longer appear.

### Accepted residual risk: 18 moderate advisories

All remaining entries are `glob` (GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c) and `minimatch` (GHSA-g3hv-75wg-m249) and the packages that depend on them: `jest` and its sub-packages, `eslint`, `@eslint/config-array`. They are development tooling (test runner and linter) and are not part of the built server in `dist/`. npm's only offered fix is `npm audit fix --force`, which would install `jest@30.4.2`, an older release than the one the project uses (npm marks it a breaking change). That trade is not worth it for moderate, tooling-only advisories; revisit when jest or eslint ship a release depending on patched `glob`/`minimatch`.

### CI

The `security` job in `.github/workflows/ci.yml` runs `npm audit --audit-level=high` on every push and pull request, so a new high or critical advisory fails the build.
