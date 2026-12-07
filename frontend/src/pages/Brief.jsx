import { useEffect, useRef, useState } from 'react';
import { del, get, put } from '../api';
import Markdown from '../components/Markdown';
import { extractPdfText, PdfTextError } from '../pdfText';

const MAX_CHARS = 300000;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/**
 * Documento base del proyecto: el enunciado del cliente. La IA lo recibe en
 * todas las etapas, en la revisión de consistencia y en los documentos
 * finales. Se sube un .md/.txt (se lee tal cual) o un .pdf (se extrae el
 * texto en el navegador). Dueño y editores lo cambian; los lectores solo lo ven.
 */
export default function Brief({ project, onChange }) {
  const [brief, setBrief] = useState(undefined);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState('');
  const input = useRef(null);
  const canEdit = project.myRole === 'OWNER' || project.myRole === 'EDITOR';

  useEffect(() => {
    get(`/projects/${project.id}/brief`)
      .then((r) => setBrief(r.brief))
      .catch((err) => setError(err.message));
  }, [project.id]);

  const readFile = async (file) => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') {
      const text = await extractPdfText(file, (n, total) => setBusy(`Leyendo el PDF… página ${n} de ${total}`));
      return { text, fromPdf: true };
    }
    if (ext === 'md' || ext === 'markdown' || ext === 'txt') {
      if (file.size > MAX_TEXT_BYTES) throw new PdfTextError('El archivo pesa más de 2 MB.');
      return { text: await file.text(), fromPdf: false };
    }
    throw new PdfTextError('Formato no admitido. Sube un archivo .md, .txt o .pdf.');
  };

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setOk('');
    if (brief && !window.confirm(`¿Reemplazar "${brief.name}" por "${file.name}"?`)) return;
    setBusy('Leyendo el archivo…');
    try {
      const { text, fromPdf } = await readFile(file);
      if (!text.trim()) throw new PdfTextError('El archivo está vacío.');
      if (text.length > MAX_CHARS) throw new PdfTextError(`El documento es muy largo (${text.length.toLocaleString('es-CL')} caracteres; máximo ${MAX_CHARS.toLocaleString('es-CL')}).`);
      setBusy('Guardando…');
      const r = await put(`/projects/${project.id}/brief`, { name: file.name, content: text });
      setBrief(r.brief);
      setOk(
        fromPdf
          ? 'Documento guardado. Se extrajo el texto del PDF: las tablas pierden su formato; si tienes la versión .md, es preferible.'
          : 'Documento guardado. La IA lo usará en todas las etapas.'
      );
      onChange();
    } catch (err) {
      setError(err instanceof PdfTextError ? err.message : err.message || 'No se pudo subir el archivo');
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm(`¿Quitar el documento base "${brief.name}"? La IA dejará de usarlo.`)) return;
    setError('');
    setOk('');
    try {
      await del(`/projects/${project.id}/brief`);
      setBrief(null);
      onChange();
    } catch (err) {
      setError(err.message);
    }
  };

  const isMarkdown = brief && !/\.pdf$/i.test(brief.name || '');

  return (
    <section className="brief">
      <h2>Documento base</h2>
      <p className="muted">
        El enunciado o especificación del cliente. La IA lo lee en todas las etapas, en la revisión final y al generar los documentos, para no volver a
        preguntar lo que ya está definido. Formatos: <strong>.md</strong>, <strong>.txt</strong> o <strong>.pdf</strong>.
      </p>

      {canEdit && (
        <div className="brief-actions">
          <input ref={input} type="file" accept=".md,.markdown,.txt,.pdf,text/markdown,text/plain,application/pdf" onChange={upload} hidden />
          <button className="btn primary" onClick={() => input.current?.click()} disabled={!!busy}>
            {brief ? 'Reemplazar archivo' : 'Subir archivo'}
          </button>
          {brief && <button className="btn ghost" onClick={remove} disabled={!!busy}>Quitar</button>}
          {busy && <span className="muted small" role="status">{busy}</span>}
        </div>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      {ok && <p className="notice ok">{ok}</p>}

      {brief === undefined && !error && <p className="muted">Cargando…</p>}
      {brief === null && <p className="notice">Este proyecto todavía no tiene documento base.{!canEdit && ' Solo el dueño o un editor pueden subirlo.'}</p>}
      {brief && (
        <div className="docs brief-doc">
          <p className="small muted brief-meta">
            <strong>{brief.name}</strong> · {brief.content.length.toLocaleString('es-CL')} caracteres
          </p>
          {isMarkdown ? <Markdown>{brief.content}</Markdown> : <pre className="brief-text">{brief.content}</pre>}
        </div>
      )}
    </section>
  );
}
