/**
 * Extrae el texto de un PDF en el navegador con pdf.js. El backend recibe solo
 * texto: así no hay que subir binarios ni agregar dependencias al servidor.
 * pdf.js se carga con import() dinámico, solo cuando alguien elige un PDF.
 */
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export class PdfTextError extends Error {}

export async function extractPdfText(file, onProgress = () => {}) {
  if (file.size > MAX_PDF_BYTES) throw new PdfTextError('El PDF pesa más de 20 MB.');

  const [pdfjs, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw new PdfTextError('El PDF está protegido con contraseña. Sube una copia sin contraseña o la versión .md.');
    throw new PdfTextError('No se pudo leer el PDF. Puede estar dañado; prueba con la versión .md.');
  }

  try {
    const pages = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      onProgress(n, doc.numPages);
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      let text = '';
      for (const it of items) {
        if (typeof it.str !== 'string') continue;
        text += it.str;
        if (it.hasEOL) text += '\n';
      }
      pages.push(text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    }
    const content = pages.filter(Boolean).join('\n\n');
    // Un PDF escaneado (solo imágenes) no tiene texto que extraer.
    if (content.replace(/\s/g, '').length < 50 * Math.max(1, Math.min(doc.numPages, 5))) {
      throw new PdfTextError('El PDF casi no tiene texto (parece escaneado). Sube la versión .md o un PDF con texto seleccionable.');
    }
    return content;
  } finally {
    doc.destroy();
  }
}
