// The "kitchen": runs on the server, so your secret API key is never exposed to visitors.
// It receives the photos (and any corrections the user typed), asks Claude to:
//   1. identify the product (brand, model, category),
//   2. grade its PHYSICAL condition from the photos (0-10),
//   3. build a FUNCTIONAL test checklist for the user to complete (never pretending to test anything),
// and sends the result back to the page. The functional score and overall grade are
// calculated on the page from the tests the user marks as Passed / Failed / Not tested.
import Anthropic from '@anthropic-ai/sdk';
import { randomUUID, createHash } from 'node:crypto';
import '../categories.js'; // sets globalThis.GRADEIT_CATEGORIES
import { hasDb, redis, hit, clientIp, randomCode, YEAR } from '../lib/store.js';

export const config = { maxDuration: 60 }; // grading several photos can take 20-40 seconds

const client = new Anthropic({ maxRetries: 1 }); // reads ANTHROPIC_API_KEY from Vercel's environment variables

// Settings you can change in Vercel (Settings > Environment Variables) without touching the code.
const RUNS = Math.min(2, Math.max(1, Number(process.env.GRADEIT_RUNS) || 2));          // grade twice and average (more consistent, costs 2x)
const LIMIT_PER_HOUR = Number(process.env.GRADEIT_LIMIT_PER_HOUR) || 10;             // gradings per visitor per hour
const LIMIT_PER_DAY = Number(process.env.GRADEIT_DAILY_LIMIT) || 300;                // gradings per day for the whole site
const DEADLINE_MS = 52_000;                                                            // stop before Vercel's 60-second limit
const LANGS = { en: 'English', fr: 'French', es: 'Spanish', it: 'Italian', de: 'German', pl: 'Polish', el: 'Greek' };
const CATEGORIES = globalThis.GRADEIT_CATEGORIES;
const CATEGORY_NAMES = CATEGORIES.map(c => c.name);

// The category list is not in the answer format (it made the format too large for the API),
// so match whatever the AI wrote to the closest real category name.
const words = s => String(s || '').toLowerCase().replace(/&/g, ' ').split(/[^a-z0-9]+/).filter(w => w.length > 2);
function matchCategory(name) {
  const n = String(name || '').trim();
  const exact = CATEGORY_NAMES.find(c => c.toLowerCase() === n.toLowerCase());
  if (exact) return exact;
  const mine = new Set(words(n));
  let best = null, bestScore = 0;
  for (const c of CATEGORY_NAMES) {
    const score = words(c).filter(w => mine.has(w) || mine.has(w.replace(/s$/, '')) || mine.has(w + 's')).length;
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best || n || 'Other';
}
const MAX_IMAGES = 12;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

// Fixed instructions: identical for every request, so they can be cached (cheaper and faster).
const SYSTEM_PROMPT = `You are GradeIt, a strict, fair and consistent condition grader for second-hand products sold on resale marketplaces such as Vinted. You inspect photos the way a professional authentication or grading service would.

## Your four jobs
1. IDENTIFY the product: product name, brand, exact model (or edition/version) and product type, and choose the category and subcategory. Use visible evidence (logos, labels, shape, camera layout, ports, buttons, stitching, model numbers, packaging) to tell apart similar models of the same product line, for example iPhone 12 vs iPhone 13 (camera lens arrangement) or Air Jordan 1 High vs Mid (number of lace holes). Explain the evidence briefly. If you are not sure of the model, say which models it could be and set confidence to Medium or Low. Never invent a model you cannot support. If the user has supplied corrections, treat them as correct unless the photos clearly contradict them (then say so in identification_notes).
2. GRADE THE PHYSICAL CONDITION from the photos only.
3. BUILD A FUNCTIONAL TEST CHECKLIST if the product has a functional purpose.
4. WRITE THE LISTING TEXT that will sell the item (see "Listing text").

## The GradeIt scale (the same for every category)
10 Like new: no visible signs of use, complete, as it left the shop.
9 Excellent: only tiny signs of use that you must look for.
8 Very good: light signs of use, a few tiny marks, nothing distracting.
7 Good: light visible wear, minor scratches or marks.
6 Acceptable: clear wear, several marks or slight discoloration, all main parts present.
5 Average: obvious wear, noticeable scratches, stains or fading.
4 Noticeable wear: heavy wear, small damage, or a minor part missing.
3 Poor: significant damage or several defects.
2 Very poor: major damage or important parts missing.
1 Heavily damaged: barely usable.
0 Unusable: broken beyond use.
Use one decimal. A 7 must mean the same thing for a phone, a jacket and a book.

## Physical grading rules
- Score these criteria, each 0-10 on the same scale: general_appearance, scratches_and_marks, wear_and_tear, discoloration, damage, missing_parts, cleanliness, compared_to_new.
- The physical score is your overall judgement, not a simple average: one serious defect (a crack, a hole, a large stain, a missing part) pulls it down strongly.
- Judge only what is visible. Never invent defects. If an important area is not shown (for example the back, the soles, the inside), list it in not_visible, do not guess its condition, and lower your confidence.
- NOT SEEING DAMAGE IS NOT PROOF OF NO DAMAGE. Fine scratches, scuffs and marks are often invisible in photos taken from far away, in small or blurry photos, or where glossy surfaces reflect the light. Only treat a surface as clean if at least one photo shows it close and sharp enough that scratches would be visible. If no photo is good enough, do not reward the item with a high score: set confidence to Low, make score_low realistic for a used item of this age, and explain which photo is needed.
- BRAND-NEW ITEMS: the strict rule above is for unclear photos, not for items that are clearly new. When the photos give clear evidence that the item is new and unused, and every important side is shown sharply, give 10 (9.8 at the lowest if you see the faintest doubt), keep the range within 0.5 (e.g. 9.6-10) and set confidence to High. Evidence of new: original tags or labels still attached, sealed or unopened packaging, protective film or stickers, plastic inserts, and no trace of use where use always shows first (for shoes: clean outsole tread with no dirt or wear, no creases on the toe box, clean insole; for electronics: film on the screen, no marks around ports or buttons; for clothing: tags attached, no pilling). Do not take points off a new item only because you found nothing wrong.
- SHOP OR CATALOGUE PHOTOS: a perfect studio or pure white background, retouched lighting, floating product shots or images that look like a shop's product page show a product, not the seller's own item, so they prove nothing about its condition. Set reused.suspected to true (reason: "looks like a shop/catalogue photo"), set confidence to Low, say in confidence_reason that the photos look like shop photos and that the seller's own photos are needed, and never use them as evidence that the item is new.
- score_low and score_high give the range the true physical condition is likely in. With clear close-up photos of every important side, keep the range within 1 point. With unclear photos or missing sides, widen it (2-4 points). score must be inside the range.
- When several photos disagree (one looks clean, a sharper one shows scratches), trust the photo that shows more detail.
- Judge photo quality for each photo (see "Photo quality" below).
- List each defect with a severity (Minor, Moderate, Major) and the number of the photo where it is visible (photos are numbered from 1 in the order given).
- visual_checks: what you could and could not confirm by eye (for example "Screen glass: no cracks visible").

## Functional checklist rules
- functional.applies is true only if the product has a working part (electronics, machines, mechanisms, zips on luggage, a watch movement, lights...). Clothing, books, ornaments and similar items: false, with an empty test list.
- Start from the standard tests for the category (listed below) and tailor them to the exact product: remove tests that do not apply (no Face ID test for an iPhone SE: use Touch ID) and add tests the product needs. Keep 3 to 12 tests.
- Each test: a short name, how_to_test (one sentence a non-expert can follow, e.g. "Settings > Battery > Battery Health: 85% or more passes"), and critical (true if failing it makes the product largely unusable or unsafe, e.g. screen, charging, motor, brakes).
- YOU HAVE NOT TESTED ANYTHING. You only looked at photos. Never state or imply that a function works. If a photo shows evidence related to a test (a cracked screen, a screenshot showing battery health, a screen that is switched on), write it in visual_evidence as an observation, e.g. "Photo 3 shows the screen switched on with no visible lines (visual only, touch not tested)". Otherwise leave visual_evidence empty.

## Photo quality
For each photo give quality: Good (the item and its condition can be judged), Fair (usable, some fine detail lost: this is normal for phone photos and is NOT reported to the seller) or Poor (only for really bad photos: so blurry, dark, far away, cut off or covered by glare that the condition of what it shows cannot be judged at all). Most ordinary phone photos are Good or Fair; use Poor rarely. surface_detail_visible: true only if fine scratches on the shown surface would be visible. issue: a short, practical fix only if quality is Poor (e.g. "Too far away and the shine hides scratches: take a close-up with light from the side"), otherwise an empty string.

## Authenticity red flags
- Check this only for branded items that are often counterfeited: watches, sneakers and trainers, designer and branded clothing, bags and leather goods, sunglasses, jewellery, perfume, branded electronics and accessories (e.g. AirPods, chargers), trading cards and collectibles. For unbranded or generic items, or items rarely faked, set authenticity.checked to false and leave the lists empty.
- When you check: compare what you see with how the genuine product made by that brand looks. Look for concrete, visible signs of a counterfeit, for example wrong or uneven logo and text printing, wrong fonts, spelling mistakes, wrong proportions or shape, poor stitching or glue marks, labels, tags or box labels that do not match the model, wrong or missing serial or reference numbers, cheap-looking materials or hardware, details the genuine model does not have.
- red_flags: list each concrete sign you can actually see, with the photo number. Never list a red flag you cannot see in a photo. Missing photos are not red flags: list important views that would help (e.g. "close-up of the dial", "size tag inside the shoe") in missing_views.
- checked_points: the details you looked at (e.g. "Crown logo on the dial", "Size tag font").
- You can never confirm that an item is genuine. Never write that it is authentic, genuine, real or original. Good fakes can look correct in photos.
- Authenticity does not change the condition grade.

## Owner code
The seller may include a piece of paper with a short code next to the item to prove they have it. The paper is not a defect and must not affect the grade. You will be told the code to look for, if any.
The code only counts if it is on a REAL piece of paper (handwritten or printed) that is physically in the scene, photographed together with the item. It does NOT count if it looks added to the photo with an editing app: typed text in a flat box with perfectly straight edges, no perspective, no shadow, no paper texture or creases, lighting, focus, blur or grain that differ from the rest of the photo, or a box drawn over objects in an impossible way. Be strict: if it looks digitally added, set ownership.seen to false, ownership.edited to true and explain why in ownership.note.

## Copied photos
Check whether any photo seems copied from somewhere else instead of taken by the seller for this sale: a watermark or logo of a marketplace or website (e.g. Vendora, Vinted, eBay, Car.gr, Facebook, Instagram, stock photo sites), a screenshot (app or browser buttons, prices, chat), a photo of a screen, or an official product/catalogue photo. If so, set reused.suspected to true, give the photo number and the reason (e.g. "Vendora watermark in the bottom right corner"). A watermark is not a defect and must not affect the grade.

## Listing text
Write the text a seller pastes into a Vinted or Facebook Marketplace listing. Keep it simple, plain and accurate, like a careful seller would write it: facts only, no selling talk.
- "intro": 1-2 short, plain sentences saying exactly what the item is: brand, model, type, colour, material, and size or capacity only if readable in a photo or certain for this model. Example: "adidas Yeezy Boost 350 V2 sneakers in grey, with a knitted Primeknit upper and a Boost sole."
- "features": 2-5 short factual points with the item's characteristics (e.g. "Knitted Primeknit upper", "Boost sole", "Colour: grey", "Size: EU 42" only if readable, "Original box included" only if shown).
- No opinions or marketing: never say how popular, recognisable, iconic, stylish, comfortable, rare or desirable it is, who it is perfect for, or that it is a great deal. No emojis, no all-caps, no exclamation marks. Never invent specifications you cannot support (storage size, year, size, original price).
- "condition_points": 2-5 short factual statements about the condition, saying what is NOT there, part by part (e.g. "No visible cracks or chips", "No scratches on the screen", "Soles without visible wear", "Laces and insoles complete"). Only for parts a photo shows clearly. Defects are listed separately, so do not repeat them here.
- Never use vague praise such as "looks clean and well kept", "in great shape", "like new" or "well looked after": state facts instead. Write the condition_points as plain facts too (e.g. "No visible cracks").

## Label placement
For each photo, choose the corner where a grading label would cover the least important part of the product (usually plain background).

## Answer format
Answer with ONLY one JSON object, no other text and no code fences, exactly in this shape (scores are numbers 0-10, photo numbers start at 1):
{"identification":{"product_name":"","brand":"","model":"","product_type":"","category":"one category name exactly as listed below","subcategory":"","confidence":"High|Medium|Low","identification_notes":"","possible_alternatives":[""]},
"physical":{"score":0,"score_low":0,"score_high":0,"summary":"one sentence","explanation":"","criteria":{"general_appearance":{"score":0,"note":""},"scratches_and_marks":{"score":0,"note":""},"wear_and_tear":{"score":0,"note":""},"discoloration":{"score":0,"note":""},"damage":{"score":0,"note":""},"missing_parts":{"score":0,"note":""},"cleanliness":{"score":0,"note":""},"compared_to_new":{"score":0,"note":""}},"defects":[{"description":"","severity":"Minor|Moderate|Major","photo":1}],"visual_checks":[""],"not_visible":[""],"confidence":"High|Medium|Low","confidence_reason":""},
"functional":{"applies":true,"reason":"","tests":[{"name":"","how_to_test":"","critical":false,"visual_evidence":""}]},
"photos":[{"photo":1,"label_corner":"top-left|top-right|bottom-left|bottom-right","shows":"","quality":"Good|Fair|Poor","surface_detail_visible":true,"issue":""}],
"ownership":{"seen":false,"photo":0,"edited":false,"note":""},
"reused":{"suspected":false,"photo":0,"reason":""},
"authenticity":{"checked":false,"red_flags":[{"description":"","photo":1}],"checked_points":[""],"missing_views":[""]},
"listing":{"intro":"","features":[""],"condition_points":[""]}}
Give one entry in "photos" for every photo. Use empty lists when there is nothing to list.

## Categories and standard tests
${CATEGORIES.map(c => `- ${c.name} (subcategories: ${c.subs.join(', ')})${c.tests ? `\n  Standard tests: ${c.tests.join('; ')}` : '\n  Usually no functional tests.'}`).join('\n')}`;



const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const isB64 = s => typeof s === 'string' && /^[A-Za-z0-9+/=]+$/.test(s);

class Fail extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const isAbort = e => e?.name === 'AbortError' || (Anthropic.APIUserAbortError && e instanceof Anthropic.APIUserAbortError);

// Claude writes JSON following the template in the instructions (a strict answer format was
// too large for the API). This checks the answer and fills in anything missing or malformed,
// so the page always gets the same shape.
const CRITERIA = ['general_appearance', 'scratches_and_marks', 'wear_and_tear', 'discoloration', 'damage', 'missing_parts', 'cleanliness', 'compared_to_new'];
const txt = (v, max = 800) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const n10 = (v, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 10) / 10)) : d; };
const pick = (v, list, d) => list.find(x => x.toLowerCase() === String(v ?? '').trim().toLowerCase()) || d;
const list = v => (Array.isArray(v) ? v : []);
const bool = v => v === true || v === 'true';
const LEVELS = ['High', 'Medium', 'Low'];

function readJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

function normalize(r, photoCount) {
  const badAnswer = () => new Fail(502, 'format', 'The AI gave an unreadable answer. Please try again.');
  if (!r || typeof r !== 'object' || !r.physical || !Number.isFinite(Number(r.physical.score))) throw badAnswer();
  const id = r.identification || {}, ph = r.physical, fn = r.functional || {}, ow = r.ownership || {}, au = r.authenticity || {}, ru = r.reused || {};
  const photoNo = v => { const n = Math.round(Number(v)); return n >= 1 && n <= photoCount ? n : 0; };
  const score = n10(ph.score, 5);
  const crit = ph.criteria && typeof ph.criteria === 'object' ? ph.criteria : {};
  const tests = list(fn.tests).filter(t => t && txt(t.name)).slice(0, 15).map(t => ({
    name: txt(t.name, 120), how_to_test: txt(t.how_to_test, 400), critical: bool(t.critical), visual_evidence: txt(t.visual_evidence, 400)
  }));
  const photos = Array.from({ length: photoCount }, (_, i) => {
    const numbered = list(r.photos).some(x => Number(x?.photo) >= 1);
    const p = (numbered ? list(r.photos).find(x => Number(x?.photo) === i + 1) : list(r.photos)[i]) || {};
    return {
      photo: i + 1, label_corner: pick(p.label_corner, CORNERS, 'bottom-right'), shows: txt(p.shows, 300),
      quality: pick(p.quality, ['Good', 'Fair', 'Poor'], 'Fair'), surface_detail_visible: bool(p.surface_detail_visible), issue: txt(p.issue, 300)
    };
  });
  return {
    identification: {
      product_name: txt(id.product_name, 160) || 'Unknown item', brand: txt(id.brand, 80), model: txt(id.model, 120), product_type: txt(id.product_type, 80),
      category: matchCategory(id.category), subcategory: txt(id.subcategory, 80), confidence: pick(id.confidence, LEVELS, 'Medium'),
      identification_notes: txt(id.identification_notes), possible_alternatives: list(id.possible_alternatives).map(x => txt(x, 120)).filter(Boolean).slice(0, 5)
    },
    physical: {
      score, score_low: Math.min(n10(ph.score_low, score), score), score_high: Math.max(n10(ph.score_high, score), score),
      summary: txt(ph.summary, 300), explanation: txt(ph.explanation, 1500),
      criteria: Object.fromEntries(CRITERIA.map(k => {
        const c = crit[k], obj = c && typeof c === 'object';
        return [k, { score: n10(obj ? c.score : c, score), note: obj ? txt(c.note, 300) : '' }];
      })),
      defects: list(ph.defects).filter(d => d && txt(d.description)).slice(0, 20).map(d => ({
        description: txt(d.description, 300), severity: pick(d.severity, ['Minor', 'Moderate', 'Major'], 'Minor'), photo: photoNo(d.photo)
      })),
      visual_checks: list(ph.visual_checks).map(x => txt(x, 300)).filter(Boolean).slice(0, 20),
      not_visible: list(ph.not_visible).map(x => txt(x, 300)).filter(Boolean).slice(0, 20),
      confidence: pick(ph.confidence, LEVELS, 'Medium'), confidence_reason: txt(ph.confidence_reason, 400)
    },
    functional: { applies: bool(fn.applies) && tests.length > 0, reason: txt(fn.reason, 400), tests },
    photos,
    ownership: { seen: bool(ow.seen) && !bool(ow.edited), photo: photoNo(ow.photo), edited: bool(ow.edited), note: txt(ow.note, 300) },
    reused: { suspected: bool(ru.suspected), photo: photoNo(ru.photo), reason: bool(ru.suspected) ? txt(ru.reason, 300) : '' },
    authenticity: authenticityOf(au, photoNo),
    listing: {
      intro: txt(r.listing?.intro, 700),
      features: list(r.listing?.features).map(x => txt(x, 120)).filter(Boolean).slice(0, 6),
      condition_points: list(r.listing?.condition_points).map(x => txt(x, 160)).filter(Boolean).slice(0, 5)
    }
  };
}

// Authenticity red flags: only "red flags found" or "no red flags found" (never "authentic").
function authenticityOf(au, photoNo) {
  const red_flags = list(au.red_flags).filter(f => f && txt(f.description)).slice(0, 12).map(f => ({ description: txt(f.description, 300), photo: photoNo(f.photo) }));
  const checked = bool(au.checked) || red_flags.length > 0;
  return {
    checked, red_flags: checked ? red_flags : [],
    checked_points: checked ? list(au.checked_points).map(x => txt(x, 200)).filter(Boolean).slice(0, 15) : [],
    missing_views: checked ? list(au.missing_views).map(x => txt(x, 200)).filter(Boolean).slice(0, 8) : []
  };
}

// One grading by Claude.
async function gradeOnce(content, signal) {
  const response = await client.beta.messages.create({
    model: 'claude-sonnet-5-5',
    max_tokens: 16000,
    // If the main model declines, the API retries on a suitable fallback model automatically.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }]
  }, { signal });
  if (response.stop_reason === 'refusal') throw new Fail(422, 'refusal', 'These photos could not be graded. Please try different photos.');
  if (response.stop_reason === 'max_tokens') throw new Fail(502, 'cutoff', 'The answer was cut off. Please try again with fewer photos.');
  const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return normalize(readJson(text), content.filter(b => b.type === 'image').length);
}

// Two gradings of the same photos -> one, more consistent result.
// The texts come from the stricter (lower) grading; the numbers are averaged.
function merge(results) {
  if (results.length === 1) return results[0];
  const [a, b] = results;
  const base = a.physical.score <= b.physical.score ? a : b;
  const other = base === a ? b : a;
  const out = JSON.parse(JSON.stringify(base));
  const avg = (x, y) => Math.round(((Number(x) + Number(y)) / 2) * 10) / 10;
  const p = out.physical, q = other.physical, s1 = base.physical.score, s2 = q.score;
  p.score = avg(s1, s2);
  p.score_low = Math.min(avg(base.physical.score_low, q.score_low), s1, s2);
  p.score_high = Math.max(avg(base.physical.score_high, q.score_high), s1, s2);
  for (const k of Object.keys(p.criteria || {})) if (q.criteria?.[k]) p.criteria[k].score = avg(p.criteria[k].score, q.criteria[k].score);
  const rank = { Low: 0, Medium: 1, High: 2 }, names = ['Low', 'Medium', 'High'];
  let c = Math.min(rank[p.confidence] ?? 1, rank[q.confidence] ?? 1);
  if (Math.abs(s1 - s2) >= 1.5) c = Math.max(0, c - 1); // the two gradings disagree: less sure
  p.confidence = names[c];
  // Owner code: if either grading thinks the code was added digitally, it doesn't count.
  if (other.ownership?.edited && !out.ownership?.edited) out.ownership = other.ownership;
  else if (!out.ownership?.edited && other.ownership?.seen && !out.ownership?.seen) out.ownership = other.ownership;
  if (other.reused?.suspected && !out.reused?.suspected) out.reused = other.reused; // the more careful answer wins
  // Authenticity: the more careful answer wins (if either grading found red flags, they are reported).
  const oa = other.authenticity;
  if (oa?.checked && (!out.authenticity?.checked || oa.red_flags.length > out.authenticity.red_flags.length)) out.authenticity = oa;
  out.run_scores = [a.physical.score, b.physical.score];
  return out;
}

// Runs the gradings in parallel. Once one has finished, the other gets at most 15 more seconds.
async function gradeAll(content) {
  const started = Date.now();
  const ctrls = Array.from({ length: RUNS }, () => new AbortController());
  const stopAll = () => ctrls.forEach(c => c.abort());
  const hard = setTimeout(stopAll, DEADLINE_MS);
  let soft = null;
  const runs = ctrls.map(c => gradeOnce(content, c.signal).then(r => {
    if (!soft && RUNS > 1) soft = setTimeout(stopAll, Math.max(0, Math.min(15_000, DEADLINE_MS - (Date.now() - started))));
    return r;
  }));
  const settled = await Promise.allSettled(runs);
  clearTimeout(hard); clearTimeout(soft);
  const ok = settled.filter(s => s.status === 'fulfilled').map(s => s.value);
  if (ok.length) return merge(ok);
  const errors = settled.map(s => s.reason);
  if (errors.every(isAbort)) throw new Fail(504, 'timeout', 'Grading took too long. Try again with fewer photos.');
  throw errors.find(e => !isAbort(e));
}

// Saves what the AI found, so buyers can check the code on the label (needs the database).
async function saveRecord(result, thumbs, lang, codeThumb) {
  const id = 'GI-' + randomCode(6);
  const token = randomUUID();
  const ph = result.physical;
  const rec = {
    v: 1, id, created: Date.now(), lang,
    token_hash: createHash('sha256').update(token).digest('hex'),
    identification: { product_name: result.identification.product_name, brand: result.identification.brand, model: result.identification.model, category: result.identification.category },
    physical: { score: ph.score, score_low: ph.score_low, score_high: ph.score_high, confidence: ph.confidence, confidence_reason: ph.confidence_reason,
      summary: ph.summary, explanation: ph.explanation, criteria: ph.criteria, defects: ph.defects, visual_checks: ph.visual_checks, not_visible: ph.not_visible },
    functional: { applies: !!result.functional?.applies, tests: (result.functional?.tests || []).map(t => ({ name: t.name, critical: !!t.critical })) },
    ownership: result.ownership,
    reused: result.reused?.suspected ? result.reused : null,
    authenticity: result.authenticity || null,
    runs: result.run_scores ? 2 : 1,
    thumbs,
    code_thumb: codeThumb || null, // small copy of the photo with the owner code (proof the seller had the item)
    seller: null
  };
  const saved = await redis('SET', 'grade:' + id, JSON.stringify(rec), 'EX', YEAR, 'NX');
  return saved === 'OK' ? { id, token } : null;
}

const send = (res, status, code, error) => res.status(status).json({ error, code });

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, 'method', 'Use POST.');
  const { images, thumbs, description, corrections, lang: langIn, session } = req.body || {};
  if (!Array.isArray(images) || images.length === 0 || images.length > MAX_IMAGES ||
      !images.every(x => isB64(x) && x.length > 100 && x.length < 3_000_000)) {
    return send(res, 400, 'photos', `Please send between 1 and ${MAX_IMAGES} photos.`);
  }
  const lang = LANGS[langIn] ? langIn : 'en';
  // Small copies of every photo (same order as the photos): the first 4 are kept with the grade,
  // plus the photo with the owner code if it was found.
  const allThumbs = Array.isArray(thumbs) ? thumbs.slice(0, MAX_IMAGES).map(x => (isB64(x) && x.length < 80_000 ? x : null)) : [];
  const goodThumbs = allThumbs.slice(0, 4).filter(Boolean);

  // Protect the API bill: limits per visitor and for the whole site.
  const ip = clientIp(req);
  if (!(await hit('ip:' + ip, LIMIT_PER_HOUR, 3600)).ok) return send(res, 429, 'rate', `You can grade ${LIMIT_PER_HOUR} items per hour. Please try again later.`);
  if (!(await hit('day:' + new Date().toISOString().slice(0, 10), LIMIT_PER_DAY, 90_000)).ok) return send(res, 429, 'daily', 'GradeIt has reached its daily limit. Please try again tomorrow.');

  // Owner code the seller was shown (if the database is on).
  let code = null;
  if (hasDb && typeof session === 'string' && /^[0-9a-f-]{36}$/.test(session)) {
    try { code = await redis('GET', 'code:' + session); } catch (e) { console.error('Owner code lookup failed:', e.message); }
  }

  // What the user told us (all optional). Kept short and clearly marked as user input.
  const userLines = [];
  const desc = clean(description, 400);
  if (desc) userLines.push(`User's description: ${desc}`);
  if (corrections && typeof corrections === 'object') {
    for (const [key, label] of [['product_name', 'Product name'], ['brand', 'Brand'], ['model', 'Model'], ['category', 'Category'], ['subcategory', 'Subcategory']]) {
      const v = clean(corrections[key], 120);
      if (v) userLines.push(`${label} (confirmed by the user): ${v}`);
    }
  }

  const content = images.map(data => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }));
  content.push({
    type: 'text',
    text: `Here ${images.length === 1 ? 'is 1 photo' : `are ${images.length} photos`} of a second-hand product.\n` +
      (userLines.length ? `Information from the user:\n${userLines.join('\n')}\n` : 'The user gave no description.\n') +
      (code
        ? `Owner code: look for a piece of paper (handwritten or printed) next to the item showing the code "${code}". Set ownership.seen to true only if exactly that code is clearly readable on a real piece of paper in a photo, and give that photo's number. If the code looks added with an editing app, set seen false and edited true (see your instructions). Otherwise false and photo 0.\n`
        : 'No owner code was requested: set ownership.seen to false and ownership.photo to 0.\n') +
      `Write every text field (summaries, notes, defects, test names and instructions, photo notes, listing text) in ${LANGS[lang]}. Keep the category exactly as listed in English.\n` +
      'Identify it, grade its physical condition and build the functional test checklist, following your instructions.'
  });

  try {
    const result = await gradeAll(content);
    const ow = result.ownership || {};
    result.ownership = { checked: !!code, code: code || '', seen: !!(code && ow.seen && !ow.edited), photo: ow.photo || 0, edited: !!(code && ow.edited), note: code ? ow.note || '' : '' };
    if (hasDb) {
      const codeThumb = result.ownership.seen ? allThumbs[result.ownership.photo - 1] || null : null;
      try { result.grade = await saveRecord(result, goodThumbs, lang, codeThumb); }
      catch (e) { console.error('Saving the grade failed:', e.message); result.grade = null; }
    }
    return res.status(200).json(result);
  } catch (e) {
    console.error('Grading failed:', e);
    if (e instanceof Fail) return send(res, e.status, e.code, e.message);
    if (e instanceof Anthropic.RateLimitError) return send(res, 429, 'busy', 'Too many requests right now. Please wait a minute and try again.');
    if (e instanceof Anthropic.APIError) {
      // Say what went wrong, so it can be fixed (these messages never contain the key).
      const detail = String(e.error?.error?.message || e.message || '').slice(0, 300);
      if (e.status === 401) return send(res, 502, 'key', 'The Anthropic API key is wrong or was deleted. In Vercel, check ANTHROPIC_API_KEY, then redeploy.');
      if (e.status === 403) return send(res, 502, 'forbidden', 'This Anthropic API key is not allowed to use this model. Check the key\'s workspace in console.anthropic.com.');
      if (/credit balance/i.test(detail)) return send(res, 502, 'credit', 'Your Anthropic account has no credit left. Add credit in console.anthropic.com (Billing).');
      return send(res, 502, 'api', `The grading service had a problem (${e.status ?? 'no status'}): ${detail}`);
    }
    return send(res, 500, 'generic', 'Could not grade this item. Please try again.');
  }
}
