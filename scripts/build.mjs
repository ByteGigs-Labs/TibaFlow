/**
 * Builds a single self-contained dist/index.html (no network requests, works from file://),
 * locked down with a hash-based Content-Security-Policy.
 *   node scripts/build.mjs           build
 *   node scripts/build.mjs --serve   build + serve on http://localhost:5173
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = `${root}dist/index.html`;

const sha256 = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

async function bundle() {
  const { outputFiles } = await build({
    entryPoints: [`${root}src/ui/main.js`],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    write: false,
    legalComments: 'none',
  });
  // Escape any closing script tags so bundled strings can't terminate the inline block.
  const script = outputFiles[0].text.replaceAll('</script', '<\\/script');
  const style = (await readFile(`${root}src/ui/styles.css`, 'utf8')).replace(/\s*\n\s*/g, '\n');
  const csp = [
    "default-src 'none'",
    `script-src ${sha256(script)}`,
    `style-src ${sha256(style)}`,
    "img-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  const template = await readFile(`${root}src/ui/index.html`, 'utf8');
  const html = template
    .replace('<!--CSP-->', () => `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
    .replace('<!--STYLE-->', () => `<style>${style}</style>`)
    .replace('<!--SCRIPT-->', () => `<script>${script}</script>`);

  await mkdir(`${root}dist`, { recursive: true });
  await writeFile(out, html);
  console.log(`Built dist/index.html (${(html.length / 1024).toFixed(1)} KB)`);
  return html;
}

const html = await bundle();

if (process.argv.includes('--serve')) {
  const port = Number(process.env.PORT ?? 5173);
  createServer((_, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(html);
  }).listen(port, () => console.log(`TibaFlow running at http://localhost:${port}`));
}
