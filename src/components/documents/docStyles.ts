// Стили PDF-шаблонов (DESIGN §7). Один и тот же CSS используется в предпросмотре,
// при печати из браузера и (в проде) в Headless Chromium-сервисе генерации.
/** Шрифты лежат в самой программе (public/fonts): документ не зависит от интернета и чужих серверов. */
export const docFontsHref = (base: string) => `${base.replace(/\/$/, '')}/fonts/fonts.css?v=1`;

export const DOC_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:#1D2B2D;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:'Golos Text','Segoe UI',Arial,sans-serif}
.mono{font-variant-numeric:tabular-nums}
.avoid{break-inside:avoid;page-break-inside:avoid}

/* ---------- A4: фирменный бланк клиники ---------- */
/* clone — поля сверху и снизу повторяются на каждом листе, если документ длиннее одного */
.a4{width:210mm;min-height:297mm;padding:12mm 16mm;font-size:10pt;line-height:1.42;position:relative;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.a4+.a4{break-before:page;page-break-before:always}
.a4__clinic{display:flex;align-items:center;gap:4mm;margin:-7mm -11mm 6mm;padding:0 6mm 0 7mm;height:29mm;background:#0F3437;color:#fff;border-bottom:1mm solid #4F8580}
.a4__clinic>img{height:20mm;width:auto;flex:none}
.a4__brand{flex:1;min-width:0}
.a4__clinic-name{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-weight:400;font-size:18pt;letter-spacing:.04em;line-height:1.1}
.a4__clinic-name b{font-weight:700}
.a4__clinic-sub{margin-top:1.2mm;font:500 7pt/1.3 Montserrat,'Segoe UI',Arial,sans-serif;letter-spacing:.14em;color:#B5D2CE;white-space:nowrap}
.a4__clinic-meta{flex:none;text-align:right;font-size:8pt;line-height:1.5;color:#DCE9E7}
.a4__check{flex:none;text-align:center}
.a4__check .qr{display:inline-block;background:#fff;padding:1.2mm;line-height:0}
.a4__check .qr-cap{margin-top:.6mm;font-size:6.5pt;line-height:1.2;color:#DCE9E7}
.a4__code{text-align:right;font-size:9pt;font-variant-numeric:tabular-nums}
.a4__title{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-weight:600;font-size:15pt;line-height:1.25;color:#0F3437;margin:0 0 4mm}
.a4__passport{display:grid;grid-template-columns:repeat(12,1fr);gap:2mm 4mm;background:#EEF3F2;padding:3.5mm 4.5mm;margin-bottom:5mm}
.a4__passport > div{grid-column:span 4}
.a4__passport > .w8{grid-column:span 8}
.a4__k{display:block;font-size:8pt;color:#5E6A6C}
.a4 h2{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-size:10.5pt;font-weight:600;color:#0F3437;padding-bottom:1.2mm;border-bottom:.5pt solid #B8C6C4;margin:5mm 0 2.2mm;break-after:avoid}
.a4 h2::before{content:'';display:inline-block;width:2mm;height:2mm;margin-right:2mm;border-radius:50%;background:#4F8580;vertical-align:.3mm}
.a4 p{margin-bottom:1.5mm}
.a4 .lbl{font-weight:600}
.a4__status{display:grid;grid-template-columns:1fr 54mm;gap:6mm}
.a4__map{display:flex;flex-wrap:wrap;gap:2mm;color:#0F3437}
.a4__map svg{width:25mm;height:auto}
.a4__map svg.is-wide{width:53mm}
.a4__photos{display:flex;gap:2mm;flex-wrap:wrap;margin-top:3mm}
.a4__photo{width:26mm;break-inside:avoid}
.a4__photo img{width:26mm;height:26mm;object-fit:cover;display:block;border:.5pt solid #D9E2E1;background:#242524}
.a4__photo span{font-size:8pt;color:#5E6A6C}
.a4__dx{font-size:11pt}
.a4 table{width:100%;border-collapse:collapse;font-size:9pt;margin-top:1mm}
.a4 table+table{margin-top:3mm}
.a4 th{text-align:left;font-weight:600;color:#fff;background:#0F3437;padding:1.4mm 2.2mm}
.a4 td{border-bottom:.5pt solid #D9E2E1;padding:1.6mm 2.2mm;vertical-align:top}
.a4 tbody tr:nth-child(even) td{background:#F5F8F8}
.a4 td.c,.a4 th.c{text-align:center;width:16mm;padding-left:1mm;padding-right:1mm;white-space:nowrap}
.a4__foot{display:grid;grid-template-columns:1fr auto;gap:12mm;align-items:end;margin-top:9mm;padding-top:4mm}
.a4__sign{border-bottom:.5pt solid #1D2B2D;height:12mm;margin-bottom:1.5mm;max-width:95mm}
.qr{display:block}
.qr-cap{font-size:7pt;color:#5E6A6C;text-align:center;margin-top:1mm}
.rx-blank{border:.75pt solid #0F3437;border-top:2mm solid #0F3437;padding:5mm 6mm 6mm;width:148mm;margin:0 auto 8mm}
.rx-blank h3{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-weight:600;font-size:12pt;color:#0F3437;text-align:center;margin-bottom:4mm}
.rx-blank .row{display:flex;gap:3mm;border-bottom:.5pt solid #C9D5D3;padding:1.6mm 0;min-height:7mm}
.rx-blank .row .k{width:38mm;flex:none;color:#5E6A6C;font-size:9pt}
.rx-blank .rp{margin:4mm 0;font-size:11pt;line-height:1.6}
.rx-blank__top{display:flex;justify-content:space-between;gap:8mm;margin-bottom:4mm;font-size:8pt;line-height:1.5;color:#3F4E51}
.rx-blank__top>div+div{flex:none;text-align:right}
.rx-blank__top strong{color:#0F3437}
.rx-blank__sign{display:flex;justify-content:space-between;gap:8mm;margin-top:13mm;padding-top:1.5mm;border-top:.5pt solid #1D2B2D;font-size:9pt;color:#5E6A6C}

/* ---------- Mobile (390pt) ---------- */
.mob{width:390pt;padding:16pt;font-size:14.5pt;line-height:1.5;color:#1D2B2D}
.mob__head{padding-bottom:12pt;border-bottom:1pt solid #C9D5D3;margin-bottom:14pt}
.mob__clinic{font-size:11pt;color:#5E6A6C;display:flex;justify-content:space-between}
.mob__title{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-weight:600;font-size:20pt;color:#0F3437;line-height:1.2;margin:8pt 0 2pt}
.mob__who{font-size:12pt;color:#5E6A6C}
.mob__dx{border:1.5pt solid #0F3437;padding:12pt 14pt;margin-bottom:16pt}
.mob__dx-k{font-size:11pt;color:#5E6A6C;}
.mob__dx-name{font-family:Montserrat,'Segoe UI',Arial,sans-serif;font-weight:600;font-size:18pt;color:#0F3437;line-height:1.25;margin:2pt 0 6pt}
.mob h2{font-size:15pt;font-weight:600;color:#0F3437;padding-bottom:4pt;border-bottom:1pt solid #C9D5D3;margin:18pt 0 10pt}
.mob__slot{border-left:2.5pt solid #0F3437;padding:2pt 0 2pt 12pt;margin-bottom:14pt}
.mob__slot-name{font-size:13pt;font-weight:600;color:#0F3437}
.mob__step{display:grid;grid-template-columns:22pt 1fr;gap:8pt;padding:7pt 0;border-bottom:.75pt solid #E1E9E8}
.mob__step:last-child{border-bottom:0}
.mob__step svg{width:20pt;height:20pt;color:#0F3437;margin-top:2pt}
.mob__step-title{font-weight:600;font-size:14.5pt}
.mob__step-title .dose{font-size:16pt}
.mob__step-detail{font-size:13.5pt;color:#3F4E51}
.mob__rule{border:1pt solid #0F3437;padding:12pt 14pt;margin-bottom:10pt}
.mob__rule p+p{margin-top:6pt}
.mob__list li{margin:0 0 6pt 18pt}
.mob__btn{display:block;text-align:center;text-decoration:none;font-weight:600;font-size:15pt;color:#fff;background:#0F3437;padding:12pt;margin:10pt 0}
.mob__foot a{color:#0F3437}
.mob__foot{margin-top:16pt;padding-top:10pt;border-top:1pt solid #C9D5D3;font-size:11.5pt;color:#5E6A6C}
.mob__map{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:center;gap:12pt;color:#0F3437;margin:6pt 0}
.mob__map svg{width:110pt;height:auto}
.mob__map svg.is-wide{width:300pt}
.mob__legend li{list-style:none;margin-bottom:4pt}

@media print{
  @page{margin:0}
  .a4{min-height:auto}
}
`;
