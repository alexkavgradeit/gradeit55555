// Buyer re-check on arrival.
//   POST /api/compare {id, images, lang}
// The buyer uploads photos of the item they received. Claude compares them with what GradeIt
// recorded when the seller graded it (the saved small photos and the findings), and says whether it
// looks like the same item and whether the condition matches. The buyer's photos are not kept.
import Anthropic from '@anthropic-ai/sdk';
import { hasDb, redis, hit, clientIp } from '../lib/store.js';

export const config = { maxDuration: 60 };

const client = new Anthropic({ maxRetries: 1 }); // reads ANTHROPIC_API_KEY from Vercel's environment variables
const LIMIT_PER_HOUR = Number(process.env.GRADEIT_COMPARE_LIMIT_PER_HOUR) || 6; // comparisons per visitor per hour
const LIMIT_PER_DAY = Number(process.env.GRADEIT_DAILY_LIMIT) || 300;           // shared with grading
const MAX_IMAGES = 6;
const DEADLINE_MS = 52_000;
const LANGS = { en: 'English', fr: 'French', es: 'Spanish', it: 'Italian', de: 'German', pl: 'Polish', el: 'Greek' };
const ID = /^GI-[A-Z0-9]{6}$/;

const isB64 = s => typeof s === 'string' && /^[A-Za-z0-9+/=]+$/.test(s);
const txt = (v, max = 600) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\s+/g, ' ').trim().slice(0, max);
const pick = (v, list, d) => list.find(x => x.toLowerCase() === String(v ?? '').trim().toLowerCase()) || d;
const n10 = v => { const n = Number(v); return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 10) / 10)) : null; };
const send = (res, status, code, error) => res.status(status).json({ error, code });

const SYSTEM_PROMPT = `You help buyers of second-hand items. A seller graded an item with GradeIt before selling it. The buyer has now received an item and photographed it. Compare the buyer's photos with what GradeIt recorded at grading: the seller's photos (small copies) and the written findings.

Answer two questions, honestly and carefully:
1. Is it the same item? Compare model, colour, materials, labels, serial numbers if visible, and individual marks or defects that were recorded. "yes" only if nothing contradicts it and there are matching details; "no" if clear details differ; otherwise "unsure".
2. Is the condition as recorded? List every difference: new damage, wear or dirt that was not recorded, missing parts, or recorded defects that are now worse. Ignore differences caused only by lighting, camera or photo quality. "worse" if there is at least one real new or worse defect; "matches" if the condition is the same as recorded; "better" only if clearly better; "unsure" if the photos don't show enough.

Also give the condition you see now on the same 0-10 scale as the original grade (10 = brand new, 0 = broken), judged only from what the buyer's photos show.
Never claim that an item is genuine or fake. Never accuse anyone; describe only what you see.

Answer with JSON only, in exactly this shape:
{"same_item":"yes|no|unsure","same_item_reason":"one or two sentences","condition":"matches|worse|better|unsure","score_now":0,"summary":"two or three sentences for the buyer","differences":[{"description":"","severity":"Minor|Moderate|Major","photo":1}],"not_visible":["parts the buyer should still photograph or check"]}
"photo" is the number of the buyer's photo (1 = first buyer photo) where the difference is visible, or 0.`;

function readJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

function normalize(r, photoCount) {
  if (!r || typeof r !== 'object') return null;
  const photoNo = v => { const n = Math.round(Number(v)); return n >= 1 && n <= photoCount ? n : 0; };
  return {
    same_item: pick(r.same_item, ['yes', 'no', 'unsure'], 'unsure'),
    same_item_reason: txt(r.same_item_reason, 400),
    condition: pick(r.condition, ['matches', 'worse', 'better', 'unsure'], 'unsure'),
    score_now: n10(r.score_now),
    summary: txt(r.summary, 800),
    differences: (Array.isArray(r.differences) ? r.differences : []).filter(d => d && txt(d.description)).slice(0, 15)
      .map(d => ({ description: txt(d.description, 300), severity: pick(d.severity, ['Minor', 'Moderate', 'Major'], 'Minor'), photo: photoNo(d.photo) })),
    not_visible: (Array.isArray(r.not_visible) ? r.not_visible : []).map(x => txt(x, 200)).filter(Boolean).slice(0, 8)
  };
}

// What GradeIt recorded, as text for Claude.
function recordText(rec) {
  const p = rec.physical || {}, id = rec.identification || {};
  const name = rec.seller?.fields?.product_name || id.product_name || '';
  const lines = [
    `Item: ${[name, id.brand, id.model].filter(Boolean).join(' · ') || 'unknown'} (category: ${id.category || 'unknown'})`,
    `Graded on ${new Date(rec.created).toISOString().slice(0, 10)}. Physical condition grade: ${p.score}/10.`,
    p.summary ? `Summary: ${p.summary}` : '',
    p.explanation ? `Explanation: ${p.explanation}` : '',
    'Recorded defects: ' + ((p.defects || []).length ? p.defects.map(d => `${d.description} (${d.severity})`).join('; ') : 'none'),
    p.criteria ? 'Notes per part: ' + Object.entries(p.criteria).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v.score}/10${v.note ? ` – ${v.note}` : ''}`).join('; ') : '',
    (p.not_visible || []).length ? `Not visible at grading: ${p.not_visible.join('; ')}` : ''
  ];
  return lines.filter(Boolean).join('\n');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, 'method', 'Use POST.');
  if (!hasDb) return send(res, 503, 'nodb', 'Grade checking is not switched on for this site.');
  const { id: idIn, images, lang: langIn } = req.body || {};
  const id = txt(idIn, 20).toUpperCase();
  if (!ID.test(id)) return send(res, 400, 'badid', 'That is not a GradeIt code.');
  if (!Array.isArray(images) || images.length === 0 || images.length > MAX_IMAGES ||
      !images.every(x => isB64(x) && x.length > 100 && x.length < 3_000_000)) {
    return send(res, 400, 'photos', `Please send between 1 and ${MAX_IMAGES} photos.`);
  }
  const lang = LANGS[langIn] ? langIn : 'en';

  try {
    const ip = clientIp(req);
    if (!(await hit('cmp:' + ip, LIMIT_PER_HOUR, 3600)).ok) return send(res, 429, 'rate', 'Too many comparisons. Please try again later.');
    if (!(await hit('day:' + new Date().toISOString().slice(0, 10), LIMIT_PER_DAY, 90_000)).ok) return send(res, 429, 'daily', 'GradeIt has reached its daily limit. Please try again tomorrow.');
    const raw = await redis('GET', 'grade:' + id);
    if (!raw) return send(res, 404, 'notfound', 'No grade with this code.');
    const rec = JSON.parse(raw);

    const img = data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
    const sellerPhotos = [...(rec.thumbs || []), ...(rec.code_thumb ? [rec.code_thumb] : [])];
    const content = [];
    if (sellerPhotos.length) {
      content.push({ type: 'text', text: `SELLER'S PHOTOS at grading (${sellerPhotos.length}, small copies):` });
      sellerPhotos.forEach(b => content.push(img(b)));
    } else content.push({ type: 'text', text: 'No seller photos were saved; compare with the written findings only.' });
    content.push({ type: 'text', text: `WHAT GRADEIT RECORDED:\n${recordText(rec)}` });
    content.push({ type: 'text', text: `BUYER'S PHOTOS on arrival (${images.length}, numbered from 1):` });
    images.forEach(b => content.push(img(b)));
    content.push({ type: 'text', text: `Compare them, following your instructions. Write every text field in ${LANGS[lang]}.` });

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), DEADLINE_MS);
    let response;
    try {
      response = await client.beta.messages.create({
        model: 'claude-sonnet-5-5',
        max_tokens: 6000,
        betas: ['server-side-fallback-2026-07-01'], // if the main model declines, a suitable fallback model answers
        fallbacks: 'default',
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content }]
      }, { signal: ac.signal });
    } finally { clearTimeout(timer); }
    if (response.stop_reason === 'refusal') return send(res, 422, 'refusal', 'These photos could not be compared. Please try different photos.');
    const result = normalize(readJson(response.content.filter(b => b.type === 'text').map(b => b.text).join('')), images.length);
    if (!result) return send(res, 502, 'format', 'The AI gave an unreadable answer. Please try again.');
    return res.status(200).json({ ...result, id, graded_score: rec.physical?.score ?? null, compared: Date.now() });
  } catch (e) {
    console.error('Compare failed:', e);
    if (e?.name === 'AbortError' || (Anthropic.APIUserAbortError && e instanceof Anthropic.APIUserAbortError)) return send(res, 504, 'timeout', 'The comparison took too long. Try again with fewer photos.');
    if (e instanceof Anthropic.RateLimitError) return send(res, 429, 'busy', 'Too many requests right now. Please wait a minute and try again.');
    return send(res, 500, 'generic', 'Could not compare. Please try again.');
  }
}
