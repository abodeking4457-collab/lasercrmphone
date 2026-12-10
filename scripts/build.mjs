import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const require = createRequire(import.meta.url);
const rootDir = process.cwd();

function resolvePackage(pkgName) {
  const searchPaths = [rootDir];
  if (process.env.NODE_PATH) {
    for (const p of process.env.NODE_PATH.split(path.delimiter)) {
      if (p) searchPaths.push(p);
    }
  }
  const resolved = require.resolve(pkgName, { paths: searchPaths });
  return require(resolved);
}

function findTscBin() {
  const isWin = process.platform === 'win32';
  const binName = isWin ? 'tsc.cmd' : 'tsc';
  const candidates = [
    path.join(rootDir, 'node_modules', '.bin', binName),
  ];
  if (process.env.NODE_PATH) {
    for (const p of process.env.NODE_PATH.split(path.delimiter)) {
      if (p) candidates.push(path.join(p, '.bin', binName));
    }
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const targetArg = process.argv[2] || 'web'; // 'web' | 'admin' | 'employee'

// 1. Run TypeScript type check
const tscBin = findTscBin();
if (tscBin) {
  execFileSync(tscBin, ['--noEmit', '-p', path.join(rootDir, 'tsconfig.json')], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

// 2. Bundle src/main.ts -> dist/bundle.js with esbuild
const esbuild = resolvePackage('esbuild');
await esbuild.build({
  entryPoints: [path.join(rootDir, 'src', 'main.ts')],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: path.join(rootDir, 'dist', 'bundle.js'),
  sourcemap: 'inline',
  logLevel: 'info',
});

// 3. Verify target HTML entrypoint exists
const entryMap = {
  web: 'index.html',
  admin: 'admin.html',
  employee: 'employee.html',
};
const htmlFile = entryMap[targetArg] || 'index.html';
if (!fs.existsSync(path.join(rootDir, htmlFile))) {
  console.error(`Missing entrypoint: ${htmlFile}`);
  process.exit(1);
}

console.log(`Build succeeded (${targetArg}) -> dist/bundle.js (${htmlFile})`);
