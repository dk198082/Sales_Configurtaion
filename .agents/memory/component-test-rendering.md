---
name: Component test rendering
description: Vite-based React test rendering and accurate sequential SSR hook tests.
---

Render React component tests with the app-compatible Vite JSX and alias pipeline rather than assuming plain tsx uses the same transform.

**Why:** In this workspace, plain tsx component tests produced classic React references and failed with `React is not defined`, including attempts with explicit JSX configuration. The app itself uses automatic JSX transformation. Rendering through Vite resolved the mismatch without changing production components for the test runner.

**How to apply:** Use Vite SSR loading for component rendering tests. Disable browser dependency discovery and isolate the test cache so this temporary Vite instance does not disturb the development server.

SSR hook tests do not automatically rerender between manually invoked callbacks.

**Why:** Chaining callbacks with a legacy fixture produced false missing-line failures after a successful save normalized its identity. A browser would rerender and supply the updated item.

**How to apply:** Reload the hook from persisted state between identity-changing UI actions. When deliberately testing latest-state refs across callbacks from one render, start with stable item identities. Test legacy identity migration separately.

For pure backend TypeScript tests, use the existing esbuild toolchain to bundle a Node test entry before running it when no TypeScript test runner is installed.

**Why:** Native Node type stripping does not resolve this project's extensionless TypeScript imports, and the legacy specifier-resolution flag does not fix that. A globally available tsx runner must not be assumed.

**How to apply:** Reuse the API package's installed bundler for pure domain tests; do not change production import conventions or install a second runtime solely to run one test.
