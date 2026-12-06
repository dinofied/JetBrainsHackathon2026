// Builds questions/demo/questions.json: the fixed question set for the 4-minute live demo.
// It copies the listed questions from the real questions/questions.json, so answers, JetBrains
// bonus flags and fun facts stay exactly as in the game. Rerun after questions.json changes:
//   node questions/demo/make-demo.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Every question here has a planned answer in CHEATSHEET.md. Keep both in step.
const IDS = [
  'os-linuxcmd-001',
  'tools-gitcmd-001',
  'jb-product-001',
  'kotlin-keyword-001',
  'tools-editor-001',
  'web-devsite-001',
  'lang-any-001',
];

const src = path.join(__dirname, '..', 'questions.json');
const out = path.join(__dirname, 'questions.json');
const all = JSON.parse(fs.readFileSync(src, 'utf8'));

const questions = IDS.map((id) => {
  const q = all.questions.find((x) => x.id === id);
  if (!q) throw new Error(`${id} is not in questions.json: pick another question and update CHEATSHEET.md`);
  if (q.reviewed !== true) throw new Error(`${id} is not reviewed, so the server would not serve it`);
  return q;
});

const tmp = `${out}.tmp`;
fs.writeFileSync(tmp, JSON.stringify({ version: all.version, questions }, null, 2) + '\n');
fs.renameSync(tmp, out);
console.log(`Wrote ${questions.length} demo questions to ${path.relative(process.cwd(), out)}`);
