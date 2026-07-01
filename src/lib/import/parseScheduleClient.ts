'use client';

// Browser-side PDF parsing. Runs entirely on the user's machine (no upload, so
// no serverless body-size limit) and hands the extracted text fragments to the
// shared scheduleFromPages() core. pdfjs is dynamically imported so it is
// code-split out of the main bundle.

import { scheduleFromPages, type Frag, type ParsedSchedule } from './parseSchedule';

export async function parseScheduleFile(file: File, responsibleCode = 'GDIS'): Promise<ParsedSchedule> {
  const pdfjs = await import('pdfjs-dist');
  // Worker is served as a static asset from /public (copied from pdfjs-dist,
  // version-matched). Avoids webpack ESM-worker bundling issues.
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true }).promise;

  const pages: Frag[][] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const frags: Frag[] = [];
    for (const it of content.items) {
      const item = it as { str?: string; transform?: number[] };
      const s = (item.str || '').trim();
      if (s && item.transform) frags.push({ x: item.transform[4], y: item.transform[5], s });
    }
    pages.push(frags);
  }
  return scheduleFromPages(pages, responsibleCode);
}
