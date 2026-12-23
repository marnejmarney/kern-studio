/**
 * MD KERN VOICE — simulated call demo
 * Plays a scripted, timed transcript with play / pause / replay controls.
 * It is a pure UI simulation: no audio, no network and no live AI model.
 *
 * The demo element dispatches a bubbling "ai-demo" event whenever the call
 * changes state or the next line starts, so that other parts of the page (the
 * 3D phone on the MD KERN VOICE concept) can follow the conversation.
 */

export interface AiDemoEventDetail {
  state: 'idle' | 'playing' | 'paused' | 'ended';
  /** Who is talking now; null before the first line and after the call. */
  who: 'ai' | 'caller' | null;
  /** The line being said. */
  text: string;
  /** Seconds until the next line starts, i.e. roughly how long this one is spoken. */
  seconds: number;
  /** Index of the scenario tab. */
  scenario: number;
}

interface DemoLine {
  at: number;
  who: 'caller' | 'ai' | string;
  text: string;
}

interface DemoScenario {
  caller: string;
  business: string;
  phone: string;
  summary: string;
  total: number;
  lines: DemoLine[];
}

interface DemoLabels {
  incoming: string;
  inProgress: string;
  paused: string;
  ended: string;
  play: string;
  playResume: string;
  playReplay: string;
  callerLabel: string;
  aiLabel: string;
}

interface DemoPayload {
  empty: string;
  labels: DemoLabels;
  scenarios: DemoScenario[];
}

type DemoState = 'idle' | 'playing' | 'paused' | 'ended';

const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function setupDemo(root: HTMLElement): void {
  const dataEl = root.querySelector<HTMLScriptElement>('[data-ai-data]');
  if (!dataEl) return;

  let payload: DemoPayload;
  try {
    payload = JSON.parse(dataEl.textContent ?? '') as DemoPayload;
  } catch {
    return;
  }
  if (!payload.scenarios?.length) return;
  if (root.dataset.ready) return; // already running; this module also starts itself
  root.dataset.ready = 'true';

  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-ai-tab]'));
  const panel = root.querySelector<HTMLElement>('[data-ai-panel]');
  const statusEl = root.querySelector<HTMLElement>('[data-ai-status]');
  const businessEl = root.querySelector<HTMLElement>('[data-ai-business]');
  const callerEl = root.querySelector<HTMLElement>('[data-ai-caller]');
  const phoneEl = root.querySelector<HTMLElement>('[data-ai-phone]');
  const waveEl = root.querySelector<HTMLElement>('.ai-demo__wave');
  const timeEl = root.querySelector<HTMLElement>('[data-ai-time]');
  const totalEl = root.querySelector<HTMLElement>('[data-ai-total]');
  const progressEl = root.querySelector<HTMLElement>('[data-ai-progress]');
  const barEl = root.querySelector<HTMLElement>('[data-ai-progressbar]');
  const playBtn = root.querySelector<HTMLButtonElement>('[data-ai-play]');
  const playLabel = root.querySelector<HTMLElement>('[data-ai-playlabel]');
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-ai-pause]');
  const summaryEl = root.querySelector<HTMLElement>('[data-ai-summary]');
  const linesEl = root.querySelector<HTMLElement>('[data-ai-lines]');

  if (!panel || !statusEl || !linesEl || !playBtn || !pauseBtn || !playLabel || !progressEl || !barEl) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let index = 0;
  let state: DemoState = 'idle';
  let elapsed = 0;
  let raf = 0;
  let lastTs = 0;
  let lineEls: HTMLElement[] = [];
  let revealed = 0;

  const scenario = (): DemoScenario => payload.scenarios[index];

  const announce = (): void => {
    const { lines, total } = scenario();
    const line = state === 'playing' || state === 'paused' ? lines[revealed - 1] : undefined;
    const detail: AiDemoEventDetail = {
      state,
      who: line ? (line.who === 'ai' ? 'ai' : 'caller') : null,
      text: line?.text ?? '',
      seconds: line ? Math.max(0, (lines[revealed]?.at ?? total) - line.at) : 0,
      scenario: index,
    };
    root.dispatchEvent(new CustomEvent<AiDemoEventDetail>('ai-demo', { bubbles: true, detail }));
  };

  const setBar = (ratio: number): void => {
    barEl.style.transform = `scaleX(${Math.min(1, Math.max(0, ratio)).toFixed(4)})`;
  };

  const updateStatus = (): void => {
    const { labels } = payload;
    let text = labels.incoming;
    if (state === 'playing') text = labels.inProgress;
    else if (state === 'paused') text = labels.paused;
    else if (state === 'ended') text = labels.ended;
    statusEl.textContent = text;
  };

  const updateControls = (): void => {
    const { labels } = payload;
    const focused = document.activeElement;
    if (state === 'idle') {
      playLabel.textContent = labels.play;
      playBtn.disabled = false;
      pauseBtn.disabled = true;
    } else if (state === 'playing') {
      playLabel.textContent = labels.play;
      playBtn.disabled = true;
      pauseBtn.disabled = false;
    } else if (state === 'paused') {
      playLabel.textContent = labels.playResume;
      playBtn.disabled = false;
      pauseBtn.disabled = true;
    } else {
      playLabel.textContent = labels.playReplay;
      playBtn.disabled = false;
      pauseBtn.disabled = true;
    }
    // A disabled button drops the keyboard focus: hand it to the one that works now.
    if (focused === playBtn && playBtn.disabled) pauseBtn.focus({ preventScroll: true });
    else if (focused === pauseBtn && pauseBtn.disabled) playBtn.focus({ preventScroll: true });
  };

  const renderLines = (): void => {
    const sc = scenario();
    const { labels } = payload;
    linesEl.innerHTML = '';
    lineEls = sc.lines.map((line) => {
      const row = document.createElement('div');
      row.className = `ai-demo__line ai-demo__line--${line.who === 'ai' ? 'ai' : 'caller'}`;
      const speaker = document.createElement('span');
      speaker.className = 'ai-demo__speaker';
      speaker.textContent = line.who === 'ai' ? labels.aiLabel : labels.callerLabel;
      const text = document.createElement('p');
      text.className = 'ai-demo__linetext';
      text.textContent = line.text;
      row.append(speaker, text);
      linesEl.append(row);
      return row;
    });
    revealed = 0;
  };

  const rebuildTranscriptShell = (): void => {
    linesEl.innerHTML = '';
    const empty = document.createElement('p');
    empty.className = 'ai-demo__empty';
    empty.textContent = payload.empty;
    linesEl.append(empty);
    lineEls = [];
    revealed = 0;
  };

  const revealDueLines = (): void => {
    const sc = scenario();
    const lines = sc.lines;
    if (revealed >= lines.length) return;
    let added = false;
    while (revealed < lines.length && lines[revealed].at <= elapsed) {
      const el = lineEls[revealed];
      if (el) {
        el.classList.add('is-visible');
        added = true;
      }
      revealed += 1;
    }
    if (added) {
      const lastEl = lineEls[revealed - 1];
      if (lastEl) {
        const top = lastEl.offsetTop + lastEl.offsetHeight - linesEl.clientHeight + 16;
        linesEl.scrollTo({ top: Math.max(0, top), behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      }
      if (state === 'playing') announce();
    }
  };

  const renderScenarioMeta = (): void => {
    const sc = scenario();
    if (businessEl) businessEl.textContent = sc.business;
    if (callerEl) callerEl.textContent = sc.caller;
    if (phoneEl) phoneEl.textContent = sc.phone;
    if (summaryEl) summaryEl.textContent = sc.summary;
    if (totalEl) totalEl.textContent = formatTime(sc.total);
    progressEl.setAttribute('aria-valuemax', String(Math.round(sc.total)));
  };

  const renderTime = (): void => {
    if (timeEl) timeEl.textContent = formatTime(elapsed);
    progressEl.setAttribute('aria-valuenow', String(Math.round(elapsed)));
    setBar(elapsed / scenario().total);
  };

  const stopLoop = (): void => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastTs = 0;
  };

  const tick = (ts: number): void => {
    if (state !== 'playing') return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.25, (ts - lastTs) / 1000);
    lastTs = ts;
    elapsed += dt;

    const sc = scenario();
    if (elapsed >= sc.total) {
      elapsed = sc.total;
      renderTime();
      revealDueLines();
      setState('ended');
      return;
    }

    renderTime();
    revealDueLines();
    raf = requestAnimationFrame(tick);
  };

  const setState = (next: DemoState): void => {
    state = next;
    root.dataset.state = next;
    updateStatus();
    updateControls();
    if (next === 'playing') {
      if (!raf) {
        lastTs = 0;
        raf = requestAnimationFrame(tick);
      }
    } else {
      stopLoop();
    }
    if (waveEl) waveEl.dataset.playing = next === 'playing' ? 'true' : 'false';
    announce();
  };

  const resetForScenario = (nextIndex: number): void => {
    index = nextIndex;
    elapsed = 0;
    stopLoop();
    renderScenarioMeta();
    rebuildTranscriptShell();
    renderTime();
    setState('idle');
    tabs.forEach((tab, i) => {
      const active = i === index;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
    });
    const activeTab = tabs[index];
    if (activeTab) panel.setAttribute('aria-labelledby', activeTab.id);
  };

  const play = (): void => {
    if (state === 'playing') return;
    if (state === 'idle' || state === 'ended') {
      elapsed = 0;
      renderLines();
      revealDueLines();
      renderTime();
    }
    revealDueLines();
    setState('playing');
  };

  const pause = (): void => {
    if (state !== 'playing') return;
    setState('paused');
  };

  playBtn.addEventListener('click', play);
  pauseBtn.addEventListener('click', pause);

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      if (i === index && state !== 'playing') return;
      resetForScenario(i);
    });
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      let next = i;
      if (event.key === 'ArrowRight') next = (i + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      resetForScenario(next);
      tabs[next]?.focus();
    });
  });

  // Pause the simulation when it scrolls out of view (saves battery)
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const offscreen = !entry.isIntersecting;
        if (offscreen && state === 'playing') {
          setState('paused');
        }
      },
      { threshold: 0.05 },
    );
    io.observe(root);
  }

  resetForScenario(0);
}

export function initAiDemos(): void {
  document.querySelectorAll<HTMLElement>('[data-ai-demo]').forEach(setupDemo);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAiDemos, { once: true });
} else {
  initAiDemos();
}
