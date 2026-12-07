import { useMemo, useState } from 'react';

const toMarkdown = (api) =>
  api.endpoints
    .map((e) => {
      const params = (title, list) => (list.length ? `**${title}:** ${list.map((p) => `\`${p.name}\` (${p.type}${p.required ? ', obligatorio' : ''})${p.validation ? ` — ${p.validation}` : ''}`).join('; ')}` : '');
      return [
        `### ${e.method} ${api.baseUrl}${e.path}`,
        e.summary,
        `Auth: ${e.requiresAuth ? 'sí' : 'no'}${e.roles.length ? ` · Roles: ${e.roles.join(', ')}` : ''}${e.requiresMembership ? ' · Requiere membresía' : ''}${e.authorization ? ` · ${e.authorization}` : ''}`,
        params('Ruta', e.params.path),
        params('Query', e.params.query),
        params('Headers', e.params.headers),
        params('Body', e.params.body),
        e.responses.map((r) => `- ${r.status}: ${r.description}`).join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n');
    })
    .join('\n\n');

/**
 * Documentación de la API (Sprint 7): solo lectura, navegable por endpoint,
 * copiable y exportable. Se edita conversando con la IA o regenerando.
 */
export default function ApiViewer({ data }) {
  const endpoints = data.endpoints || [];
  const [sel, setSel] = useState(endpoints[0]?.id);
  const [copied, setCopied] = useState(false);
  const groups = useMemo(() => {
    const g = {};
    endpoints.forEach((e) => (g[e.entity || 'general'] ||= []).push(e));
    return g;
  }, [endpoints]);
  const ep = endpoints.find((e) => e.id === sel) || endpoints[0];

  if (!endpoints.length) return <p className="empty">Todavía no hay endpoints. Usa "Generar propuesta" para crearlos desde el modelo de datos aprobado.</p>;

  const copy = async () => {
    await navigator.clipboard.writeText(toMarkdown(data));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'api-spec.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const Params = ({ title, list }) =>
    list.length ? (
      <>
        <h5>{title}</h5>
        <table className="table">
          <tbody>
            {list.map((p) => (
              <tr key={p.name}>
                <td><code>{p.name}</code></td>
                <td>{p.type}</td>
                <td>{p.required ? 'obligatorio' : 'opcional'}</td>
                <td className="small">{[p.description, p.validation].filter(Boolean).join(' — ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    ) : null;

  return (
    <div className="stack">
      <div className="row between">
        <p className="small muted">Base: <code>{data.baseUrl}</code> · Autenticación: {data.auth?.scheme || 'sin definir'}</p>
        <div className="row">
          <button className="btn tiny" onClick={copy}>{copied ? 'Copiado' : 'Copiar como Markdown'}</button>
          <button className="btn tiny" onClick={exportJson}>Exportar JSON</button>
        </div>
      </div>
      <div className="api">
        <nav className="api-index" aria-label="Endpoints">
          {Object.entries(groups).map(([g, list]) => (
            <div key={g}>
              <div className="api-group">{g}</div>
              {list.map((e) => (
                <button key={e.id} className={`api-link ${ep?.id === e.id ? 'on' : ''}`} onClick={() => setSel(e.id)}>
                  <span className={`method m-${e.method}`}>{e.method}</span> <span className="api-path">{e.path}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        {ep && (
          <article className="api-detail">
            <h4><span className={`method m-${ep.method}`}>{ep.method}</span> <code>{data.baseUrl}{ep.path}</code></h4>
            <p>{ep.summary}</p>
            <ul className="auth-facts">
              <li><strong>Autenticación:</strong> {ep.requiresAuth ? 'requiere sesión (si no → 401)' : 'pública'}</li>
              {(ep.roles.length > 0 || ep.requiresMembership || ep.authorization) && (
                <li>
                  <strong>Autorización:</strong> {[ep.roles.length && `roles ${ep.roles.join(', ')}`, ep.requiresMembership && 'membresía del recurso', ep.authorization].filter(Boolean).join('; ')} (si no → 403)
                </li>
              )}
            </ul>
            <Params title="Parámetros de ruta" list={ep.params.path} />
            <Params title="Query" list={ep.params.query} />
            <Params title="Headers" list={ep.params.headers} />
            <Params title="Body" list={ep.params.body} />
            <h5>Respuestas</h5>
            <ul className="codes">
              {ep.responses.map((r) => (
                <li key={r.status}><span className={`code c${String(r.status)[0]}`}>{r.status}</span> {r.description}</li>
              ))}
            </ul>
          </article>
        )}
      </div>
    </div>
  );
}
