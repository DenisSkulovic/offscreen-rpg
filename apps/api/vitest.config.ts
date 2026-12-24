import server from '@offscreen/config/vitest/server';
import ts from 'typescript';
import { mergeConfig, type Plugin } from 'vitest/config';

/**
 * NestJS injects by the constructor types that `emitDecoratorMetadata` writes into the code, and
 * the transformer of this Vite writes none. The compiler that builds the API compiles its tests too.
 */
const compiled: Plugin = {
  name: 'offscreen:typescript-metadata',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.ts') || id.includes('/node_modules/')) {
      return null;
    }
    const { outputText, sourceMapText } = ts.transpileModule(code, {
      fileName: id,
      compilerOptions: {
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        sourceMap: true,
      },
    });
    return { code: outputText, map: sourceMapText ?? null };
  },
};

export default mergeConfig(server, {
  plugins: [compiled],
  esbuild: false,
  test: {
    // Built code is loaded by Node itself, as where the application runs: the hook that puts trace
    // ids into log records does not see a module that Vite has resolved.
    server: { deps: { external: [/\/dist\/src\//] } },
    // Better Auth skips its origin checks when it sees a test environment (API-11), and Vitest
    // declares one. Empty, both variables say nothing, as where the application runs.
    env: { NODE_ENV: '', TEST: '' },
  },
});
