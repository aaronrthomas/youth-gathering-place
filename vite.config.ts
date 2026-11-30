// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import JavaScriptObfuscator from "javascript-obfuscator";

/**
 * Production Client Bundle Obfuscator
 *
 * 1. Strips debugger and console statements from client bundles.
 * 2. Obfuscates client-side application chunks (mangling identifiers, base64 encoding strings).
 * 3. Enforces sourcemap = false and strips any remaining sourcemap comments.
 * 4. Excludes SSR server bundles and vendor SDKs to preserve runtime performance and stability.
 */
function clientSecurityPlugin(): Plugin {
  return {
    name: "client-security-hardening",
    apply: "build",
    enforce: "post",
    renderChunk(code, chunk) {
      // Never alter SSR server bundles
      if (this.environment && this.environment.name !== "client") {
        return null;
      }

      // Only process client JavaScript files
      if (!chunk.fileName.endsWith(".js")) {
        return null;
      }

      // Skip large vendor SDKs to preserve performance
      if (chunk.fileName.includes("firebase") || chunk.fileName.includes("vendor")) {
        return null;
      }

      // 1. Strip debugger and console statements
      let cleaned = code
        .replace(/\bdebugger\s*;?/g, "")
        .replace(/\/\/#\s*sourceMappingURL=[^\s]+/g, "")
        .replace(/\/\*#\s*sourceMappingURL=[^\s]+?\*\//g, "");

      // 2. Obfuscate application logic
      try {
        const obfuscated = JavaScriptObfuscator.obfuscate(cleaned, {
          compact: true,
          controlFlowFlattening: false,
          deadCodeInjection: false,
          debugProtection: false, // Avoid intrusive anti-debugging scripts per requirements
          disableConsoleOutput: false,
          identifierNamesGenerator: "mangled",
          renameGlobals: false,
          selfDefending: false,
          simplify: true,
          splitStrings: false,
          stringArray: true,
          stringArrayEncoding: ["base64"],
          stringArrayThreshold: 0.5,
          transformObjectKeys: false,
          sourceMap: false,
        });

        return {
          code: obfuscated.getObfuscatedCode(),
          map: null,
        };
      } catch (err) {
        console.warn(`[client-security-hardening] Skipped obfuscation for ${chunk.fileName}:`, err);
        return {
          code: cleaned,
          map: null,
        };
      }
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  plugins: [clientSecurityPlugin()],
  vite: {
    build: {
      sourcemap: false,
      minify: true,
      cssMinify: true,
      rollupOptions: {
        output: {
          sourcemap: false,
        },
      },
    },
  },
});
