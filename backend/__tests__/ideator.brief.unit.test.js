// El documento base llega a la IA en las etapas, la consistencia y los documentos finales.
const engine = require('../ideator/engine');
const consistency = require('../ideator/consistency');
const documents = require('../ideator/documents');
const { STAGES } = require('../ideator/stages');

const stage = STAGES[0];
const base = { name: 'Salud Familiar', description: 'App de salud' };
const withBrief = { ...base, brief: 'Carolina cuida a su padre Jorge. CU01 Crear una cuenta.', briefName: 'caso.md' };
const args = (project) => ({ project, stage, data: {}, checklist: [], ctx: {}, history: [] });
const allText = (msgs) => msgs.map((m) => m.content).join('\n');

describe('Documento base en los prompts', () => {
  test('sin documento base, el prompt no lo menciona', () => {
    expect(allText(engine.buildChatMessages(args(base)))).not.toContain('DOCUMENTO BASE');
    expect(engine.briefBlock(base)).toBe('');
  });

  test('el chat y la propuesta de cada etapa incluyen el documento completo', () => {
    for (const build of [engine.buildChatMessages, engine.buildGenerateMessages]) {
      const system = build(args(withBrief))[0];
      expect(system.role).toBe('system');
      expect(system.content).toContain('DOCUMENTO BASE DEL CLIENTE ("caso.md")');
      expect(system.content).toContain(withBrief.brief);
    }
  });

  test('la revisión de consistencia y los documentos finales también lo reciben', () => {
    expect(allText(consistency.buildConsistencyMessages(withBrief, {}))).toContain(withBrief.brief);
    expect(allText(documents.buildDocumentMessages('SPECIFICATION', withBrief, {}))).toContain(withBrief.brief);
    expect(allText(consistency.buildConsistencyMessages(base, {}))).not.toContain('DOCUMENTO BASE');
  });
});
