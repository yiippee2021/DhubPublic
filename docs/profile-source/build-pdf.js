// Rebuilds assets/docs/dhub-website-profile.pdf from profile.html.
// Needs Node, playwright (npm i playwright) and poppler-utils (pdfseparate, pdfunite).
// Run from the repository root:  node docs/profile-source/build-pdf.js
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright');
const dir = __dirname;
const out = path.join(dir, '..', '..', 'assets', 'docs', 'dhub-website-profile.pdf');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + path.join(dir, 'profile.html'), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const footer = '<div style="font-size:8px;width:100%;padding:0 15mm;color:#5b6b76;display:flex;justify-content:space-between;font-family:Arial"><span>D-HUB Group &mdash; Website &amp; Digital Services Profile &middot; www.dhubgroup.in</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>';
  await page.pdf({ path: '/tmp/dhub-full.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer });
  await page.pdf({ path: '/tmp/dhub-cover.pdf', format: 'A4', printBackground: true, preferCSSPageSize: true, pageRanges: '1' });
  await browser.close();
  // The cover is printed separately so that the page footer does not appear on it.
  execSync('pdfseparate -f 2 /tmp/dhub-full.pdf /tmp/dhub-pp-%d.pdf');
  const pages = execSync('ls /tmp/dhub-pp-*.pdf').toString().trim().split('\n').sort((a, b) => parseInt(a.match(/-(\d+)\.pdf/)[1]) - parseInt(b.match(/-(\d+)\.pdf/)[1]));
  execSync('pdfunite /tmp/dhub-cover.pdf ' + pages.join(' ') + ' ' + out);
  execSync('rm -f /tmp/dhub-pp-*.pdf /tmp/dhub-full.pdf /tmp/dhub-cover.pdf');
  console.log('written', out);
})();
