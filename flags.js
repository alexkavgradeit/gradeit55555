// Turns the language menu (<select id="lang">) into a flag picker. Used by every page.
// The hidden <select> still does the work: picking a flag sets its value and fires "change".
(function () {
  const UK = '<svg viewBox="0 0 60 30" preserveAspectRatio="xMidYMid slice"><clipPath id="fl-t"><path d="M30,15h30v15zv15h-30zh-30v-15zv-15h30z"/></clipPath><path d="M0,0v30h60v-30z" fill="#012169"/><path d="M0,0L60,30M60,0L0,30" stroke="#fff" stroke-width="6"/><path d="M0,0L60,30M60,0L0,30" clip-path="url(#fl-t)" stroke="#C8102E" stroke-width="4"/><path d="M30,0v30M0,15h60" stroke="#fff" stroke-width="10"/><path d="M30,0v30M0,15h60" stroke="#C8102E" stroke-width="6"/></svg>';
  const v3 = (a, b, c) => `<svg viewBox="0 0 3 2" preserveAspectRatio="none"><rect width="1" height="2" fill="${a}"/><rect x="1" width="1" height="2" fill="${b}"/><rect x="2" width="1" height="2" fill="${c}"/></svg>`;
  const FLAGS = {
    en: UK,
    fr: v3('#002654', '#fff', '#CE1126'),
    es: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><rect width="3" height="2" fill="#AA151B"/><rect y=".5" width="3" height="1" fill="#F1BF00"/></svg>',
    it: v3('#009246', '#fff', '#CE2B37'),
    de: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><rect width="3" height="2" fill="#FFCE00"/><rect width="3" height="1.333" fill="#DD0000"/><rect width="3" height=".667" fill="#000"/></svg>',
    pl: '<svg viewBox="0 0 3 2" preserveAspectRatio="none"><rect width="3" height="2" fill="#DC143C"/><rect width="3" height="1" fill="#fff"/></svg>',
    el: '<svg viewBox="0 0 27 18" preserveAspectRatio="none"><rect width="27" height="18" fill="#0D5EAF"/><path d="M0,3h27M0,7h27M0,11h27M0,15h27" stroke="#fff" stroke-width="2"/><rect width="10" height="10" fill="#0D5EAF"/><path d="M5,0v10M0,5h10" stroke="#fff" stroke-width="2"/></svg>'
  };

  const css = document.createElement('style');
  css.textContent = `
.flagpick{position:relative;flex:none}
.flagpick select{display:none!important}
.flag{display:block;width:28px;height:19px;border-radius:4px;overflow:hidden;box-shadow:0 0 0 1px rgba(0,0,0,.18)}
.flag svg{display:block;width:100%;height:100%}
.flagbtn{display:flex;align-items:center;justify-content:center;padding:6px;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--text);cursor:pointer}
.flagmenu{position:absolute;left:50%;transform:translateX(-50%);top:calc(100% + 6px);z-index:50;display:grid;justify-items:center;gap:4px;padding:6px;background:var(--surface);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.18)}
.flagbtn:hover,.flagbtn[aria-expanded="true"]{border-color:var(--text)}
.flagmenu[hidden]{display:none}
.flagmenu button{padding:6px;border:0;border-radius:8px;background:none;cursor:pointer;line-height:0}
.flagmenu button:hover,.flagmenu button:focus-visible{background:var(--surface2,rgba(127,127,127,.15))}
.flagmenu button[aria-checked="true"]{box-shadow:inset 0 0 0 2px var(--text)}`;
  document.head.append(css);

  function upgrade(sel) {
    const wrap = document.createElement('span'); wrap.className = 'flagpick';
    sel.replaceWith(wrap); wrap.append(sel);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'flagbtn'; btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div'); menu.className = 'flagmenu'; menu.hidden = true; menu.setAttribute('role', 'radiogroup');
    wrap.append(btn, menu);
    const nameOf = v => [...sel.options].find(o => o.value === v)?.textContent || v;
    const flag = v => `<span class="flag" aria-hidden="true">${FLAGS[v] || ''}</span>`;
    function sync() {
      if (btn.dataset.v !== sel.value) { btn.innerHTML = flag(sel.value); btn.dataset.v = sel.value; } // redraw only when the language changes
      btn.setAttribute('aria-label', (sel.getAttribute('aria-label') || 'Language') + ': ' + nameOf(sel.value));
      btn.title = nameOf(sel.value);
      menu.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.v === sel.value)));
    }
    function build() {
      menu.textContent = '';
      [...sel.options].forEach(o => {
        const b = document.createElement('button'); b.type = 'button'; b.dataset.v = o.value; b.setAttribute('role', 'radio');
        b.innerHTML = flag(o.value); b.title = o.textContent; b.setAttribute('aria-label', o.textContent);
        b.onclick = () => { close(); if (sel.value !== o.value) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); } sync(); btn.focus(); };
        menu.append(b);
      });
      sync();
    }
    const open = () => { build(); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); (menu.querySelector('[aria-checked="true"]') || menu.firstChild)?.focus(); };
    function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    btn.onclick = () => (menu.hidden ? open() : close());
    document.addEventListener('click', e => { if (!e.composedPath().includes(wrap)) close(); }); // the click path still counts if the flag was redrawn
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { close(); btn.focus(); } });
    sel.addEventListener('change', sync);
    build();
    // The page may change the language (or its label) itself, e.g. after reading the saved choice.
    new MutationObserver(sync).observe(sel, { attributes: true, childList: true });
    setTimeout(sync, 0);
  }
  const go = () => { const s = document.getElementById('lang'); if (s && !s.closest('.flagpick')) upgrade(s); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
