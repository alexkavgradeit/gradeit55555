// Day / dark mode button, next to the language flags on every page.
// The choice is kept on this device; with no choice, the page follows the computer's own setting.
(() => {
  const KEY = 'gradeit-theme', root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved; // set before the page draws, so it never flashes

  // Every button on every page: a quick, smooth "pressed" look when clicked or tapped.
  // On a computer, pointing at the Analyse button or the logo shows a ring in the logo colours that slowly
  // turns (one turn every 6 seconds). Other buttons have no ring.
  const RING = 'conic-gradient(from var(--gi-spin),#ffbf13,#1eff01,#00decd,#008bff,#6b29fe,#a719fa,#e11dd3,#fe2173,#ff5526,#ffbf13)';
  const BTN = "#analyse,#restart"; // the buttons that get the colour ring (plus the logo)
  const press = document.createElement('style');
  press.textContent =
    "@property --gi-spin{syntax:'<angle>';inherits:false;initial-value:0deg}" +
    '@keyframes gi-spin{to{--gi-spin:360deg}}' +
    `:where(${BTN}){position:relative}` + // low priority, so buttons placed elsewhere on purpose keep their place
    // The ring lies exactly over the button's own edge (--gi-b = edge thickness), so the edge never shows beside it.
    `:where(${BTN}){--gi-b:1px}` +
    ':where(.drop,.layouts button[aria-checked="true"]){--gi-b:2px}' +
    ':where(#restart){--gi-b:2px}' + // the start-over button has a thicker edge
    // It reaches 1px past the edge, and the edge itself turns invisible on hover, so no trace of it shows.
    `:where(${BTN})::before{content:"";position:absolute;inset:calc(-1 * var(--gi-b) - 1px);border-radius:inherit;padding:calc(var(--gi-b) + 2px);pointer-events:none;z-index:1;` +
      `background:${RING};` +
      '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;' +
      'mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);' +
      'opacity:0;transition:opacity .5s ease;animation:gi-spin 6s linear infinite;animation-play-state:paused}' +
    '@media (hover:hover){' +
      `:where(${BTN}):hover:not(:disabled)::before{opacity:1;animation-play-state:running}` +
      `:is(${BTN}):hover:not(:disabled){border-color:transparent!important}` +
      ':where(a.home:has(.logo)):hover::before{opacity:1;animation-play-state:running}' +
    '}' +
    // The logo in the header gets the same ring, as a circle around it.
    ':where(a.home:has(.logo)){position:relative;border-radius:50%}' +
    `:where(a.home:has(.logo))::before{content:"";position:absolute;inset:-5px;border-radius:50%;padding:2.5px;pointer-events:none;background:${RING};` +
      '-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;' +
      'mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);' +
      'opacity:0;transition:opacity .5s ease;animation:gi-spin 6s linear infinite;animation-play-state:paused}' +
    'button,.secondary,.drop,a.home{-webkit-tap-highlight-color:transparent;' +
      'transition:transform .3s cubic-bezier(.2,.8,.3,1),background-color .25s ease,border-color .25s ease,color .25s ease,box-shadow .25s ease,filter .25s ease,opacity .25s ease}' +
    'button:active:not(:disabled),.secondary:active,a.home:active{transform:scale(.95);transition-duration:.14s}' +
    '.primary:active:not(:disabled){transform:scale(.98);filter:brightness(.88)}' +
    '.drop:active{transform:scale(.99)}' +
    '.primary:hover:not(:disabled){filter:brightness(1.15)}' +
    '.secondary:active:not(:disabled),.layouts button:active,.seg3 button:active,.flagbtn:active,.themebtn:active,.alts button:active{filter:brightness(.92)}' +
    '@media (prefers-reduced-motion:reduce){button,.secondary,.drop,a.home{transition-property:background-color,border-color,color,filter,opacity}}' +
    // Day/dark switch. Every part uses the same timing, so the whole page changes together.
    // Browsers with page fades: one slow cross-fade of the whole page.
    '.theme-instant *,.theme-instant *::before,.theme-instant *::after{transition:none!important}' +
    '::view-transition-old(root),::view-transition-new(root){animation-duration:.7s;animation-timing-function:cubic-bezier(.4,0,.2,1)}' +
    // Other browsers: every colour on the page fades over the same 0.7 seconds.
    '.theme-fade,.theme-fade *,.theme-fade *::before,.theme-fade *::after{transition:background-color .7s cubic-bezier(.4,0,.2,1),color .7s cubic-bezier(.4,0,.2,1),border-color .7s cubic-bezier(.4,0,.2,1),box-shadow .7s cubic-bezier(.4,0,.2,1),fill .7s cubic-bezier(.4,0,.2,1),stroke .7s cubic-bezier(.4,0,.2,1)!important}';
  document.head.append(press);
  const sys = matchMedia('(prefers-color-scheme: dark)');
  const now = () => root.dataset.theme || (sys.matches ? 'dark' : 'light');
  const NAMES = {
    en: ['Switch to dark mode', 'Switch to day mode'], el: ['Σκοτεινή λειτουργία', 'Φωτεινή λειτουργία'],
    fr: ['Passer en mode sombre', 'Passer en mode clair'], es: ['Cambiar a modo oscuro', 'Cambiar a modo claro'],
    it: ['Passa alla modalità scura', 'Passa alla modalità chiara'], de: ['Dunkelmodus einschalten', 'Hellmodus einschalten'],
    pl: ['Włącz tryb ciemny', 'Włącz tryb jasny']
  };
  const MOON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>';
  const SUN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.2M12 19.8V22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2 12h2.2M19.8 12H22M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
  function init() {
    const btn = document.getElementById('theme'); if (!btn) return;
    const css = document.createElement('style');
    css.textContent = '.tools{display:flex;align-items:center;gap:8px}' +
      '.themebtn{display:grid;place-items:center;width:40px;height:33px;padding:0;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer}' +
      '.themebtn:hover{border-color:var(--text)}';
    document.head.append(css);
    const draw = () => {
      const dark = now() === 'dark', n = NAMES[(root.lang || 'en').slice(0, 2)] || NAMES.en;
      btn.innerHTML = dark ? SUN : MOON; // shows what a click switches to
      btn.title = n[dark ? 1 : 0]; btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', String(dark));
    };
    btn.onclick = () => {
      const next = now() === 'dark' ? 'light' : 'dark';
      // A colour fade moves nothing on screen, so it is kept even when "Reduce motion" is on.
      const pageFade = !!document.startViewTransition;
      const mode = pageFade ? 'theme-instant' : 'theme-fade';
      const apply = () => {
        clearTimeout(btn.fadeTimer);
        root.classList.remove('theme-instant', 'theme-fade');
        root.classList.add(mode);
        void getComputedStyle(document.body).backgroundColor; // start every part from the same moment
        root.dataset.theme = next;
        try { localStorage.setItem(KEY, next); } catch {}
        draw();
        btn.fadeTimer = setTimeout(() => root.classList.remove(mode), mode === 'theme-fade' ? 750 : 50);
      };
      if (pageFade) document.startViewTransition(apply); else apply();
    };
    sys.addEventListener?.('change', draw);
    new MutationObserver(draw).observe(root, { attributes: true, attributeFilter: ['lang'] }); // label follows the language
    draw();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
