export default function AuthShell({ title, lead, children, footer }) {
  return (
    <main className="auth">
      <section className="auth-intro" aria-hidden="true">
        <div className="brand brand-lg">
          <span className="brand-mark">▲</span> Ideator
        </div>
        <p className="auth-pitch">De una idea a medio formar a un documento que cualquier equipo pueda construir.</p>
        <ol className="auth-track">
          {['Problema', 'MVP', 'Datos', 'API', 'Pantallas', 'Arquitectura'].map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>
      <section className="auth-card">
        <h1>{title}</h1>
        {lead && <p className="muted">{lead}</p>}
        {children}
        {footer && <div className="auth-footer">{footer}</div>}
      </section>
    </main>
  );
}
