// Exports: metrics CSV (one row per value) and a PDF summary report (jsPDF, loaded on demand from jsDelivr).
import { LIGHT, renderFigure } from './charts.js';
import { prepare } from './analysis.js';
import { plotImage } from './plots.js';

const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
const strip = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

// ---------------------------------------------------------------- CSV
export function metricsRows(res) {
  const a = res.analysis, base = [res.label, res.type, res.created, res.subject?.id || '', res.subject?.age || ''];
  const rows = [];
  for (const v of a.summary) rows.push([...base, 'finding', v.level, '', strip(v.text)]);
  for (const n of a.notes || []) rows.push([...base, 'note', '', '', strip(n)]);
  for (const t of a.tables || []) for (const r of t.rows) for (let j = 1; j < t.cols.length; j++) rows.push([...base, t.title, strip(r[0]), strip(t.cols[j]), strip(r[j])]);
  rows.push([...base, 'quality', 'frame rate', 'fps', Math.round(a.fs || 0)]);
  if (Number.isFinite(a.quality?.validFrac)) rows.push([...base, 'quality', 'valid samples', '%', Math.round(a.quality.validFrac * 100)]);
  if (Number.isFinite(a.quality?.blinkRate)) rows.push([...base, 'quality', 'blink rate', '/min', a.quality.blinkRate.toFixed(1)]);
  return rows;
}
export function metricsCSV(results) {
  const head = ['test', 'type', 'date', 'subject_id', 'age', 'section', 'item', 'measure', 'value'];
  return '﻿' + [head, ...results.flatMap(metricsRows)].map(r => r.map(q).join(',')).join('\n');
}

// ---------------------------------------------------------------- PDF
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Could not load the PDF library (offline?)'));
    document.head.append(s);
  });
}
async function jsPDFCtor() {
  if (!window.jspdf?.jsPDF) await loadScript(JSPDF_URL);
  return window.jspdf.jsPDF;
}
// Standard PDF fonts only cover Latin-1: map the symbols used in the app.
const MAP = { '≈': '~', '≥': '>=', '≤': '<=', '→': '->', '←': '<-', '↔': '<->', '↓': 'v', '✓': '', '✕': 'x', '▲': '!', '−': '-', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '•': '-', '…': '...', '●': 'o', '■': '#', '○': 'o', '◎': 'o', 'θ': 'theta', 'λ': 'lambda', '⚠': '!' };
const latin = (s) => strip(s).replace(/[^\x00-\xff]/g, (c) => MAP[c] ?? '');

export async function exportPDF(results, subject, onProgress = () => {}, brand = {}) {
  const jsPDF = await jsPDFCtor();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const PW = 210, PH = 297, M = 14, CW = PW - 2 * M;
  let y = M;
  const need = (h) => { if (y + h > PH - M) { doc.addPage(); y = M; } };
  const para = (txt, { size = 9, bold = false, color = [25, 25, 25], indent = 0, gap = 1.2 } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
    const lines = doc.splitTextToSize(latin(txt), CW - indent);
    const lh = size * 0.42;
    for (const ln of lines) { need(lh); doc.text(ln, M + indent, y + lh * 0.8); y += lh; }
    y += gap;
  };
  const LV = { good: [0, 138, 23], warning: [168, 111, 0], critical: [220, 60, 61], info: [90, 90, 90] };
  const verdict = (v) => {
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(latin(v.text), CW - 6);
    need(lines.length * 3.8 + 1);
    doc.setFillColor(...(LV[v.level] || LV.info)); doc.circle(M + 1.5, y + 2.2, 1.3, 'F');
    para(v.text, { indent: 5, gap: 0.8 });
  };
  const table = (t) => {
    para(t.title, { size: 9.5, bold: true, gap: 0.6 });
    const cols = t.cols.map(latin), rows = t.rows.map(r => r.map(c => latin(c)));
    doc.setFontSize(7.2);
    const widths = cols.map((c, j) => Math.max(doc.getTextWidth(c) * 0.75, ...rows.map(r => doc.getTextWidth(String(r[j] ?? '')))) + 2.5);
    const tot = widths.reduce((a, b) => a + b, 0);
    const Wf = tot > CW ? widths.map(w => w * CW / tot) : widths;   // shrink to the page width, wrapping cells
    const drawRow = (cells, bold, shade) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(7.2);
      const wrapped = cells.map((c, j) => doc.splitTextToSize(String(c ?? ''), Math.max(4, Wf[j] - 1.5)));
      const hh = Math.max(...wrapped.map(w => w.length)) * 3.0 + 1.4;
      need(hh);
      if (shade) { doc.setFillColor(236, 238, 241); doc.rect(M, y, Wf.reduce((a, b) => a + b, 0), hh, 'F'); }
      let x = M;
      doc.setTextColor(25, 25, 25);
      wrapped.forEach((w, j) => { w.forEach((ln, i) => doc.text(ln, x + 0.8, y + 2.7 + i * 3.0)); x += Wf[j]; });
      doc.setDrawColor(210, 214, 220); doc.line(M, y + hh, M + Wf.reduce((a, b) => a + b, 0), y + hh);
      y += hh;
    };
    drawRow(cols, true, true);
    for (const r of rows) drawRow(r, false, false);
    y += 2;
  };
  const image = async (canvas, maxH = 95) => {
    const ar = canvas.height / canvas.width;
    let w = CW, h = w * ar;
    if (h > maxH) { h = maxH; w = h / ar; }
    need(h + 2);
    doc.addImage(canvas.toDataURL('image/jpeg', 0.88), 'JPEG', M + (CW - w) / 2, y, w, h);
    y += h + 2;
  };

  // ---- branding (logo + heading)
  let logo = null;
  if (brand.logo) {
    try {
      const im = new Image();
      await new Promise((r, j) => { im.onload = r; im.onerror = j; im.src = brand.logo; });
      logo = { src: brand.logo, ar: im.naturalWidth / im.naturalHeight || 2 };
    } catch (e) { console.warn('logo', e); }
  }
  const logoAt = (x, yTop, maxH, maxW) => {
    if (!logo) return 0;
    let h = maxH, w = h * logo.ar;
    if (w > maxW) { w = maxW; h = w / logo.ar; }
    doc.addImage(logo.src, 'PNG', x - w, yTop, w, h);
    return h;
  };
  // ---- cover / summary
  const lh0 = logoAt(PW - M, y, 18, 60);
  if (brand.heading) { doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(92, 97, 104); doc.text(latin(brand.heading), M, y + 4); y += 7; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(25, 25, 25);
  doc.text('WebEye – eye examination summary', M, y + 6); y += 10;
  y = Math.max(y, M + lh0 + 2);
  para(`Subject: ${subject.id || '—'}${subject.age ? ` · age ${subject.age}` : ''} · report generated ${new Date().toLocaleString()} · ${results.length} test(s)`, { size: 9.5 });
  if (subject.notes) para(`Notes: ${subject.notes}`, { size: 9 });
  para('Automated screening from webcam data (approx. 1–2° accuracy, 30–60 fps). Research / educational tool – not a medical device; confirm all findings clinically.', { size: 8.5, color: [168, 111, 0] });
  y += 1;
  para('Overview – latest run of each test', { size: 11.5, bold: true });
  const latest = {};
  for (const r of results) if (!latest[r.type]) latest[r.type] = r;
  for (const r of Object.values(latest)) {
    const bad = r.analysis.summary.filter(v => v.level !== 'good');
    if (!bad.length) verdict({ level: 'good', text: `${r.label}: no abnormality flagged.` });
    else for (const v of bad) verdict({ level: v.level, text: `${r.label}: ${v.text}` });
  }
  // ---- per test
  for (let i = 0; i < results.length; i++) {
    const res = results[i], a = res.analysis;
    onProgress(`PDF: ${i + 1}/${results.length} – ${res.label}`);
    doc.addPage(); y = M;
    para(res.label, { size: 13, bold: true, gap: 0.5 });
    para(`${new Date(res.created).toLocaleString()} · ${res.subject?.id || 'anonymous'} · ${res.noSamples ? 'subjective test' : `${Math.round(a.fs)} fps · ${res.calibrated ? 'calibrated' : 'uncalibrated (approx. degrees)'} · valid ${Math.round((a.quality?.validFrac || 0) * 100)}%`}${res.mode === 'sim' ? ' · SIMULATION' : ''}${res.aborted ? ' · stopped early' : ''}`, { size: 8.5, color: [92, 97, 104] });
    for (const v of a.summary) verdict(v);
    for (const n of a.notes || []) para('- ' + n, { size: 8, color: [70, 70, 70], gap: 0.5 });
    y += 1;
    for (const t of a.tables || []) table(t);
    for (const f of a.figures || []) {
      const c = document.createElement('canvas');
      try { await renderFigure(c, res, f, { pal: LIGHT, width: 1000, dpr: 2 }); para(f.title, { size: 8.5, bold: true, gap: 0.4 }); await image(c, f.kind === 'gaze9' ? 120 : 90); } catch (e) { console.warn(e); }
    }
    if (a.plots?.length) {
      const D = prepare(res);
      for (const p of a.plots.slice(0, 3)) {
        try { para(p.title, { size: 8.5, bold: true, gap: 0.4 }); await image(plotImage(D, p, D.unit, LIGHT, 1000, 300), 60); } catch (e) { console.warn(e); }
      }
    }
    if (a.legend) para(a.legend, { size: 7.5, color: [92, 97, 104] });
  }
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor(120, 120, 120); doc.setFont('helvetica', 'normal');
    doc.text(`${brand.heading ? latin(brand.heading) + ' · ' : ''}WebEye · ${latin(subject.id || 'anonymous')} · page ${p}/${n}`, PW - M, PH - 6, { align: 'right' });
    if (p > 1) logoAt(PW - M, 3.5, 8, 40);
  }
  return doc.output('blob');
}
