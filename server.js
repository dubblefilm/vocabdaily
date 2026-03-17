const express = require('express');
const cors    = require('cors');

const app = express();

app.use(cors({
  origin: [
    'https://dubblefilm.github.io',
    'http://localhost:8080',
    'http://localhost:3000',
  ],
}));
app.use(express.json());

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

app.post('/generate', async (req, res) => {
  const { knownWords = [] } = req.body;

  const exclusion = knownWords.length
    ? `Do NOT use any of these English words (already learned): ${knownWords.slice(-20).join(', ')}.`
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

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 600,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return res.status(response.status).json({ error: err?.error?.message || `API error ${response.status}` });
    }

    const data = await response.json();
    const raw  = (data.content?.[0]?.text || '').trim();

    let word;
    try {
      word = JSON.parse(raw);
    } catch {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) word = JSON.parse(m[0]);
      else throw new Error('Could not parse response from Claude');
    }

    res.json(word);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`VocabDaily proxy listening on port ${PORT}`));
