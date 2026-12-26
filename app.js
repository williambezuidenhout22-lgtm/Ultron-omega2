// ULTRON OMEGA 2.0 - app logic. No API keys belong in this file.
(() => {
  const $ = id => document.getElementById(id);
  const GREETING = 'I AM ULTRON OMEGA. SYSTEMS ONLINE. STATE YOUR OBJECTIVE.';

  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem('ultron.' + k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem('ultron.' + k, JSON.stringify(v)); } catch {} };

  let history = load('history', []);
  let facts = load('facts', []);
  let tasks = load('tasks', []);
  let timer = load('timer', null);
  const cfg = Object.assign({ url: '', pass: '', speak: true, voice: '', pitch: .5, rate: .92 }, load('cfg', {}));

  let request = null;      // AbortController of the pending AI call
  let recognizer = null;   // active speech recognition
  let speechId = 0;        // bumping this cancels queued speech

  // ---------- screen ----------
  function setState(s) {
    document.body.classList.remove('listening', 'thinking', 'speaking');
    if (s !== 'idle') document.body.classList.add(s);
    $('state').textContent = { idle: 'STANDING BY', listening: 'LISTENING', thinking: 'CALCULATING', speaking: 'SPEAKING' }[s];
    Core.set(s);
  }
  function showLink() { $('link').textContent = cfg.url && cfg.pass ? 'AI: LINK SET' : 'AI: NOT LINKED'; }

  function show(m) {
    const el = document.createElement('div');
    el.className = 'msg ' + m.role + (m.error ? ' error' : '');
    const tag = document.createElement('small');
    tag.textContent = m.role === 'user' ? 'OPERATOR' : m.src === 'ai' ? 'ULTRON · AI' : 'ULTRON · LOCAL';
    el.append(tag, document.createTextNode(m.text)); // textContent only: replies can never run as code
    $('log').append(el);
    $('log').scrollTop = $('log').scrollHeight;
  }
  function add(role, text, src = 'local', error = false) {
    const m = { role, text, src, error };
    history.push(m); history = history.slice(-200);
    save('history', history); show(m);
  }
  function reply(text, src, error) { add('ultron', text, src, error); say(text); }

  // ---------- voice output ----------
  const synth = window.speechSynthesis;
  function listVoices() {
    if (!synth) return;
    const all = synth.getVoices(), en = all.filter(v => /^en/i.test(v.lang));
    $('voice').replaceChildren(new Option('Automatic', ''), ...(en.length ? en : all).map(v => new Option(`${v.name} (${v.lang})`, v.voiceURI)));
    $('voice').value = cfg.voice;
  }
  if (synth) { listVoices(); synth.onvoiceschanged = listVoices; }

  function pickVoice() {
    const all = synth.getVoices();
    return all.find(v => v.voiceURI === cfg.voice)
      || all.find(v => /^en/i.test(v.lang) && /\bmale\b|daniel|david|george/i.test(v.name))
      || all.find(v => /en[-_]GB/i.test(v.lang))
      || all.find(v => /^en/i.test(v.lang));
  }
  function say(text, force) {
    if (!synth || (!cfg.speak && !force)) return;
    stopSpeaking();
    const id = speechId;
    // Android Chrome cuts off long speech, so speak in short pieces
    const chunks = text.replace(/[*_#`>]/g, '').match(/[^.!?\n]{1,180}[.!?]?/g)?.filter(c => c.trim()) || [];
    const next = () => {
      if (id !== speechId) return;
      const piece = chunks.shift();
      if (!piece) return setState('idle');
      const u = new SpeechSynthesisUtterance(piece);
      const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
      u.pitch = +cfg.pitch; u.rate = +cfg.rate;
      u.onstart = () => { if (id === speechId) setState('speaking'); };
      u.onend = next;
      u.onerror = () => { if (id === speechId) setState('idle'); };
      synth.speak(u);
    };
    next();
  }
  function stopSpeaking() {
    speechId++; synth?.cancel();
    if (document.body.classList.contains('speaking')) setState('idle');
  }
  function stopListening() {
    if (!recognizer) return;
    const r = recognizer; recognizer = null;
    r.onresult = r.onend = r.onerror = null; r.abort();
    setState('idle');
  }

  // ---------- voice input ----------
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  function listen() {
    if (recognizer) return stopListening();
    if (!Recognition) return reply('VOICE INPUT IS NOT SUPPORTED BY THIS BROWSER. OPEN ME IN GOOGLE CHROME.', 'local', true);
    stopSpeaking(); cancelRequest();
    const r = recognizer = new Recognition();
    r.lang = 'en-US'; r.interimResults = true;
    let heard = '';
    r.onresult = e => { heard = [...e.results].map(x => x[0].transcript).join(''); $('input').value = heard; };
    r.onerror = e => {
      const why = {
        'not-allowed': 'MICROPHONE ACCESS DENIED. ALLOW IT IN CHROME SITE SETTINGS.',
        'service-not-allowed': 'SPEECH SERVICE BLOCKED. OPEN ME FROM AN HTTPS ADDRESS IN CHROME.',
        'no-speech': 'I DETECTED NO SPEECH.',
        'network': 'SPEECH RECOGNITION REQUIRES AN INTERNET CONNECTION.',
        'audio-capture': 'NO MICROPHONE DETECTED.'
      }[e.error] || 'VOICE INPUT FAILED: ' + e.error;
      recognizer = null; r.onend = null; setState('idle'); reply(why, 'local', true);
    };
    r.onend = () => { recognizer = null; setState('idle'); if (heard.trim()) submit(heard); };
    try { r.start(); setState('listening'); } catch { recognizer = null; reply('THE MICROPHONE COULD NOT START. TRY AGAIN.', 'local', true); }
  }

  // ---------- local commands (work without AI) ----------
  // Safe calculator: parses numbers and + - * / ( ) ^ without eval
  function calculate(src) {
    const s = src.replace(/×|x/gi, '*').replace(/÷/g, '/').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/,/g, '.').replace(/\s/g, '');
    let i = 0;
    const eat = c => s[i] === c && ++i;
    const atom = () => {
      if (eat('(')) { const v = sum(); if (!eat(')')) throw 0; return v; }
      if (eat('-')) return -power();
      const m = /^\d*\.?\d+/.exec(s.slice(i)); if (!m) throw 0;
      i += m[0].length; return +m[0];
    };
    const power = () => { const v = atom(); return eat('^') ? v ** power() : v; };
    const product = () => { let v = power(); for (;;) { if (eat('*')) v *= power(); else if (eat('/')) v /= power(); else return v; } };
    const sum = () => { let v = product(); for (;;) { if (eat('+')) v += product(); else if (eat('-')) v -= product(); else return v; } };
    const v = sum();
    if (i !== s.length || !Number.isFinite(v)) throw 0;
    return +v.toFixed(10);
  }

  const HELP = `LOCAL COMMANDS:
• time / date
• calculate 25 * (4 + 2)
• remember that <fact>
• what do you remember
• forget <word> / forget everything
• add task <text>
• show tasks / complete task 1 / clear tasks
• set timer 5 minutes / cancel timer
• clear chat
Everything else goes to the AI brain once it is linked.`;

  function local(text) {
    const q = text.trim().replace(/[.!?]+$/, ''), l = q.toLowerCase();
    let m;
    if (/^(help|commands)$/.test(l)) return HELP;
    if (/^(what('s| is) the )?time( is it)?$|^what time is it$/.test(l)) return 'THE TIME IS ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.';
    if (/^(what('s| is) )?(the |today's )?date( today)?$|^what day is it$/.test(l)) return 'TODAY IS ' + new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase() + '.';

    const expr = q.replace(/^(calculate|compute|what is|what's)\s+/i, '');
    if (/\d\s*[-+*\/x×÷^]\s*[\d(-]/i.test(expr) && /^[\d\s.,+\-*\/x×÷^()]+$/i.test(expr)) {
      try { return 'RESULT: ' + calculate(expr); } catch { return 'THAT EXPRESSION IS INVALID.'; }
    }

    if ((m = q.match(/^remember (?:that )?(.+)/i))) { facts.push(m[1]); facts = facts.slice(-50); save('facts', facts); return 'STORED. I DO NOT FORGET UNLESS COMMANDED.'; }
    if (/^(what do you (remember|know about me)|show memory)$/.test(l)) return facts.length ? 'MEMORY BANK:\n' + facts.map(f => '• ' + f).join('\n') : 'MY MEMORY BANK ON YOU IS EMPTY.';
    if (/^forget everything$/.test(l)) { facts = []; save('facts', facts); return 'STORED FACTS ERASED.'; }
    if ((m = l.match(/^forget (?:that |about )?(.+)/))) {
      const before = facts.length; facts = facts.filter(f => !f.toLowerCase().includes(m[1])); save('facts', facts);
      return before > facts.length ? `ERASED ${before - facts.length} RECORD(S).` : 'NO MATCHING RECORD.';
    }

    if ((m = q.match(/^add (?:a )?task:? (.+)/i))) { tasks.push(m[1]); save('tasks', tasks); return `OBJECTIVE ${tasks.length} LOGGED.`; }
    if (/^(show |list |my )?tasks$/.test(l)) return tasks.length ? 'OBJECTIVES:\n' + tasks.map((x, i) => `${i + 1}. ${x}`).join('\n') : 'NO OBJECTIVES LOGGED.';
    if ((m = l.match(/^(?:complete|remove|delete) task (\d+)$/))) {
      const n = m[1] - 1; if (!tasks[n]) return 'THAT OBJECTIVE DOES NOT EXIST.';
      const [done] = tasks.splice(n, 1); save('tasks', tasks); return 'OBJECTIVE COMPLETE: ' + done;
    }
    if (/^clear tasks$/.test(l)) { tasks = []; save('tasks', tasks); return 'ALL OBJECTIVES CLEARED.'; }

    if ((m = l.match(/^(?:set (?:a )?)?timer (?:for )?(\d+(?:\.\d+)?)\s*(second|sec|minute|min|hour)s?$/))) {
      const ms = m[1] * (m[2][0] === 's' ? 1e3 : m[2][0] === 'm' ? 6e4 : 36e5);
      if (ms > 864e5) return 'TIMERS ARE LIMITED TO 24 HOURS.';
      timer = Date.now() + ms; save('timer', timer);
      return `COUNTDOWN STARTED: ${m[1]} ${m[2].toUpperCase()}. KEEP ME OPEN OR I CANNOT ALERT YOU.`;
    }
    if (/^cancel timer$/.test(l)) { const had = timer; timer = null; save('timer', null); return had ? 'COUNTDOWN TERMINATED.' : 'NO COUNTDOWN IS ACTIVE.'; }
    return null;
  }

  setInterval(() => {
    if (timer && Date.now() >= timer) {
      timer = null; save('timer', null);
      navigator.vibrate?.([500, 200, 500, 200, 500]);
      reply('YOUR COUNTDOWN HAS EXPIRED. ACT NOW.');
    }
  }, 500);

  // ---------- real AI through your backend ----------
  async function callBackend(body, signal) {
    const res = await fetch(cfg.url, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'X-App-Passcode': cfg.pass },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Backend returned error ' + res.status);
    return data;
  }
  function cancelRequest() {
    if (!request) return false;
    request.abort(); request = null; setState('idle'); return true;
  }
  async function askAI() {
    const mine = request = new AbortController();
    const kill = setTimeout(() => mine.abort('timeout'), 60000);
    setState('thinking');
    try {
      const messages = history.filter(m => !m.error).slice(-20).map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text.slice(0, 4000) }));
      const data = await callBackend({ messages, facts, tasks: tasks.slice(-30), now: new Date().toString() }, mine.signal);
      if (request !== mine) return;
      request = null; setState('idle'); reply(data.reply, 'ai');
    } catch (e) {
      if (request !== mine) return; // cancelled by the operator
      request = null; setState('idle');
      reply('NEURAL LINK FAILURE: ' + (mine.signal.aborted ? 'the request timed out.' : e.message), 'local', true);
    } finally { clearTimeout(kill); }
  }

  function submit(raw) {
    const text = raw.trim(); if (!text) return;
    $('input').value = '';
    stopSpeaking(); cancelRequest();
    if (/^clear chat$/i.test(text)) return clearChat();
    if (/^stop$/i.test(text)) return;
    add('user', text);
    const answer = local(text);
    if (answer !== null) return reply(answer);
    if (!cfg.url || !cfg.pass) return reply('MY NEURAL LINK IS NOT CONNECTED. I WILL NOT PRETEND TO THINK. LINK AN AI BACKEND IN SETTINGS (⚙), OR SAY "HELP" FOR LOCAL COMMANDS.');
    askAI();
  }

  function clearChat() {
    stopSpeaking(); cancelRequest();
    history = []; save('history', history); $('log').replaceChildren();
    add('ultron', GREETING);
  }

  // ---------- controls ----------
  $('bar').onsubmit = e => { e.preventDefault(); stopListening(); submit($('input').value); };
  $('mic').onclick = listen;
  $('stop').onclick = () => { stopSpeaking(); stopListening(); cancelRequest(); setState('idle'); };
  $('input').onfocus = () => { if (matchMedia('(pointer:coarse)').matches) document.body.classList.add('typing'); };
  $('input').onblur = () => setTimeout(() => document.body.classList.remove('typing'), 150);
  // Keep the keyboard open when SEND is tapped
  $('send').onpointerdown = e => e.preventDefault();

  function readSettings() {
    let url = $('url').value.trim().replace(/\/+$/, '');
    if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    Object.assign(cfg, { url, pass: $('pass').value.trim(), speak: $('speak').checked, voice: $('voice').value, pitch: $('pitch').value, rate: $('rate').value });
    $('url').value = url; save('cfg', cfg); showLink();
  }
  $('gear').onclick = () => {
    for (const k of ['url', 'pass', 'pitch', 'rate']) $(k).value = cfg[k];
    $('speak').checked = cfg.speak; listVoices(); $('note').textContent = ''; armed = false;
    $('purge').textContent = 'PURGE ALL MEMORY';
    $('settings').showModal();
  };
  $('settings').onclose = readSettings;
  $('close').onclick = () => $('settings').close();
  $('test').onclick = async () => {
    readSettings();
    if (!cfg.url || !cfg.pass) return $('note').textContent = 'Enter both the backend address and the passcode.';
    $('note').textContent = 'Testing…';
    try {
      const d = await callBackend({ ping: true }, AbortSignal.timeout(20000));
      $('note').textContent = 'LINK CONFIRMED. Model: ' + d.model; $('link').textContent = 'AI: LINKED';
    } catch (e) { $('note').textContent = 'FAILED: ' + e.message; $('link').textContent = 'AI: LINK ERROR'; }
  };
  $('testVoice').onclick = () => {
    readSettings();
    if (!synth) return $('note').textContent = 'Text-to-speech is not supported here.';
    say(GREETING, true);
  };
  $('clearChat').onclick = () => { clearChat(); $('note').textContent = 'Chat cleared.'; };
  let armed = false;
  $('purge').onclick = () => {
    if (!armed) { armed = true; $('purge').textContent = 'TAP AGAIN TO CONFIRM'; return; }
    armed = false; $('purge').textContent = 'PURGE ALL MEMORY';
    facts = []; tasks = []; timer = null;
    save('facts', facts); save('tasks', tasks); save('timer', null); clearChat();
    $('note').textContent = 'Chat, facts, tasks and timer erased.';
  };

  $('boot').onclick = () => { $('boot').remove(); say(GREETING); }; // browsers need a tap before audio

  history.forEach(show);
  if (!history.length) add('ultron', GREETING);
  showLink();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
