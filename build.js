import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
const read = (p) => readFileSync(p, 'utf8')
const mapDir = 'node_modules/pdfjs-dist/cmaps/'
const cmaps = Object.fromEntries(
  readdirSync(mapDir)
    .filter((n) => n.includes('GB') && n.endsWith('.bcmap'))
    .map((n) => [n.slice(0, -6), readFileSync(mapDir + n).toString('base64')]),
)
const js = (
  await build({
    entryPoints: ['src/app.js'],
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
    define: { 'import.meta.url': '"file:///pdfjs/"', __GB_MAPS__: JSON.stringify(cmaps) },
  })
).outputFiles[0].text
const excel = read('node_modules/exceljs/dist/exceljs.min.js').replace(/\/\/# sourceMappingURL=.*$/m, '')
const licenses = ['lucide', 'exceljs', 'pdfjs-dist', 'pdfjs-dist/cmaps']
  .map((k) => k + '\n' + read('node_modules/' + k + '/LICENSE'))
  .join('\n')
const zipLicense = read('node_modules/jszip/LICENSE.markdown')
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/EasyFinancial.html',
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>简财报 · 离线财务报表</title><style>${read('src/style.css')}</style></head>
<body><div id="app"></div><dialog></dialog><div id="toast" role="status"></div><div id="print"></div>
<noscript>请使用支持 JavaScript 的现代浏览器打开。</noscript>
<!--${(licenses + '\n' + zipLicense).replaceAll('--', '—')}-->
<script>${excel.replace(/<\/script/gi, '<\\/script')}</script><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`,
)
