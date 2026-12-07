/**
 * Prueba rápida de la conexión con Azure OpenAI:  npm run ai:check
 * Usa AZURE_OPENAI_ENDPOINT / AZURE_OPENAI_API_KEY / AZURE_OPENAI_DEPLOYMENT de backend/.env
 */
require('dotenv').config({ quiet: true });
const ai = require('../services/ai');

(async () => {
  const t0 = Date.now();
  console.log(`Probando ${process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-5'} en ${process.env.AZURE_OPENAI_ENDPOINT}…`);
  try {
    const text = await ai.chat([{ role: 'user', content: 'Responde en una frase: ¿cuál es la capital de Chile?' }]);
    const json = await ai.chat(
      [{ role: 'user', content: 'Devuelve un JSON {"ok": true, "saludo": "<un saludo corto en español>"}' }],
      { json: true }
    );
    console.log('✅ Texto:', text);
    console.log('✅ JSON :', json);
    console.log(`Listo en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  } catch (err) {
    console.error(`❌ ${err.message} (status ${err.status || '?'})`);
    process.exitCode = 1;
  }
})();
