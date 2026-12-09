/* Client lifecycle. Loaded once (module); survives client-side navigation.
   mount() runs on first load and after every swap; unmount() runs before every swap.
   Both are idempotent. Persistent singletons: Lenis, the GL stage. */
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';
import { initHdc } from './hdc';
import { trackProgress } from './track';

gsap.registerPlugin(SplitText, ScrambleTextPlugin);

declare global {
  interface Window {
    __albruhApp?: boolean;
  }
}

const root = document.documentElement;
const motionOff = () => root.classList.contains('motion-off');
const canHover = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

let lenis: Lenis | null = null;
let stage: import('../gl/stage').Stage | null = null;
let stagePromise: Promise<void> | null = null;
let mounted = false;
let firstLoad = true;
let ac: AbortController | null = null;
let cleanups: Array<() => void> = [];
let navType: string = 'push';
let pendingSwap = false;
let bootGen = 0;

/* ---------------------------------------------------------------- persistent pieces */
function startLenis() {
  if (lenis || motionOff()) return;
  lenis = new Lenis({ duration: 1.05, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), anchors: false, stopInertiaOnNavigate: true });
  const raf = (t: number) => {
    lenis?.raf(t);
    if (lenis) requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
}
function stopLenis() {
  lenis?.destroy();
  lenis = null;
}

function bootStage() {
  if (stage || stagePromise || !root.classList.contains('can-gl') || motionOff()) return;
  const gen = ++bootGen;
  const go = () => {
    if (gen !== bootGen || motionOff() || !root.classList.contains('can-gl')) return;
    stagePromise = import('../gl/stage').then(({ Stage }) => {
      if (gen !== bootGen || motionOff()) { stagePromise = null; return; }
      stage = Stage.boot();
      stage?.scan();
    });
  };
  // after LCP: idle, with a timer fallback
  if ('requestIdleCallback' in window) (window as any).requestIdleCallback(go, { timeout: 1500 });
  else setTimeout(go, 600);
}

/* ---------------------------------------------------------------- per-page effects */
function scrollToTarget(el: Element) {
  if (lenis) lenis.scrollTo(el as HTMLElement, { offset: -72 });
  else el.scrollIntoView({ behavior: motionOff() ? 'auto' : 'smooth', block: 'start' });
  const f = el as HTMLElement;
  if (!f.hasAttribute('tabindex')) f.setAttribute('tabindex', '-1');
  f.focus({ preventScroll: true });
}

function effAnchors(signal: AbortSignal) {
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const url = new URL(a.href, location.href);
      if (url.pathname !== location.pathname || !url.hash || a.classList.contains('skip')) return;
      const el = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (!el) return;
      e.preventDefault();
      closeMenu();
      scrollToTarget(el);
      history.replaceState(history.state, '', url.hash);
    },
    { signal, capture: true },
  );
}

function effReveal(signal: AbortSignal) {
  const els = document.querySelectorAll<HTMLElement>('[data-reveal]');
  if (!els.length) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) if (en.isIntersecting) {
        en.target.classList.add('is-in');
        io.unobserve(en.target);
      }
    },
    { rootMargin: '0px 0px -12% 0px' },
  );
  els.forEach((el) => io.observe(el));
  signal.addEventListener('abort', () => io.disconnect());
}

/* Real images develop from their 1-bit twin when they cross the reading line. */
function effDevelop(signal: AbortSignal) {
  const els = document.querySelectorAll<HTMLElement>('.develop');
  if (!els.length) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const el = en.target as HTMLElement;
        if (el.classList.contains('is-developed')) continue;
        el.style.setProperty('--dx', `${30 + Math.random() * 40}%`);
        el.style.setProperty('--dy', `${30 + Math.random() * 40}%`);
        gsap.fromTo(el, { '--dr': '0%' }, { '--dr': '150%', duration: 1.6, ease: 'power2.inOut', onComplete: () => el.classList.add('is-developed') });
        io.unobserve(el);
      }
    },
    { rootMargin: '-45% 0px -45% 0px' },
  );
  els.forEach((el) => io.observe(el));
  signal.addEventListener('abort', () => io.disconnect());
}

function effMagnetic(signal: AbortSignal) {
  if (!canHover()) return;
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.45, ease: 'power3' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.45, ease: 'power3' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - (r.left + r.width / 2)) * 0.28);
      yTo((e.clientY - (r.top + r.height / 2)) * 0.28);
    }, { signal });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, { x: 0, y: 0, duration: 0.8, ease: 'elastic.out(1, 0.4)' });
    }, { signal });
    signal.addEventListener('abort', () => gsap.set(el, { clearProps: 'transform' }));
  });
}

/* Headings split into lines on client-side navigation only (the first-load h1 stays static: it is the LCP). */
function effSplit(signal: AbortSignal) {
  if (firstLoad) return;
  const splits: SplitText[] = [];
  document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    const s = SplitText.create(el, { type: 'lines', mask: 'lines', aria: 'auto' });
    splits.push(s);
    gsap.from(s.lines, { yPercent: 105, duration: 1, ease: 'expo.out', stagger: 0.07, delay: 0.05 });
  });
  signal.addEventListener('abort', () => splits.forEach((s) => s.revert()));
}

/* Numerals decode when they scroll in. The real text stays in the DOM for assistive tech. */
function effScramble(signal: AbortSignal) {
  const els = document.querySelectorAll<HTMLElement>('[data-scramble]');
  if (!els.length) return;
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const el = en.target as HTMLElement;
      const text = el.dataset.scramble || el.textContent || '';
      gsap.to(el, { duration: 0.9, scrambleText: { text, chars: '0123456789·/', speed: 0.6 } });
      io.unobserve(el);
    }
  });
  els.forEach((el) => io.observe(el));
  signal.addEventListener('abort', () => io.disconnect());
}

/* Scroll progress of sticky tracks, exposed as --p (used by CSS fallbacks and captions). */
function effTracks(signal: AbortSignal) {
  const tracks = Array.from(document.querySelectorAll<HTMLElement>('[data-track]'));
  if (!tracks.length) return;
  let raf = 0;
  const update = () => {
    raf = 0;
    for (const t of tracks) {
      const p = trackProgress(t);
      t.style.setProperty('--p', p.toFixed(4));
      // once the scroll cue has faded out, take it out of hit-testing and the tab order
      const cue = t.querySelector<HTMLElement>('.hero__scroll');
      if (cue) cue.style.visibility = p > 0.17 ? 'hidden' : '';
    }
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener('scroll', on, { passive: true, signal });
  addEventListener('resize', on, { passive: true, signal });
  update();
}

/* Reading progress: the hairline under the nav, plus a small "03 Work 42%" readout once past the hero. */
function effProgress(signal: AbortSignal) {
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const meta = document.querySelector<HTMLElement>('[data-scrollmeta]');
  const num = meta?.querySelector<HTMLElement>('[data-sm-num]');
  const name = meta?.querySelector<HTMLElement>('[data-sm-name]');
  const pct = meta?.querySelector<HTMLElement>('[data-sm-pct]');
  const sections = Array.from(document.querySelectorAll<HTMLElement>('main section[id]'))
    .map((el) => {
      const head = el.querySelector('.section-head');
      const n = head?.querySelector('.num')?.textContent?.trim();
      const label = head?.querySelector('.name')?.textContent?.trim();
      return n && label ? { el, n, label } : null;
    })
    .filter((x): x is { el: HTMLElement; n: string; label: string } => !!x);
  let raf = 0;
  let last = '';
  const update = () => {
    raf = 0;
    const max = document.documentElement.scrollHeight - innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
    nav?.style.setProperty('--sp', p.toFixed(4));
    if (!meta) return;
    let cur: { n: string; label: string } | null = null;
    for (const s of sections) if (s.el.getBoundingClientRect().top <= innerHeight * 0.45) cur = s;
    meta.classList.toggle('is-on', !!cur && p < 0.995);
    const key = `${cur?.n}|${Math.round(p * 100)}`;
    if (key === last) return;
    last = key;
    if (cur && num && name) { num.textContent = cur.n; name.textContent = cur.label; }
    if (pct) pct.textContent = `${Math.round(p * 100)}%`;
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(update); };
  addEventListener('scroll', on, { passive: true, signal });
  addEventListener('resize', on, { passive: true, signal });
  signal.addEventListener('abort', () => { cancelAnimationFrame(raf); meta?.classList.remove('is-on'); });
  update();
}

/* Work cabinet: scroll picks the active entry; hover and focus preview one. */
function effCabinet(signal: AbortSignal) {
  const cab = document.querySelector<HTMLElement>('[data-cabinet]');
  if (!cab) return;
  const items = Array.from(cab.querySelectorAll<HTMLElement>('[data-cab-item]'));
  const slot = cab.querySelector<HTMLElement>('[data-gl="specimen"]');
  const poster = slot?.querySelector<HTMLImageElement>('.slot__poster');
  const detail = cab.querySelector<HTMLElement>('[data-cab-detail]');
  const track = cab.querySelector<HTMLElement>('[data-cab-track]');
  let active = -1;
  let hoverLock = false;
  const set = (i: number) => {
    if (i === active || i < 0 || i >= items.length) return;
    active = i;
    items.forEach((it, j) => it.toggleAttribute('data-active', j === i));
    const it = items[i];
    const spec = it.dataset.specimen!;
    if (slot) slot.dataset.specimen = spec;
    if (poster) poster.src = `/gl/specimens/${spec}.png`;
    // never re-render the detail panel while it holds keyboard focus
    if (detail && !detail.contains(document.activeElement)) {
      const tpl = it.querySelector('template');
      if (tpl) detail.replaceChildren(tpl.content.cloneNode(true));
    }
  };
  const fromScroll = () => {
    if (hoverLock || !track || !matchMedia('(min-width: 981px)').matches) return;
    const r = track.getBoundingClientRect();
    const span = r.height - innerHeight;
    const p = span > 0 ? Math.min(0.9999, Math.max(0, -r.top / span)) : 0;
    set(Math.floor(p * items.length));
  };
  items.forEach((it, i) => {
    const preview = () => { hoverLock = true; set(i); };
    it.addEventListener('pointerenter', preview, { signal });
    it.addEventListener('focusin', preview, { signal });
    it.addEventListener('pointerleave', () => { hoverLock = false; }, { signal });
    it.addEventListener('focusout', () => { hoverLock = false; }, { signal });
  });
  addEventListener('scroll', () => {
    if (cab.contains(document.activeElement)) return;
    hoverLock = false;
    fromScroll();
  }, { passive: true, signal });
  if (matchMedia('(min-width: 981px)').matches) {
    set(0);
    fromScroll();
  }
}

/* ---------------------------------------------------------------- menu + motion toggle */
function closeMenu() {
  const d = document.getElementById('menu') as HTMLDialogElement | null;
  if (d?.open) d.close();
  lenis?.start();
  document.querySelector('[data-menu-open]')?.setAttribute('aria-expanded', 'false');
}
function effMenu(signal: AbortSignal) {
  const d = document.getElementById('menu') as HTMLDialogElement | null;
  const open = document.querySelector<HTMLButtonElement>('[data-menu-open]');
  if (!d || !open) return;
  open.addEventListener('click', () => {
    d.showModal();
    lenis?.stop();
    open.setAttribute('aria-expanded', 'true');
  }, { signal });
  d.querySelector('[data-menu-close]')?.addEventListener('click', closeMenu, { signal });
  d.addEventListener('close', () => { lenis?.start(); open.setAttribute('aria-expanded', 'false'); }, { signal });
  d.querySelectorAll('[data-menu-link]').forEach((a) => a.addEventListener('click', () => closeMenu(), { signal }));
}

function syncMotionUi() {
  const off = motionOff();
  document.querySelectorAll<HTMLElement>('[data-motion-toggle]').forEach((b) => {
    b.setAttribute('aria-pressed', String(off));
    const l = b.querySelector('[data-motion-label]');
    if (l) l.textContent = off ? 'Motion off' : 'Motion on';
  });
}
function effMotionToggle(signal: AbortSignal) {
  syncMotionUi();
  document.querySelectorAll<HTMLElement>('[data-motion-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      const off = !motionOff();
      try { localStorage.setItem('motion', off ? 'off' : 'on'); } catch {}
      root.classList.toggle('motion-off', off);
      root.classList.toggle('motion-forced', !off);
      if (off) {
        bootGen++;
        stopLenis();
        stage?.teardown('motion off');
        stage = null;
        stagePromise = null;
        root.classList.remove('can-gl');
      } else {
        if ('WebGL2RenderingContext' in window) root.classList.add('can-gl');
        startLenis();
        if (window.__albruhStage === null) delete window.__albruhStage;
        bootStage();
        if (ac) {
          // start the effects that were skipped while motion was off
          effDevelop(ac.signal);
          effMagnetic(ac.signal);
          effScramble(ac.signal);
        }
      }
      syncMotionUi();
    }, { signal }),
  );
}

/* ---------------------------------------------------------------- mount / unmount */
function mount() {
  if (mounted) unmount();
  mounted = true;
  ac = new AbortController();
  const { signal } = ac;
  startLenis();
  effAnchors(signal);
  effMenu(signal);
  effMotionToggle(signal);
  effTracks(signal);
  effProgress(signal);
  effReveal(signal);
  effCabinet(signal);
  if (!motionOff()) {
    effDevelop(signal);
    effMagnetic(signal);
    effSplit(signal);
    effScramble(signal);
  }
  const hdc = document.querySelector<HTMLElement>('[data-hdc]');
  if (hdc) cleanups.push(initHdc(hdc));
  if (stage) stage.scan();
  else bootStage();
  firstLoad = false;
}

function unmount() {
  if (!mounted) return;
  mounted = false;
  ac?.abort();
  ac = null;
  cleanups.forEach((c) => c());
  cleanups = [];
}

if (!window.__albruhApp) {
  window.__albruhApp = true;

  document.addEventListener('astro:before-preparation', (e: any) => {
    navType = e.navigationType ?? 'push';
  });
  document.addEventListener('astro:before-swap', (e: any) => {
    // keep state classes (js, motion-off, can-gl, gl-live, lenis) across the swap
    const keep = ['js', 'motion-off', 'motion-forced', 'can-gl', 'gl-live', 'lenis', 'lenis-smooth'];
    for (const c of keep) if (root.classList.contains(c)) e.newDocument.documentElement.classList.add(c);
    closeMenu();
    lenis?.stop();
    stage?.beforeSwap();
    unmount();
  });
  document.addEventListener('astro:after-swap', () => {
    pendingSwap = true;
    lenis?.start();
    lenis?.resize();
    if (navType === 'traverse') lenis?.scrollTo(scrollY, { immediate: true, force: true });
    else if (!location.hash) {
      lenis?.scrollTo(0, { immediate: true, force: true });
    }
    const main = document.getElementById('main');
    main?.classList.add('is-entering');
    const h1 = document.querySelector<HTMLElement>('main h1');
    if (h1 && !location.hash) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  });
  document.addEventListener('astro:page-load', () => {
    if (!pendingSwap) return; // the first mount happens below at DOMContentLoaded
    pendingSwap = false;
    mount();
    if (location.hash) {
      const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (el) setTimeout(() => scrollToTarget(el), 60);
    }
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      unmount();
      stage?.teardown('hmr');
    });
  }
}
