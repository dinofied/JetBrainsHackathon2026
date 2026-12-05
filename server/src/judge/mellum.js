'use strict';
/**
 * Mellum backend, served by Ollama (http://127.0.0.1:11434).
 *
 * Mellum is a code-completion base model, not a chat model, so we don't ask it questions. We write a
 * Python test file in which a `judge()` function's results are asserted, show it a few solved examples,
 * and let it complete the dict for the player's answer: `{"valid": True, "rarity": 3}`.
 * The few-shot prefix never changes, so Ollama can reuse its KV cache across calls.
 */

const FEW_SHOT = `# Tests for the quiz judge of a tech quiz game for students.
# judge(answer) checks a player's answer to QUESTION.
# valid: True if the answer correctly answers QUESTION (small typos are fine), else False.
# rarity: how few players would think of it. 1 = the obvious answer most people give, 6 = a rare deep cut. 0 when not valid.
# KNOWN lists reference answers with their rarity. Valid answers that are not in KNOWN are still valid.

QUESTION = "Name a version control system."
KNOWN = {"Git": 1, "SVN": 2, "Mercurial": 3, "Perforce": 4, "CVS": 4, "Fossil": 6}
assert judge("git") == {"valid": True, "rarity": 1}
assert judge("Docker") == {"valid": False, "rarity": 0}
assert judge("mercurial") == {"valid": True, "rarity": 3}
assert judge("Darcs") == {"valid": True, "rarity": 6}
assert judge("banana") == {"valid": False, "rarity": 0}
assert judge("Plastic SCM") == {"valid": True, "rarity": 5}

QUESTION = "Name a relational database."
KNOWN = {"MySQL": 1, "PostgreSQL": 1, "SQLite": 2, "Oracle": 2, "SQL Server": 3, "MariaDB": 3, "DB2": 5}
assert judge("postgres") == {"valid": True, "rarity": 1}
assert judge("MongoDB") == {"valid": False, "rarity": 0}
assert judge("CockroachDB") == {"valid": True, "rarity": 5}
assert judge("Excel") == {"valid": False, "rarity": 0}
assert judge("mariadb") == {"valid": True, "rarity": 3}
assert judge("Firebird") == {"valid": True, "rarity": 6}
`;

function pyStr(s) {
  return JSON.stringify(String(s).replace(/[\r\n\t]+/g, ' ').slice(0, 80));
}

function buildPrompt(question, answer) {
  const known = '{' + question.answers.map((a) => `${pyStr(a.text)}: ${a.rarity}`).join(', ') + '}';
  return `${FEW_SHOT}
QUESTION = ${pyStr(question.text)}
KNOWN = ${known}
assert judge(${pyStr(answer)}) == {"valid":`;
}

/** Parses the completion of `{"valid":` → { valid, rarity } or null if unparseable. */
function parseCompletion(text) {
  const m = /^\s*(True|False)\s*,\s*"rarity"\s*:\s*(\d)/.exec(text);
  if (!m) {
    const v = /^\s*(True|False)/.exec(text);
    return v ? { valid: v[1] === 'True', rarity: null } : null;
  }
  return { valid: m[1] === 'True', rarity: Number(m[2]) };
}

class MellumBackend {
  constructor({ url, model, timeoutMs, log = console }) {
    this.url = url.replace(/\/$/, '');
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.log = log;
    this.name = `mellum(${model})`;
  }

  /** @returns {Promise<{valid: boolean, rarity: number|null, raw: string, ms: number}>} */
  async assess(question, answer, timeoutMs = this.timeoutMs) {
    const t0 = Date.now();
    const res = await fetch(`${this.url}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: this.model,
        prompt: buildPrompt(question, answer),
        raw: true,
        stream: false,
        keep_alive: '24h',
        options: { temperature: 0, num_predict: 16, stop: ['}', '\n'], num_ctx: 2048 },
      }),
    });
    if (!res.ok) throw new Error(`ollama HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = await res.json();
    const parsed = parseCompletion(body.response || '');
    if (!parsed) throw new Error(`unparseable completion: ${JSON.stringify(body.response)}`);
    return { ...parsed, raw: body.response, ms: Date.now() - t0 };
  }

  /** Loads the model into memory so the first player doesn't pay the load time. */
  async warmUp(question) {
    const t0 = Date.now();
    await this.assess(question, question.answers[0].text, 120_000);
    return Date.now() - t0;
  }
}

/**
 * Mellum2.1 Instruct backend (chat model) via Ollama /api/chat with a JSON-schema constrained reply.
 * Same assess() contract as MellumBackend, plus `appropriate`.
 */
const SYSTEM = `You judge answers in a fast tech quiz game for students at a conference booth.
Given a QUESTION, a list of KNOWN reference answers with rarity, and a PLAYER ANSWER, decide:
- valid: true if the player answer correctly answers the question. Accept typos, abbreviations and different
  capitalization of a correct answer. Accept correct answers that are not in the KNOWN list. Reject answers that
  are wrong, vague, off-topic, or a different kind of thing than the question asks for.
- appropriate: false if the answer is offensive, sexual, hateful, violent or insulting; otherwise true.
- rarity: how few tech students would think of this answer, 1 = the obvious answer most people give,
  6 = a rare deep cut. For a KNOWN answer, use its listed rarity unless it is clearly wrong. 0 if not valid.
- matched: the canonical name of the answer (the KNOWN text if it matches one), or "" if not valid.
Reply with JSON only.`;

const SCHEMA = {
  type: 'object',
  properties: {
    valid: { type: 'boolean' },
    appropriate: { type: 'boolean' },
    rarity: { type: 'integer', minimum: 0, maximum: 6 },
    matched: { type: 'string' },
  },
  required: ['valid', 'appropriate', 'rarity', 'matched'],
};

function buildChatUser(question, answer) {
  const known = question.answers.map((a) => `${a.text} (${a.rarity})`).join(', ');
  return `QUESTION: ${question.text}\nKNOWN: ${known}\nPLAYER ANSWER: ${JSON.stringify(String(answer).replace(/[\r\n\t]+/g, ' ').slice(0, 80))}`;
}

class MellumChatBackend {
  constructor({ url, model, timeoutMs, log = console }) {
    this.url = url.replace(/\/$/, '');
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.log = log;
    this.name = `mellum-chat(${model})`;
  }

  async assess(question, answer, timeoutMs = this.timeoutMs) {
    const t0 = Date.now();
    const res = await fetch(`${this.url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: this.model,
        stream: false,
        keep_alive: '24h',
        format: SCHEMA,
        options: { temperature: 0, num_predict: 60, num_ctx: 2048 },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: buildChatUser(question, answer) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`ollama HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = await res.json();
    const raw = body.message?.content || '';
    let j;
    try {
      j = JSON.parse(raw);
    } catch {
      throw new Error(`unparseable reply: ${JSON.stringify(raw.slice(0, 120))}`);
    }
    if (typeof j.valid !== 'boolean') throw new Error(`bad reply: ${raw.slice(0, 120)}`);
    return {
      valid: j.valid,
      appropriate: j.appropriate !== false,
      rarity: Number.isInteger(j.rarity) ? j.rarity : null,
      matched: typeof j.matched === 'string' ? j.matched.trim().slice(0, 40) : '',
      raw,
      ms: Date.now() - t0,
    };
  }

  async warmUp(question) {
    const t0 = Date.now();
    await this.assess(question, question.answers[0].text, 180_000);
    return Date.now() - t0;
  }
}

module.exports = { MellumBackend, MellumChatBackend, buildPrompt, buildChatUser, parseCompletion, FEW_SHOT };
