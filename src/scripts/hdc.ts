/* Hyperdimensional computing, for real: random binary hypervectors, a majority-vote bundle,
   deliberate damage, and Hamming similarity. Works from buttons and a slider (keyboard friendly). */

const NAMES = ['A', 'B', 'C', 'D', 'E', 'F'];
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
        li.innerHTML = `<span class="mono hdc__name">${n}<small>${i < MEMBERS ? 'in bundle' : 'stranger'}</small></span><span class="hdc__bar"><i></i><b class="hdc__chance" aria-hidden="true"></b></span><span class="mono hdc__val">0%</span>`;
        return li;
      }),
    );
    render();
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
    for (let i = 0; i < D; i++) {
      const o = i * 4;
      const c = flipped[i] ? [197, 221, 106] : damaged[i] ? [233, 227, 207] : [15, 31, 22];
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
    const sigma = 0.5 / Math.sqrt(D);
    const gap = (minMember - maxStranger) / sigma;
    lis.forEach((li, i) => li.toggleAttribute('data-recalled', ranked.slice(0, MEMBERS).some((r) => r.i === i)));
    verdict.textContent = recalled
      ? `Recall holds. The weakest member still beats the best stranger by ${gap.toFixed(1)} standard deviations of chance.`
      : `Recall fails. At D = ${D.toLocaleString('en-US')} a stranger now scores as high as a member: chance alone swings each score by about ±${(sigma * 100).toFixed(1)} points.`;
    root.toggleAttribute('data-failed', !recalled);
  };

  slider.addEventListener('input', render, { signal });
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
