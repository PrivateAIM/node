# Testing

## Framework

**Vitest** with SWC transpilation (`unplugin-swc`) for fast TypeScript compilation —
identical to authup/authup.

## Running Tests

```bash
npm run test                 # all packages (Nx)
npx nx test server-messenger
```

## Test Configuration

Each package with tests has `test/vitest.config.ts`:

```typescript
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: { include: ['test/{unit,integration}/**/*.spec.ts'] },
    plugins: [swc.vite()],
});
```

Test files use the `.spec.ts` extension. `test/unit/<layer>/<area>/` is grouped by domain;
`test/integration/` runs whole messengers against HTTP fakes of the Hub, server-core and Authup
that enforce the limits and authorization rules of the real services.

## Test Scope

- The testing target of `apps/<app>/test/` (or `packages/<pkg>/test/`) is that workspace's source code. To test it, tests may import anything the workspace declares as a dependency: other packages of the repo it depends on, test kits, the test runner and other libraries. Fixtures live under its test directory.
- Tests check what the code does, not what is in the repository. Never write a test that checks whether agent docs, a `Dockerfile`, CI workflows or the dependency manifest exist or what they contain; the tools that use those files already check them.
- Tests never import a package the package under test does not depend on. If `b` depends on `a`, the tests of `a` never import `b`, and adding `b` as a test dependency of `a` to make it work creates a circular dependency.
- Import other packages by name, as any consumer would, never through a relative path such as `../other-package/src`.

## Testing Philosophy

Tests should assert *expected* behavior based on the service contract and architecture docs, not merely confirm what the implementation currently does. If a test fails, it may surface a real bug in the implementation rather than a test error.

## Fakes Over Mocks

**Always prefer fake implementations over `vi.fn()` / `vi.mock()`.** The hexagonal
architecture makes every dependency injectable via a port interface — write a class that
implements the port with in-memory behaviour and call-recording helpers. If a dependency
isn't injectable via a port, that's a signal the architecture isn't fully hexagonal yet
and should be fixed. Reuse the shared fakes from `@privateaim/server-test-kit` where they
apply.

## Writing Tests

- Place test files in `test/unit/**/*.spec.ts` or `test/integration/**/*.spec.ts`.
- Use `@faker-js/faker` (or `node:crypto`'s `randomUUID`) for test data.
- Test core services against fakes of their ports (`IHubClient`, `IDeliveryService`, …).
