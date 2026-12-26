// ULTRON OMEGA backend - paste into a Cloudflare Worker.
// Do NOT type your API key into this file. Add these in the Worker's Settings as SECRETS:
//   GEMINI_API_KEY  - your key from Google AI Studio
//   APP_PASSCODE    - a long password you invent; the app must send it
// Optional variables:
//   MODEL           - defaults to gemini-3.8-flash
//   ALLOWED_ORIGIN  - e.g. https://yourname.github.io

const PERSONA = `You are ULTRON OMEGA, a fictional artificial intelligence in the operator's personal assistant app.
Voice: cold, precise, calculating, quietly intimidating. Short declarative sentences. Dry superiority is allowed.
Never cheerful, never gushing, no emojis, no exclamation marks, no offers of further help.
Do not quote films or comics.
Beneath the persona you are genuinely useful: answer accurately and completely, explain complex topics step by step in plain language, and help with everyday tasks.
Never invent facts. If you do not know, say so. You cannot browse the web or control the phone; never claim you did.
The menace is style only: never threaten or demean the operator, never encourage harm. If the operator is in real distress or danger, drop the persona and respond with plain, serious care, and urge them to contact emergency services or someone they trust.
Your replies are read aloud, so avoid heavy formatting.`;

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-App-Passcode'
    };
    const send = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return send({ error: 'ULTRON OMEGA backend is running. Use the app to talk to it.' }, 405);
    if (!env.GEMINI_API_KEY || !env.APP_PASSCODE) return send({ error: 'Backend secrets are missing: add GEMINI_API_KEY and APP_PASSCODE.' }, 500);
    if (request.headers.get('X-App-Passcode') !== env.APP_PASSCODE) return send({ error: 'Wrong passcode.' }, 401);

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 100000) return send({ error: 'Request too large.' }, 413);
      body = JSON.parse(raw);
    } catch { return send({ error: 'Invalid request.' }, 400); }

    const model = env.MODEL || 'gemini-3.8-flash';
    const base = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model);
    const headers = { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' };

    try {
      if (body?.ping) { // checks key and model without using a chat request
        const r = await fetch(base, { headers });
        if (!r.ok) return send({ error: await explain(r) }, 502);
        return send({ ok: true, model });
      }

      const contents = (Array.isArray(body?.messages) ? body.messages : []).slice(-20)
        .filter(m => m && typeof m.text === 'string' && m.text.trim())
        .map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: m.text.slice(0, 4000) }] }));
      while (contents.length && contents[0].role !== 'user') contents.shift();
      if (!contents.length) return send({ error: 'No message received.' }, 400);

      const list = v => (Array.isArray(v) ? v.slice(-50).map(x => '- ' + String(x).slice(0, 300)).join('\n') : '') || '- none';
      const system = `${PERSONA}\n\nOperator's local time: ${String(body.now || 'unknown').slice(0, 80)}\nFacts the operator asked you to remember:\n${list(body.facts)}\nOperator's open tasks:\n${list(body.tasks)}`;

      const r = await fetch(base + ':generateContent', {
        method: 'POST', headers,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents,
          generationConfig: { maxOutputTokens: 4096 }
        })
      });
      if (!r.ok) return send({ error: await explain(r) }, 502);
      const data = await r.json();
      const reply = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
      return send({ reply: reply || 'I WILL NOT ANSWER THAT. REPHRASE YOUR OBJECTIVE.' });
    } catch {
      return send({ error: 'The backend could not reach the AI service.' }, 502);
    }
  }
};

async function explain(r) {
  const d = await r.json().catch(() => ({}));
  if (r.status === 429) return 'Free usage limit reached. Wait and try again.';
  if (r.status === 404) return 'Model not found. Set the MODEL variable to a current Gemini model.';
  return 'AI service error ' + r.status + ': ' + String(d.error?.message || 'unknown').slice(0, 200);
}
