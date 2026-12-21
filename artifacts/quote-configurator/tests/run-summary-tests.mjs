import { fileURLToPath } from "node:url";
import { createServer } from "vite";

// Use the app's JSX transform and aliases when rendering components in Node.
const root = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  configFile: false,
  root,
  appType: "custom",
  cacheDir: fileURLToPath(new URL("../node_modules/.vite-summary-tests", import.meta.url)),
  optimizeDeps: { noDiscovery: true },
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  server: { middlewareMode: true },
});
try {
  await server.ssrLoadModule("/tests/quote-summary.test.ts");
  await server.ssrLoadModule("/tests/quote-items.test.ts");
  await server.ssrLoadModule("/tests/part-api-urls.test.ts");
  await server.ssrLoadModule("/tests/quote-configurations.test.ts");
  await server.ssrLoadModule("/tests/quote-summary-panel.test.ts");
  await server.ssrLoadModule("/tests/commercial-text.test.ts");
  await server.ssrLoadModule("/tests/quote-software.test.ts");
  await server.ssrLoadModule("/tests/quote-computers.test.ts");
  await server.ssrLoadModule("/tests/quote-recommended-software.test.ts");
  await server.ssrLoadModule("/tests/quote-libraries.test.ts");
  await server.ssrLoadModule("/tests/quote-services.test.ts");
  await server.ssrLoadModule("/tests/quote-discounts.test.ts");
  await server.ssrLoadModule("/tests/quote-systems.test.ts");
  await server.ssrLoadModule("/tests/quote-optional.test.ts");
  await server.ssrLoadModule("/tests/quote-tooling.test.ts");
  await server.ssrLoadModule("/tests/quote-chambers.test.ts");
  await server.ssrLoadModule("/tests/quote-extensometers.test.ts");
  await server.ssrLoadModule("/tests/quote-hdt-tooling.test.ts");
  await server.ssrLoadModule("/tests/quote-horizontal-tooling.test.ts");
  await server.ssrLoadModule("/tests/quote-metal-impact.test.ts");
  await server.ssrLoadModule("/tests/quote-mfi-tooling.test.ts");
  await server.ssrLoadModule("/tests/quote-plastic-tooling.test.ts");
  await server.ssrLoadModule("/tests/alphabetical-options.test.ts");
  await server.ssrLoadModule("/tests/machine-classifications.test.ts");
  await server.ssrLoadModule("/tests/plas-impac.test.ts");
  await server.ssrLoadModule("/tests/quote-eto.test.ts");
  await server.ssrLoadModule("/tests/quote-templates.test.ts");
  await server.ssrLoadModule("/tests/template-line-editing.test.ts");
  await server.ssrLoadModule("/tests/quote-line-policy.test.ts");
  await server.ssrLoadModule("/tests/quote-manual-lines.test.ts");
  await server.ssrLoadModule("/tests/quote-review-layout.test.ts");
  await server.ssrLoadModule("/tests/quote-document.test.ts");
  await server.ssrLoadModule("/tests/quote-timeline.test.ts");
} finally {
  await server.close();
}
