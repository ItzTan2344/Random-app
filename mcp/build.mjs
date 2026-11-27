import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
await build({ entryPoints: [fileURLToPath(new URL('server.mjs', import.meta.url))], outfile: fileURLToPath(new URL('dist/server.mjs', import.meta.url)), bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node20', banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" } });
