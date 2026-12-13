// GradeIt scoring and grade colours, shared by the page (index.html), the check page (check.html)
// and the server (api/), so a grade is calculated the same way everywhere.
(function () {
  // Grade colours 0-10. c1/c2 = gradient, ink = text on the colour, light = dark text needed,
  // line = outline (for colours that would disappear on white or black), accent = highlight on dark labels.
  const TIERS = [
    { c1: '#000000', c2: '#000000', ink: '#FFFFFF', line: '#6B6B6B', accent: '#BDBDBD' }, // 0 Black
    { c1: '#333333', c2: '#2A2A2A', ink: '#FFFFFF', line: '#6E6E6E', accent: '#A8A8A8' }, // 1 Almost black
    { c1: '#595959', c2: '#4C4C4C', ink: '#FFFFFF', accent: '#B0B0B0' },                  // 2 Very dark grey
    { c1: '#808080', c2: '#727272', ink: '#FFFFFF' },                                     // 3 Dark grey
    { c1: '#9D9D9D', c2: '#8E8E8E', ink: '#111111', light: true },                        // 4 Grey
    { c1: '#FFFFFF', c2: '#EFEFEF', ink: '#111111', light: true, line: '#C8C8C8' },       // 5 White
    { c1: '#1EFF00', c2: '#1AD600', ink: '#062400', light: true },                        // 6 Green
    { c1: '#0070DD', c2: '#0060BD', ink: '#FFFFFF' },                                     // 7 Blue
    { c1: '#A335EE', c2: '#9128D8', ink: '#FFFFFF' },                                     // 8 Purple
    { c1: '#FF8000', c2: '#EC7400', ink: '#1F0F00', light: true },                        // 9 Orange
    { c1: '#E6CC80', c2: '#D6B968', ink: '#2A1F05', light: true, line: '#F3E5B5' }        // 10 Light gold
  ];

  const clamp10 = n => Math.max(0, Math.min(10, Number(n) || 0));
  const half = n => Math.round(clamp10(n) * 2) / 2; // grades are rounded to the nearest 0.5

  // Functional score from the tests the seller marked. Critical tests count three times.
  function functionalResult(tests, on) {
    if (!on || !tests || !tests.length) return null;
    const w = t => (t.critical ? 3 : 1);
    const tested = tests.filter(t => t.status === 'passed' || t.status === 'failed');
    const passed = tested.filter(t => t.status === 'passed');
    const failedCritical = tested.filter(t => t.status === 'failed' && t.critical).length;
    const testedW = tested.reduce((s, t) => s + w(t), 0);
    const passedW = passed.reduce((s, t) => s + w(t), 0);
    let score = testedW ? 10 * passedW / testedW : null;
    if (score != null && failedCritical) score = Math.min(score, 3);
    return {
      score: score == null ? null : half(score), tested: tested.length, total: tests.length,
      passed: passed.length, failed: tested.length - passed.length, failedCritical
    };
  }

  // Physical + functional -> overall.
  function combine(P, fr) {
    if (!fr) return { overall: half(P), status: 'physical' };
    if (fr.score == null) return { overall: half(P), status: 'unverified' };
    const avg = (P + fr.score) / 2;
    const weaker = Math.min(P, fr.score);
    const cap = weaker + 2; // the weaker side limits the grade
    let overall = avg, capped = false;
    if (overall > cap) { overall = cap; capped = true; }
    const crit = fr.failedCritical > 0;
    if (crit) overall = Math.min(overall, 4);
    const status = fr.tested < fr.total ? 'partial' : fr.failed ? 'tested' : 'verified';
    return { overall: half(overall), status, avg, weaker, cap, capped, crit };
  }

  // The full grade: physical (from the AI) + the seller's tests.
  function grade(physical, tests, on) {
    const P = half(physical.score);
    const fr = functionalResult(tests, on);
    const main = combine(P, fr);
    const lo = Math.min(P, half(physical.score_low ?? P)), hi = Math.max(P, half(physical.score_high ?? P));
    const low = combine(lo, fr).overall, high = combine(hi, fr).overall;
    const uncertain = physical.confidence === 'Low' || hi - lo >= 2;
    return { ...main, P, fr, low, high, uncertain, tierIndex: Math.floor(main.overall) };
  }

  globalThis.GRADEIT_SCORING = { TIERS, clamp10, half, functionalResult, combine, grade };
})();
