// Check a grade.
//   GET  /api/check?id=GI-XXXXXX  -> what GradeIt recorded (for buyers, used by check.html)
//   POST /api/check {id, token, tests, functionalOn, fields} -> the seller saves their test results
// The physical grade can't be changed after grading; only the seller's own test results can.
import { createHash, timingSafeEqual } from 'node:crypto';
import '../scoring.js'; // sets globalThis.GRADEIT_SCORING
import { hasDb, redis, hit, clientIp } from '../lib/store.js';

const S = globalThis.GRADEIT_SCORING;
const ID = /^GI-[A-Z0-9]{6}$/;
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const STATUSES = ['passed', 'failed', 'untested'];

function testsOf(rec) {
  return rec.seller?.tests || rec.functional.tests.map(t => ({ ...t, status: 'untested' }));
}
function functionalOnOf(rec) {
  return rec.seller ? rec.seller.functionalOn : rec.functional.applies;
}

// What buyers see. Never includes the seller's token.
function publicView(rec) {
  const tests = testsOf(rec), on = functionalOnOf(rec);
  const g = S.grade(rec.physical, tests, on);
  return {
    id: rec.id, created: rec.created, runs: rec.runs,
    identification: rec.identification,
    seller_fields: rec.seller?.fields || null,
    physical: rec.physical,
    ownership: rec.ownership,
    reused: rec.reused || null,
    authenticity: rec.authenticity || null,
    thumbs: rec.thumbs || [],
    code_thumb: rec.code_thumb || null,
    tests: on ? tests : [],
    seller_updated: rec.seller?.updated || null,
    grade: { overall: g.overall, P: g.P, F: g.fr?.score ?? null, status: g.status, low: g.low, high: g.high, uncertain: g.uncertain, tierIndex: g.tierIndex,
      tested: g.fr?.tested ?? 0, total: g.fr?.total ?? 0, passed: g.fr?.passed ?? 0, failed: g.fr?.failed ?? 0 }
  };
}

export default async function handler(req, res) {
  if (!hasDb) return res.status(503).json({ code: 'nodb', error: 'Grade checking is not switched on for this site.' });
  try {
    if (req.method === 'GET') {
      if (!(await hit('check:' + clientIp(req), 120, 3600)).ok) return res.status(429).json({ code: 'rate', error: 'Too many checks. Try again later.' });
      const id = clean(req.query?.id, 20).toUpperCase();
      if (!ID.test(id)) return res.status(400).json({ code: 'badid', error: 'That is not a GradeIt code.' });
      const raw = await redis('GET', 'grade:' + id);
      if (!raw) return res.status(404).json({ code: 'notfound', error: 'No grade with this code.' });
      return res.status(200).json(publicView(JSON.parse(raw)));
    }

    if (req.method === 'POST') {
      const { id, token, tests, functionalOn, fields } = req.body || {};
      if (typeof id !== 'string' || !ID.test(id) || typeof token !== 'string' || token.length > 100) return res.status(400).json({ code: 'badid', error: 'Bad request.' });
      const raw = await redis('GET', 'grade:' + id);
      if (!raw) return res.status(404).json({ code: 'notfound', error: 'No grade with this code.' });
      const rec = JSON.parse(raw);
      const a = Buffer.from(createHash('sha256').update(token).digest('hex')), b = Buffer.from(rec.token_hash);
      if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(403).json({ code: 'token', error: 'Not allowed.' });

      // The AI's tests always stay (they can't be deleted); the seller only sets their results.
      const sent = Array.isArray(tests) ? tests.slice(0, 40) : [];
      const statusOf = name => {
        const t = sent.find(x => clean(x?.name, 80).toLowerCase() === name.toLowerCase());
        return STATUSES.includes(t?.status) ? t.status : 'untested';
      };
      const aiNames = new Set(rec.functional.tests.map(t => t.name.toLowerCase()));
      const custom = sent.filter(x => x?.custom && clean(x.name, 80) && !aiNames.has(clean(x.name, 80).toLowerCase())).slice(0, 8)
        .map(x => ({ name: clean(x.name, 80), critical: false, custom: true, status: STATUSES.includes(x.status) ? x.status : 'untested' }));
      rec.seller = {
        tests: [...rec.functional.tests.map(t => ({ name: t.name, critical: t.critical, status: statusOf(t.name) })), ...custom],
        functionalOn: rec.functional.applies || (!!functionalOn && custom.length > 0),
        fields: fields && typeof fields === 'object' ? { product_name: clean(fields.product_name, 120), brand: clean(fields.brand, 120), model: clean(fields.model, 120) } : null,
        updated: Date.now()
      };
      await redis('SET', 'grade:' + id, JSON.stringify(rec), 'KEEPTTL');
      return res.status(200).json({ ok: true, grade: publicView(rec).grade });
    }

    return res.status(405).json({ error: 'Use GET or POST.' });
  } catch (e) {
    console.error('Check failed:', e);
    return res.status(500).json({ code: 'generic', error: 'Something went wrong. Please try again.' });
  }
}
