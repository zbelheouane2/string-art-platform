/**
 * PDF vectoriels à l'échelle 1:1 depuis les SVG de scripts/coins-adhesifs.py :
 * coins-adhesifs-A3.pdf et coins-adhesifs-A4.pdf, une page par coin (A, B, C, D).
 * Usage : node scripts/coins-adhesifs-pdf.cjs DOSSIER
 */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const FORMATS = { A3: [297, 420], A4: [210, 297] };

(async () => {
  const dir = process.argv[2];
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [fmt, [w, h]] of Object.entries(FORMATS)) {
    const pages = ["A", "B", "C", "D"]
      .map((s) => fs.readFileSync(path.join(dir, `coins-${fmt}-page-${s}.svg`), "utf-8"))
      .map((svg) => `<div class="page">${svg}</div>`)
      .join("");
    await p.setContent(
      `<!doctype html><html><head><style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;padding:0}` +
        `.page{width:${w}mm;height:${h}mm;overflow:hidden;break-after:page}.page:last-child{break-after:auto}svg{display:block}</style></head><body>${pages}</body></html>`,
    );
    await p.pdf({ path: path.join(dir, `coins-adhesifs-${fmt}.pdf`), width: `${w}mm`, height: `${h}mm`, printBackground: true });
  }
  await b.close();
  console.log("pdf ok");
})();
