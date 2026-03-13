// VocabDaily — Daily Vocabulary Learning App
// Single-file React app. Serve with any HTTP server, e.g.:
//   python3 -m http.server 8080   OR   npx serve .

const { useState, useEffect, useMemo } = React;

// ─── Date Helpers ──────────────────────────────────────────────────────────

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function yesterdayStr() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function prevDay(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ─── Auth / Storage ────────────────────────────────────────────────────────

const USERS_KEY   = 'vd_users';
const SESSION_KEY = 'vd_session';
const API_KEY_KEY = 'vd_apikey';

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h.toString(36);
}

function emptyUserData() {
  return {
    words:  {},
    tests:  {},
    streak: { current: 0, longest: 0, lastTestDate: null },
  };
}

function getUsers()        { try { return JSON.parse(localStorage.getItem(USERS_KEY) || '{}'); } catch { return {}; } }
function saveUsers(u)      { localStorage.setItem(USERS_KEY, JSON.stringify(u)); }
function getSession()      { return localStorage.getItem(SESSION_KEY) || null; }
function setSession(e)     { localStorage.setItem(SESSION_KEY, e); }
function clearSession()    { localStorage.removeItem(SESSION_KEY); }
function getStoredApiKey() { return localStorage.getItem(API_KEY_KEY) || ''; }
function storeApiKey(k)    { localStorage.setItem(API_KEY_KEY, k); }

function loadUserData(email) {
  const users = getUsers();
  return users[email]?.data ? JSON.parse(JSON.stringify(users[email].data)) : emptyUserData();
}

function persistUserData(email, data) {
  const users = getUsers();
  if (users[email]) { users[email].data = data; saveUsers(users); }
}

// ─── Anthropic API ─────────────────────────────────────────────────────────

async function generateWordFromAPI(apiKey, excludeWords = []) {
  const exclusion = excludeWords.length
    ? `Do NOT use any of these English words (already learned): ${excludeWords.slice(-20).join(', ')}.`
    : '';

  const prompt = `Generate one English-Spanish vocabulary word pair for a language learner. ${exclusion}

Return ONLY valid JSON — no markdown, no code fences, no extra text. Use exactly this structure:
{
  "word_en": "English word",
  "word_es": "Spanish translation",
  "part_of_speech": "noun",
  "definition_en": "Clear, concise English definition (1-2 sentences)",
  "definition_es": "Definición clara en español (1-2 oraciones)",
  "example_en": "A natural example sentence in English using the word.",
  "example_es": "Una oración de ejemplo natural en español usando la palabra.",
  "wrong_answers": ["plausible_spanish_word_1", "plausible_spanish_word_2", "plausible_spanish_word_3"]
}

Rules:
- Choose a useful word at B1-B2 level (moderately challenging, not too obscure)
- wrong_answers must be real Spanish words that sound plausible but are NOT the correct translation
- All content must be accurate`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 600,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error?.message || `API error ${res.status}`);
  }

  const data = await res.json();
  const raw = (data.content?.[0]?.text || '').trim();

  try {
    return JSON.parse(raw);
  } catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Could not parse API response. Please try again.');
  }
}

// ─── Shared UI Components ──────────────────────────────────────────────────

function Spinner({ label }) {
  return (
    <div className="flex flex-col items-center justify-center py-20">
      <p className="ink-4 text-xs tracking-widest blink-cursor" style={{textTransform: 'uppercase'}}>
        {label || 'Loading'}
      </p>
    </div>
  );
}

function EmptyState({ title, body }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center px-6">
      <div className="ink-5 text-xs tracking-widest mb-4">&#x2014;&nbsp;&nbsp;&#x2014;&nbsp;&nbsp;&#x2014;</div>
      <h3 className="text-xs font-bold ink-2 mb-2 tracking-widest" style={{textTransform: 'uppercase'}}>{title}</h3>
      <p className="ink-5 text-xs leading-relaxed">{body}</p>
    </div>
  );
}

// ─── Auth Screen ───────────────────────────────────────────────────────────

function AuthScreen({ onLogin }) {
  const [mode, setMode]         = useState('login');
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');

  function switchMode(m) { setMode(m); setError(''); }

  function submit(e) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) { setError('All fields required.'); return; }

    const users = getUsers();

    if (mode === 'register') {
      if (password.length < 4)  { setError('Password must be at least 4 characters.'); return; }
      if (users[email])         { setError('Account already exists — sign in instead.'); return; }
      users[email] = { passwordHash: simpleHash(password), data: emptyUserData() };
      saveUsers(users);
      onLogin(email);
    } else {
      const user = users[email];
      if (!user)                                      { setError('No account found — register instead.'); return; }
      if (user.passwordHash !== simpleHash(password)) { setError('Incorrect password.'); return; }
      onLogin(email);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{backgroundColor: '#f0e8d5'}}>
      <div className="w-full max-w-sm">

        {/* Title block */}
        <div className="text-center mb-8">
          <hr className="rule-heavy mb-3" />
          <h1 className="text-3xl font-bold ink-1 tracking-widest" style={{textTransform: 'uppercase', letterSpacing: '0.2em'}}>
            VocabDaily
          </h1>
          <hr className="rule-heavy mt-3 mb-2" />
          <p className="ink-5 text-xs tracking-widest" style={{textTransform: 'uppercase'}}>
            One word &mdash; every day
          </p>
        </div>

        {/* Mode toggle */}
        <div className="flex mb-6" style={{borderBottom: '2px solid #6b5540'}}>
          {[['login', 'Sign In'], ['register', 'Register']].map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                borderBottom: mode === m ? '3px solid #2c1e0a' : '3px solid transparent',
                marginBottom: '-2px',
                padding: '8px 0',
                fontFamily: 'inherit',
                fontSize: '0.7rem',
                fontWeight: 'bold',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: mode === m ? '#1a1209' : '#8b7355',
                cursor: 'pointer',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold ink-3 mb-1 tracking-widest"
              style={{textTransform: 'uppercase'}}>Email</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com" required autoComplete="email"
              className="w-full px-3 py-2 text-sm"
              style={{border: '2px solid #6b5540', outline: 'none'}}
            />
          </div>
          <div>
            <label className="block text-xs font-bold ink-3 mb-1 tracking-widest"
              style={{textTransform: 'uppercase'}}>Password</label>
            <input
              type="password" value={password} onChange={e => setPassword(e.target.value)}
              placeholder="&#x2022;&#x2022;&#x2022;&#x2022;" required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="w-full px-3 py-2 text-sm"
              style={{border: '2px solid #6b5540', outline: 'none'}}
            />
          </div>

          {error && (
            <div className="px-3 py-2 text-xs ink-1" style={{border: '1px solid #2c1e0a'}}>
              [ ERROR ] &mdash; {error}
            </div>
          )}

          <button type="submit" className="btn-ink w-full py-2.5 text-xs">
            {mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Word Card ─────────────────────────────────────────────────────────────

function WordCard({ word, badge }) {
  return (
    <div style={{border: '2px solid #2c1e0a'}}>
      {badge && (
        <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
          <span className="text-xs font-bold tracking-widest" style={{color: '#f0e8d5', textTransform: 'uppercase'}}>
            {badge}
          </span>
        </div>
      )}
      <div className="p-5">

        {/* Word + translation header */}
        <div className="flex items-start justify-between gap-4 mb-1">
          <div className="min-w-0">
            <h2 className="text-3xl font-bold ink-1 tracking-wide leading-tight"
              style={{textTransform: 'uppercase'}}>
              {word.word_en}
            </h2>
            <span className="text-xs ink-4 italic">{word.part_of_speech}</span>
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xl font-bold ink-3">{word.word_es}</div>
            <div className="text-xs ink-5 tracking-widest" style={{textTransform: 'uppercase'}}>[ es ]</div>
          </div>
        </div>

        <hr className="rule my-3" />

        {/* Definition */}
        <div className="mb-3">
          <p className="text-sm leading-relaxed">
            <span className="font-bold ink-2">Def.</span>
            <span className="ink-4"> &mdash; {word.definition_en}</span>
          </p>
          <p className="text-sm leading-relaxed mt-1">
            <span className="ink-6 italic">{word.definition_es}</span>
          </p>
        </div>

        <hr className="rule mb-3" />

        {/* Example */}
        <div>
          <p className="text-sm leading-relaxed">
            <span className="font-bold ink-2">Ex.</span>
            <span className="ink-4 italic"> &mdash; &#x201C;{word.example_en}&#x201D;</span>
          </p>
          <p className="text-sm leading-relaxed mt-1">
            <span className="ink-6 italic">&#x201C;{word.example_es}&#x201D;</span>
          </p>
        </div>

      </div>
    </div>
  );
}

// ─── Test Screen ───────────────────────────────────────────────────────────

function TestScreen({ word, onComplete }) {
  const [selected,  setSelected]  = useState(null);
  const [submitted, setSubmitted] = useState(false);

  const choices = useMemo(() => {
    const all = [word.word_es, ...((word.wrong_answers || []).slice(0, 3))];
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    return all;
  }, [word]);

  const isCorrect = selected === word.word_es;

  function getChoiceMark(choice) {
    if (!submitted) return selected === choice ? '(\u2022)' : '( )';
    if (choice === word.word_es)           return '[+]';
    if (choice === selected && !isCorrect) return '[-]';
    return '( )';
  }

  function getChoiceStyle(choice) {
    if (!submitted) {
      return selected === choice
        ? { color: '#1a1209', fontWeight: 'bold' }
        : { color: '#6b5540' };
    }
    if (choice === word.word_es)           return { color: '#1a1209', fontWeight: 'bold' };
    if (choice === selected && !isCorrect) return { color: '#8b0000', textDecoration: 'line-through' };
    return { color: '#b8a488' };
  }

  return (
    <div>
      {/* Banner */}
      <div className="px-4 py-2" style={{background: '#2c1e0a'}}>
        <p className="text-xs font-bold tracking-widest text-center"
          style={{color: '#f0e8d5', textTransform: 'uppercase', letterSpacing: '0.15em'}}>
          Daily Examination
        </p>
      </div>

      <div style={{border: '2px solid #2c1e0a', borderTop: 'none'}}>
        <div className="p-5">

          {/* Notice */}
          <p className="text-xs ink-4 mb-4 leading-relaxed">
            NOTICE &mdash; Pass this examination to access today's new vocabulary entry.
            Your performance will affect your current streak.
          </p>

          <hr className="rule mb-4" />

          {/* Subject block */}
          <div className="mb-1 space-y-1.5">
            <div className="dotted-row">
              <span className="text-xs ink-5 tracking-wider shrink-0" style={{textTransform: 'uppercase'}}>Yesterday's entry</span>
              <span className="dot-leader"></span>
              <span className="text-sm font-bold ink-1 shrink-0" style={{textTransform: 'uppercase'}}>{word.word_en}</span>
            </div>
            <div className="dotted-row">
              <span className="text-xs ink-5 tracking-wider shrink-0" style={{textTransform: 'uppercase'}}>Classification</span>
              <span className="dot-leader"></span>
              <span className="text-xs ink-3 italic shrink-0">{word.part_of_speech}</span>
            </div>
          </div>

          <p className="text-xs ink-4 italic mt-3 mb-1 leading-relaxed">
            Definition on file: {word.definition_en}
          </p>

          <hr className="rule my-4" />

          {/* Question */}
          <p className="text-xs font-bold ink-2 mb-3 tracking-wide" style={{textTransform: 'uppercase'}}>
            Question &mdash; Identify the correct Spanish translation.
          </p>

          {/* Choices */}
          <div className="mb-4">
            {choices.map((choice, i) => (
              <button
                key={i}
                onClick={() => !submitted && setSelected(choice)}
                className="w-full text-left py-1.5 flex items-start gap-2"
                style={{
                  background: 'transparent',
                  border: 'none',
                  fontFamily: 'inherit',
                  fontSize: '0.875rem',
                  cursor: submitted ? 'default' : 'pointer',
                  ...getChoiceStyle(choice),
                }}
              >
                <span className="shrink-0 w-7 tabular-nums">{getChoiceMark(choice)}</span>
                <span>{choice}</span>
              </button>
            ))}
          </div>

          {!submitted ? (
            <button
              onClick={() => selected && setSubmitted(true)}
              disabled={!selected}
              className="btn-ink w-full py-2 text-xs"
            >
              Submit Response
            </button>
          ) : (
            <div>
              <div className="mb-3 px-3 py-2"
                style={{border: `1px solid ${isCorrect ? '#2c6e49' : '#8b0000'}`}}>
                <p className="text-xs font-bold tracking-wider" style={{
                  textTransform: 'uppercase',
                  color: isCorrect ? '#2c6e49' : '#8b0000',
                }}>
                  Result &mdash; {isCorrect ? 'Correct' : 'Incorrect'}
                </p>
                {!isCorrect && (
                  <p className="text-xs ink-4 mt-1">
                    Correct answer: <strong>{word.word_es}</strong> &mdash; Streak has been reset.
                  </p>
                )}
                {isCorrect && (
                  <p className="text-xs ink-4 mt-1">Streak maintained. Proceed to today's entry.</p>
                )}
              </div>
              <button
                onClick={() => onComplete(isCorrect)}
                className="btn-ink w-full py-2 text-xs"
              >
                {isCorrect ? 'Continue to Today' : 'Continue Anyway'}
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

// ─── Streak Bar ────────────────────────────────────────────────────────────

function StreakBar({ streak, wordCount }) {
  const rows = [
    { label: 'Current Streak', value: `${streak.current} day${streak.current !== 1 ? 's' : ''}` },
    { label: 'Personal Best',  value: `${streak.longest} day${streak.longest !== 1 ? 's' : ''}` },
    { label: 'Vocabulary',     value: `${wordCount} entr${wordCount !== 1 ? 'ies' : 'y'}` },
  ];
  return (
    <div style={{border: '2px solid #2c1e0a'}}>
      <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
        <p className="text-xs font-bold tracking-widest"
          style={{color: '#f0e8d5', textTransform: 'uppercase'}}>Progress Log</p>
      </div>
      <div className="p-4 space-y-2">
        {rows.map(({label, value}) => (
          <div key={label} className="dotted-row">
            <span className="text-xs ink-4 tracking-wide shrink-0" style={{textTransform: 'uppercase'}}>{label}</span>
            <span className="dot-leader"></span>
            <span className="text-sm font-bold ink-1 shrink-0">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Today Tab ─────────────────────────────────────────────────────────────

function TodayTab({ userData, setUserData, userEmail, apiKey, onApiKeySaved }) {
  // phase: init | need-test | generating | done | error | no-key
  const [phase,    setPhase]    = useState('init');
  const [errMsg,   setErrMsg]   = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showForm, setShowForm] = useState(false);

  const today     = todayStr();
  const yesterday = yesterdayStr();

  function doGenerate(data) {
    setPhase('generating');
    const known = Object.values(data.words).map(w => w.word_en);
    generateWordFromAPI(apiKey, known)
      .then(word => {
        const updated = { ...data, words: { ...data.words, [today]: word } };
        setUserData(updated);
        persistUserData(userEmail, updated);
        setPhase('done');
      })
      .catch(e => { setErrMsg(e.message); setPhase('error'); });
  }

  useEffect(() => {
    if (!apiKey)               { setPhase('no-key');   return; }
    if (userData.words[today]) { setPhase('done');     return; }

    const hasYesterdayWord = Boolean(userData.words[yesterday]);
    const testedYesterday  = Boolean(userData.tests[yesterday]);
    if (hasYesterdayWord && !testedYesterday) { setPhase('need-test'); return; }

    doGenerate(userData);
  }, [apiKey]); // re-run when apiKey changes (user added it in Profile)

  function onTestComplete(passed) {
    const lastTestDate = userData.streak.lastTestDate;
    let newCurrent;

    if (passed) {
      if (!lastTestDate)                            newCurrent = 1;
      else if (prevDay(yesterday) === lastTestDate) newCurrent = userData.streak.current + 1;
      else                                          newCurrent = 1; // gap — restart streak
    } else {
      newCurrent = 0; // failed — break streak
    }

    const newLongest = Math.max(userData.streak.longest, newCurrent);
    const updated = {
      ...userData,
      tests:  { ...userData.tests, [yesterday]: { passed } },
      streak: { current: newCurrent, longest: newLongest, lastTestDate: yesterday },
    };
    setUserData(updated);
    persistUserData(userEmail, updated);
    doGenerate(updated);
  }

  if (phase === 'no-key') return (
    <div style={{border: '2px solid #2c1e0a'}}>
      <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
        <p className="text-xs font-bold tracking-widest"
          style={{color: '#f0e8d5', textTransform: 'uppercase'}}>VocabDaily</p>
      </div>
      <div className="p-5">
        <p className="text-sm font-bold ink-1 mb-1" style={{letterSpacing: '0.05em'}}>
          Welcome.
        </p>
        <p className="text-xs ink-4 mb-5 leading-relaxed">
          Each day you will receive one new vocabulary entry, retrieved from Claude.
          A short test follows the next morning. Build your streak.
        </p>
        {!showForm ? (
          <button
            onClick={() => setShowForm(true)}
            className="btn-ink w-full py-3 text-sm"
            style={{letterSpacing: '0.12em'}}
          >
            Get Learning!
          </button>
        ) : (
          <div>
            <p className="text-xs ink-4 mb-2 leading-relaxed">
              Enter your Anthropic API key to begin. Obtain one at console.anthropic.com.
              It is stored only in your browser.
            </p>
            <input
              type="password"
              value={keyInput}
              onChange={e => setKeyInput(e.target.value)}
              placeholder="sk-ant-api03-..."
              className="w-full px-3 py-2 text-xs mb-3"
              style={{
                border: '2px solid #6b5540',
                outline: 'none',
                fontFamily: 'Courier New, Courier, monospace',
              }}
              autoFocus
            />
            <button
              onClick={() => {
                const k = keyInput.trim();
                if (!k) return;
                storeApiKey(k);
                onApiKeySaved(k);
              }}
              className="btn-ink w-full py-2 text-xs"
              disabled={!keyInput.trim()}
            >
              Start
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (phase === 'init' || phase === 'generating') return (
    <Spinner label={phase === 'generating' ? 'Retrieving entry via Claude' : 'Initializing'} />
  );

  if (phase === 'error') return (
    <div style={{border: '2px solid #2c1e0a'}}>
      <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
        <p className="text-xs font-bold tracking-widest"
          style={{color: '#f0e8d5', textTransform: 'uppercase'}}>Transmission Error</p>
      </div>
      <div className="p-5">
        <p className="ink-4 text-sm leading-relaxed mb-4">{errMsg}</p>
        <button onClick={() => doGenerate(userData)} className="btn-ink px-6 py-2 text-xs">
          Retry
        </button>
      </div>
    </div>
  );

  if (phase === 'need-test') return (
    <TestScreen word={userData.words[yesterday]} onComplete={onTestComplete} />
  );

  // done — show today's word
  return (
    <div className="space-y-4">
      <WordCard word={userData.words[today]} badge="Today's Entry" />
      <StreakBar streak={userData.streak} wordCount={Object.keys(userData.words).length} />
    </div>
  );
}

// ─── Review Tab ────────────────────────────────────────────────────────────

function ReviewTab({ userData }) {
  const entries = Object.entries(userData.words).sort(([a], [b]) => b.localeCompare(a));

  if (!entries.length) return (
    <EmptyState
      title="No entries yet"
      body="Your vocabulary archive will appear here once you begin your studies."
    />
  );

  return (
    <div>
      {/* Header */}
      <div style={{background: '#2c1e0a'}} className="px-4 py-1.5 flex justify-between items-center">
        <span className="text-xs font-bold tracking-widest"
          style={{color: '#f0e8d5', textTransform: 'uppercase'}}>Vocabulary Archive</span>
        <span className="text-xs" style={{color: '#b8a488'}}>
          {entries.length} entr{entries.length !== 1 ? 'ies' : 'y'}
        </span>
      </div>

      <div style={{border: '2px solid #2c1e0a', borderTop: 'none'}}>
        {entries.map(([date, word], idx) => {
          const test = userData.tests[date];
          return (
            <div key={date}
              style={{borderTop: idx > 0 ? '1px solid #8b7355' : 'none'}}
              className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-3 flex-wrap mb-0.5">
                    <span className="font-bold ink-1 text-sm" style={{textTransform: 'uppercase'}}>
                      {word.word_en}
                    </span>
                    <span className="ink-5 text-xs">&#x2192;</span>
                    <span className="font-semibold ink-3 text-sm">{word.word_es}</span>
                    {test ? (
                      <span className="text-xs font-bold tracking-wide"
                        style={{color: test.passed ? '#2c6e49' : '#8b0000'}}>
                        {test.passed ? '[PASS]' : '[FAIL]'}
                      </span>
                    ) : (
                      <span className="text-xs ink-5">[ &mdash; ]</span>
                    )}
                  </div>
                  <p className="text-xs ink-5 italic mb-1">{word.part_of_speech}</p>
                  <p className="text-xs ink-4 leading-relaxed line-clamp-2">{word.definition_en}</p>
                </div>
                <div className="text-xs ink-5 shrink-0 mt-0.5 tabular-nums">{date}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Profile Tab ───────────────────────────────────────────────────────────

function ProfileTab({ userEmail, userData, onLogout }) {
  const [key,     setKey]     = useState(getStoredApiKey);
  const [visible, setVisible] = useState(false);
  const [saved,   setSaved]   = useState(false);

  function saveKey() {
    storeApiKey(key.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const wordCount   = Object.keys(userData.words).length;
  const allTests    = Object.values(userData.tests);
  const passedCount = allTests.filter(t => t.passed).length;
  const accuracy    = allTests.length ? Math.round((passedCount / allTests.length) * 100) : 0;

  const stats = [
    { label: 'Identifier',     value: userEmail },
    { label: 'Current Streak', value: `${userData.streak.current} day${userData.streak.current !== 1 ? 's' : ''}` },
    { label: 'Best Streak',    value: `${userData.streak.longest} day${userData.streak.longest !== 1 ? 's' : ''}` },
    { label: 'Words Learned',  value: String(wordCount) },
    { label: 'Test Accuracy',  value: `${accuracy}%` },
  ];

  return (
    <div className="space-y-4">

      {/* User record */}
      <div style={{border: '2px solid #2c1e0a'}}>
        <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
          <p className="text-xs font-bold tracking-widest"
            style={{color: '#f0e8d5', textTransform: 'uppercase'}}>User Account</p>
        </div>
        <div className="p-4 space-y-2">
          {stats.map(({label, value}) => (
            <div key={label} className="dotted-row">
              <span className="text-xs ink-5 tracking-wide shrink-0"
                style={{textTransform: 'uppercase'}}>{label}</span>
              <span className="dot-leader"></span>
              <span className="text-xs ink-2 shrink-0"
                style={{maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
                {value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* API Key */}
      <div style={{border: '2px solid #2c1e0a'}}>
        <div className="px-4 py-1.5" style={{background: '#2c1e0a'}}>
          <p className="text-xs font-bold tracking-widest"
            style={{color: '#f0e8d5', textTransform: 'uppercase'}}>Anthropic API Key</p>
        </div>
        <div className="p-4">
          <p className="text-xs ink-4 mb-3 leading-relaxed">
            Required to retrieve daily vocabulary entries via Claude. Obtain at console.anthropic.com.
            Stored locally in your browser &mdash; transmitted only to the Anthropic API.
          </p>
          <div className="relative mb-3">
            <input
              type={visible ? 'text' : 'password'}
              value={key}
              onChange={e => setKey(e.target.value)}
              placeholder="sk-ant-api03-..."
              className="w-full px-3 py-2 text-xs pr-16"
              style={{
                border: '2px solid #6b5540',
                outline: 'none',
                fontFamily: 'Courier New, Courier, monospace',
              }}
            />
            <button
              type="button"
              onClick={() => setVisible(v => !v)}
              style={{
                position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                background: 'transparent', border: 'none', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: '0.65rem', fontWeight: 'bold',
                letterSpacing: '0.08em', textTransform: 'uppercase', color: '#6b5540',
              }}
            >
              {visible ? 'hide' : 'show'}
            </button>
          </div>
          <button
            onClick={saveKey}
            className="btn-ink w-full py-2 text-xs"
            style={saved ? {background: '#2c6e49', borderColor: '#2c6e49'} : {}}
          >
            {saved ? 'Saved.' : 'Save API Key'}
          </button>
        </div>
      </div>

      {/* Sign out */}
      <button onClick={onLogout} className="btn-outline w-full py-2.5 text-xs">
        Sign Out
      </button>

    </div>
  );
}

// ─── Root App ──────────────────────────────────────────────────────────────

const TABS = [
  { id: 'today',   label: 'Today'   },
  { id: 'review',  label: 'Review'  },
  { id: 'profile', label: 'Profile' },
];

function App() {
  const [currentUser, setCurrentUser] = useState(() => getSession());
  const [userData,    setUserDataState] = useState(() => {
    const u = getSession();
    return u ? loadUserData(u) : null;
  });
  const [apiKey, setApiKeyState] = useState(getStoredApiKey);
  const [tab,    setTab]         = useState('today');

  function setUserData(data) { setUserDataState(data); }

  function onLogin(email) {
    setSession(email);
    setCurrentUser(email);
    setUserDataState(loadUserData(email));
    setApiKeyState(getStoredApiKey());
  }

  function onLogout() {
    clearSession();
    setCurrentUser(null);
    setUserDataState(null);
    setTab('today');
  }

  function handleTabChange(newTab) {
    // Refresh apiKey from storage in case it was updated in Profile
    if (newTab === 'today') setApiKeyState(getStoredApiKey());
    setTab(newTab);
  }

  if (!currentUser) return <AuthScreen onLogin={onLogin} />;

  return (
    <>
      {/* App container */}
      <div className="max-w-md mx-auto min-h-screen flex flex-col" style={{backgroundColor: '#f0e8d5'}}>

        {/* Header */}
        <header className="sticky top-0 z-10 px-4 py-3 flex items-center justify-between shrink-0"
          style={{backgroundColor: '#f0e8d5', borderBottom: '3px solid #2c1e0a'}}>
          <span className="text-base font-bold ink-1 tracking-widest"
            style={{textTransform: 'uppercase', letterSpacing: '0.15em'}}>VocabDaily</span>
          {userData?.streak?.current > 0 && (
            <span className="text-xs font-bold ink-1 px-2 py-1"
              style={{border: '1px solid #2c1e0a', letterSpacing: '0.05em'}}>
              Streak: {userData.streak.current}
            </span>
          )}
        </header>

        {/* Scrollable content — extra bottom padding for fixed nav */}
        <main className="flex-1 overflow-y-auto p-4 pb-24">
          {tab === 'today' && userData && (
            <TodayTab
              key={apiKey}           // remount when apiKey changes so effect re-fires
              userData={userData}
              setUserData={setUserData}
              userEmail={currentUser}
              apiKey={apiKey}
              onApiKeySaved={k => setApiKeyState(k)}
            />
          )}
          {tab === 'review'  && userData && <ReviewTab  userData={userData} />}
          {tab === 'profile' && userData && (
            <ProfileTab
              userEmail={currentUser}
              userData={userData}
              onLogout={onLogout}
            />
          )}
        </main>
      </div>

      {/* Fixed bottom nav — spans full viewport, content centered at max-w-md */}
      <nav className="fixed bottom-0 left-0 right-0 z-20 pb-safe"
        style={{backgroundColor: '#f0e8d5', borderTop: '3px solid #2c1e0a'}}>
        <div className="max-w-md mx-auto flex">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              onClick={() => handleTabChange(t.id)}
              className="flex-1 py-3 text-xs font-bold tracking-widest"
              style={{
                background:   tab === t.id ? '#2c1e0a' : 'transparent',
                color:        tab === t.id ? '#f0e8d5' : '#8b7355',
                border:       'none',
                borderRight:  i < TABS.length - 1 ? '1px solid #6b5540' : 'none',
                cursor:       'pointer',
                fontFamily:   'inherit',
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
