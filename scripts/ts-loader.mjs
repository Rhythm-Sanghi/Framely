import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks, stripTypeScriptTypes } from 'node:module';

function resolveTsCandidate(specifier, parentURL) {
  if (!specifier.startsWith('.') && !specifier.startsWith('/')) return null;
  const parentPath = parentURL ? fileURLToPath(parentURL) : process.cwd();
  const base = specifier.startsWith('.') ? path.resolve(path.dirname(parentPath), specifier) : specifier;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = resolveTsCandidate(specifier, context.parentURL);
    if (resolved && (resolved.endsWith('.ts') || resolved.endsWith('.tsx'))) {
      return {
        url: pathToFileURL(resolved).href,
        format: 'module',
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.ts') || url.endsWith('.tsx')) {
      const source = fs.readFileSync(fileURLToPath(url), 'utf8');
      const stripped = stripTypeScriptTypes(source, { mode: 'transform' });
      return {
        format: 'module',
        source: stripped,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
