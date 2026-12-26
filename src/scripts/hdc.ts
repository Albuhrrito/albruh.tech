/* Hyperdimensional computing, for real: random binary hypervectors, a majority-vote bundle,
   deliberate damage, and Hamming similarity. Works from buttons and a slider (keyboard friendly). */

const NAMES = ['Cat', 'Piano', 'Ocean', 'Lemon', 'Train', 'Moon']; // the first MEMBERS are stored
const MEMBERS = 3;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function initHdc(root: HTMLElement): () => void {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-hdc-plate]')!;
  const bars = root.querySelector<HTMLElement>('[data-hdc-bars]')!;
  const slider = root.querySelector<HTMLInputElement>('[data-hdc-damage]')!;
  const pct = root.querySelector<HTMLOutputElement>('[data-hdc-pct]')!;
  const verdict = root.querySelector<HTMLElement>('[data-hdc-verdict]')!;
  const dimBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-dim]'));
  const reseed = root.querySelector<HTMLButtonElement>('[data-hdc-reseed]');
  const ctx = canvas.getContext('2d')!;
  const ac = new AbortController();
  const { signal } = ac;

  let D = 10000;
  let seed = 7;
  let items: Uint8Array[] = [];
  let bundle = new Uint8Array(0);
  let order = new Uint32Array(0);

  const build = () => {
    const rnd = mulberry32(seed * 7919 + D);
    items = NAMES.map(() => {
      const v = new Uint8Array(D);
      for (let i = 0; i < D; i++) v[i] = rnd() < 0.5 ? 1 : 0;
      return v;
    });
    bundle = new Uint8Array(D);
    for (let i = 0; i < D; i++) {
      let s = 0;
      for (let m = 0; m < MEMBERS; m++) s += items[m][i];
      bundle[i] = s >= 2 ? 1 : 0;
    }
    order = new Uint32Array(D);
    for (let i = 0; i < D; i++) order[i] = i;
    for (let i = D - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    bars.replaceChildren(
      ...NAMES.map((n, i) => {
        const li = document.createElement('li');
        li.className = i < MEMBERS ? 'is-member' : 'is-stranger';
        li.innerHTML = `<span class="mono hdc__name">${n}<small>${i < MEMBERS ? 'stored' : 'never stored'}</small></span><span class="hdc__bar"><i></i><b class="hdc__chance" aria-hidden="true"></b></span><span class="mono hdc__val">0%</span>`;
        return li;
      }),
    );
    render();
  };

  const ink = (name: string): number[] => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const h = v.match(/^#([0-9a-f]{6})$/i);
    return h ? [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)) : (v.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  };

  const render = () => {
    const f = Number(slider.value) / 100;
    const flips = Math.round(f * D);
    pct.textContent = `${Math.round(f * 100)}%`;
    const damaged = bundle.slice();
    const flipped = new Uint8Array(D);
    for (let k = 0; k < flips; k++) {
      const i = order[k];
      damaged[i] ^= 1;
      flipped[i] = 1;
    }
    // plate
    const side = Math.round(Math.sqrt(D));
    canvas.width = side;
    canvas.height = side;
    const img = ctx.createImageData(side, side);
    const hit = ink('--lime'), on = ink('--cream'), off = ink('--ink');
    for (let i = 0; i < D; i++) {
      const o = i * 4;
      const c = flipped[i] ? hit : damaged[i] ? on : off;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // similarities
    const sims = items.map((v) => {
      let same = 0;
      for (let i = 0; i < D; i++) if (v[i] === damaged[i]) same++;
      return same / D;
    });
    const lis = Array.from(bars.children) as HTMLElement[];
    lis.forEach((li, i) => {
      const s = sims[i];
      const bar = li.querySelector('i') as HTMLElement;
      bar.style.width = `${(s * 100).toFixed(1)}%`;
      (li.querySelector('.hdc__val') as HTMLElement).textContent = `${(s * 100).toFixed(1)}%`;
    });
    const ranked = sims.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
    const recalled = ranked.slice(0, MEMBERS).every((r) => r.i < MEMBERS);
    const minMember = Math.min(...sims.slice(0, MEMBERS));
    const maxStranger = Math.max(...sims.slice(MEMBERS));
    const worst = NAMES[sims.indexOf(minMember)];
    const intruder = NAMES[sims.indexOf(maxStranger, MEMBERS)];
    const p = (s: number) => `${Math.round(s * 100)}%`;
    lis.forEach((li, i) => li.toggleAttribute('data-recalled', ranked.slice(0, MEMBERS).some((r) => r.i === i)));
    verdict.textContent = recalled
      ? `It still remembers all three. Even the weakest, ${worst.toLowerCase()} at ${p(minMember)}, beats the best wrong answer, ${intruder.toLowerCase()} at ${p(maxStranger)}.`
      : `It got confused. ${intruder} was never stored, but it now matches as well as ${worst.toLowerCase()} does.${D < 1000 ? ' With only 100 bits, luck matters too much. Try 10,000.' : ''}`;
    root.toggleAttribute('data-failed', !recalled);
  };

  slider.addEventListener('input', () => {
    render();
    // the globe behind the demo takes the same damage
    dispatchEvent(new CustomEvent('albruh:damage', { detail: Number(slider.value) / 100 }));
  }, { signal });
  // repaint when the palette has finished changing
  addEventListener('albruh:palette', () => setTimeout(() => { if (!signal.aborted) render(); }, 760), { signal });
  dimBtns.forEach((b) =>
    b.addEventListener('click', () => {
      D = Number(b.dataset.dim);
      dimBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      root.style.setProperty('--side', String(Math.round(Math.sqrt(D))));
      build();
    }, { signal }),
  );
  reseed?.addEventListener('click', () => { seed++; build(); }, { signal });
  build();
  return () => ac.abort();
}
