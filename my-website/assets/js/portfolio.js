(() => {
  const root = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Theme toggle ---------- */
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const effectiveTheme = () => root.dataset.theme || (systemDark.matches ? 'dark' : 'light');
  const themeButton = document.querySelector('.theme-toggle');
  const syncThemeLabel = () => themeButton?.setAttribute('aria-label', effectiveTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  themeButton?.addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('am-theme', next); } catch (e) { /* storage unavailable */ }
    syncThemeLabel();
    document.dispatchEvent(new CustomEvent('themechange'));
  });
  systemDark.addEventListener('change', () => { syncThemeLabel(); document.dispatchEvent(new CustomEvent('themechange')); });
  syncThemeLabel();

  /* ---------- Hero terminal: a small, real command line ---------- */
  const termForm = document.querySelector('.term-input');
  if (termForm) {
    const input = termForm.querySelector('input');
    const out = document.querySelector('.term-out');
    const { github, linkedin, email, resume } = termForm.dataset;
    const sections = { about: '#about', work: '#projects', research: '#research', community: '#civic-service', background: '#background', contact: '#contact' };
    const print = (text, cls) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = text; out.append(p); };
    const go = hash => {
      const el = document.querySelector(hash);
      if (!el) return;
      const behavior = reducedMotion.matches ? 'auto' : 'smooth';
      if (hash === '#contact' && root.classList.contains('intro-3d')) window.scrollTo({ top: el.offsetTop + el.offsetHeight - window.innerHeight, behavior });
      else el.scrollIntoView({ behavior });
    };
    const open = url => window.open(url, '_blank', 'noopener');
    const commands = {
      help: () => print('cd <section>   jump to a section\nls             list sections\nresume         open my resume (pdf)\nemail          write to me\ngithub         open github\nlinkedin       open linkedin\ntheme          toggle light / dark\ngoto <x> <y>   drive the robot (room is 10 × 7 m)\nscan           clear the map and rescan\nclear          clear the screen'),
      ls: () => print(Object.keys(sections).map(s => s + '/').join('  ')),
      cd: arg => {
        const key = (arg || '').replace(/^\.?\/?|\/$/g, '');
        if (!key || key === '~') return print('already home.');
        if (!sections[key]) return print(`cd: no such directory: ${arg}`, 'err');
        go(sections[key]);
      },
      resume: () => { print('opening resume.pdf …'); open(resume); },
      email: () => { print(email); location.href = 'mailto:' + email; },
      github: () => { print('opening github …'); open(github); },
      linkedin: () => { print('opening linkedin …'); open(linkedin); },
      theme: () => { themeButton?.click(); print(`theme: ${effectiveTheme()}`); },
      whoami: () => print('Aarush Mane — princeton cs ’30, building software for things that move.'),
      clear: () => { out.replaceChildren(); },
      goto: arg => {
        const [x, y] = arg.split(/[\s,]+/).map(Number);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return print('usage: goto <x> <y>   e.g. goto 8 3', 'err');
        const detail = { x, y, ok: false };
        document.dispatchEvent(new CustomEvent('lidar:goto', { detail }));
        print(detail.ok ? `planning A* to (${x}, ${y}) …` : `goto: (${x}, ${y}) is blocked or outside the room`, detail.ok ? '' : 'err');
      },
      scan: () => { document.dispatchEvent(new CustomEvent('lidar:scan')); print('map cleared, rescanning …'); },
      sudo: () => print('nice try.', 'err')
    };
    Object.keys(sections).forEach(k => { commands[k] ??= () => go(sections[k]); });
    const history = []; let cursor = 0;
    termForm.addEventListener('submit', event => {
      event.preventDefault();
      const line = input.value.trim();
      input.value = '';
      if (!line) return;
      history.push(line); cursor = history.length;
      const [name, ...args] = line.split(/\s+/);
      if (name.toLowerCase() !== 'clear') print(line, 'cmd');
      const run = commands[name.toLowerCase()];
      if (run) run(args.join(' ')); else print(`zsh: command not found: ${name}  (try help)`, 'err');
      while (out.childElementCount > 14) out.firstElementChild.remove();
      out.scrollTop = out.scrollHeight;
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowUp' && cursor > 0) { input.value = history[--cursor]; event.preventDefault(); }
      else if (event.key === 'ArrowDown') { cursor = Math.min(history.length, cursor + 1); input.value = history[cursor] ?? ''; event.preventDefault(); }
      else if (event.key === 'Tab' && input.value) {
        const [head, arg] = input.value.split(/\s+/);
        const pool = arg !== undefined ? Object.keys(sections) : Object.keys(commands);
        const stem = arg !== undefined ? arg : head;
        const match = pool.find(c => c.startsWith(stem.toLowerCase()));
        if (match) { input.value = arg !== undefined ? `${head} ${match}` : match; event.preventDefault(); }
      }
    });
  }

  /* ---------- Scenes: closed laptop on a desk → open → into the screen, and back out ----------
     pose(open, zoom) places the laptop: open 0 = lid shut on the desk, 1 = lid at ~120°;
     zoom 1 = the screen is exactly the viewport (every transform identity). */
  const intro = document.querySelector('.intro');
  const outro = document.querySelector('.outro');
  const scenes = [intro, outro].filter(Boolean).map(section => {
    const stage = section.querySelector('.stage');
    return { section, stage, deskRig: stage.querySelector('.desk-rig'), desk: stage.querySelector('.desk'), laptop: stage.querySelector('.laptop'), base: stage.querySelector('.base'), postit: stage.querySelector('.postit'), card: stage.querySelector('.close-card') };
  });
  if (scenes.length) {
    const wide = window.matchMedia('(min-width: 901px)');
    const clamp01 = v => Math.min(1, Math.max(0, v));
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const lerp = (a, b, t) => a + (b - a) * t;
    const span = (v, from, to) => ease(clamp01((v - from) / (to - from)));
    const pose = (scene, open, zoom) => {
      const deckWorld = lerp(40, 83, open);           // keeps the desk under the deck while the lid swings
      const hinge = lerp(178.5, 62, open);
      const ax = lerp(deckWorld - hinge, 0, zoom);
      const ay = lerp(lerp(-28, -17, open), 0, zoom);
      const scale = lerp(lerp(.46, .5, open), 1, zoom);
      const ty = lerp(lerp(2, -7, open), 0, zoom);
      const camera = `translateY(${ty.toFixed(2)}svh) scale(${scale.toFixed(4)}) rotateY(${ay.toFixed(2)}deg) rotateX(${ax.toFixed(2)}deg)`;
      scene.laptop.style.transform = camera;
      scene.base.style.transform = `rotateX(${hinge.toFixed(2)}deg)`;
      scene.deskRig.style.transform = camera;
      scene.desk.style.transform = `rotateX(${hinge.toFixed(2)}deg) translateZ(calc(var(--bz) * -.8))`;
      scene.stage.classList.toggle('shut', open < .02);
      const st = scene.stage.style;
      st.setProperty('--desk-o', (1 - clamp01(zoom * 2.2)).toFixed(3));
      st.setProperty('--spot-o', (1 - clamp01(zoom * 1.6)).toFixed(3));
      st.setProperty('--deck-o', clamp01(open * 6).toFixed(3));
      st.setProperty('--screen-glow', (open * (1 - zoom)).toFixed(3));
      st.setProperty('--glare', (open * (1 - zoom) * .9).toFixed(3));
      st.setProperty('--gx', `${(zoom * 140 - 20).toFixed(1)}%`);
    };
    /* Each scene is played on a clock, not scrubbed by the scrollbar: a scroll only starts it,
       so a hard flick can't jump through poses between frames. */
    /* ---------- Boot: an anime.js timeline that runs once the lid is open ----------
       flash → terminal pops up → name typed out → every other line pops in, one by one */
    const introScene = scenes.find(s => s.section === intro);
    const outroScene = scenes.find(s => s.section === outro);
    const boot = (() => {
      if (!introScene) return null;
      const st = introScene.stage;
      const screenIn = st.querySelector('.screen-in'), flash = st.querySelector('.screen-flash'), tmux = st.querySelector('.tmux');
      const panes = [...st.querySelectorAll('.pane-shell, .pane-lidar')], bar = st.querySelector('.tmux-bar');
      const title = st.querySelector('.hero-title'), lines = [...st.querySelectorAll('.term-body .tl')];
      const name = title.textContent.trim();
      title.setAttribute('aria-label', name);
      title.innerHTML = [...name].map(c => `<span class="ch" aria-hidden="true">${c === ' ' ? '&nbsp;' : c}</span>`).join('') + '<span class="type-cursor" aria-hidden="true"></span>';
      const chars = [...title.querySelectorAll('.ch')], cursor = title.querySelector('.type-cursor');
      const rest = lines.filter(l => l !== title && l !== lines[0]);
      const animated = [screenIn, flash, tmux, bar, cursor, ...panes, ...lines];
      let timeline = null, done = false;
      const clear = () => { timeline?.pause(); timeline = null; animated.forEach(el => el && el.removeAttribute('style')); };
      const self = {
        reset() { clear(); done = false; root.classList.add('boot-pending'); chars.forEach(c => { c.style.display = 'none'; }); },
        finish() { clear(); done = true; root.classList.remove('boot-pending'); chars.forEach(c => { c.style.display = ''; }); },
        play() {
          if (done) return;
          done = true;
          const A = window.anime;
          if (!A?.createTimeline) return self.finish();
          const T = 55;                                   // ms per typed character
          const typeAt = 1150, typed = typeAt + chars.length * T;
          timeline = A.createTimeline({ defaults: { ease: 'outExpo' }, onComplete: () => self.finish() })
            .add(flash, { opacity: [0, .85, 0], duration: 560, ease: 'outQuad' }, 0)
            .add(screenIn, { opacity: [0, 1], filter: ['brightness(2.6)', 'brightness(1)'], duration: 800 }, 60)
            .add(tmux, { opacity: [0, 1], scale: [.9, 1], duration: 700, ease: 'outBack(1.5)' }, 320)
            .add(panes, { opacity: [0, 1], translateZ: [-260, 0], rotateY: (el, i) => [i ? -16 : 16, 0], duration: 850, delay: A.stagger(110) }, 360)
            .add(bar, { opacity: [0, 1], translateY: [14, 0], duration: 520 }, 640)
            .add(lines[0], { opacity: [0, 1], translateY: [6, 0], duration: 260 }, 900)
            .call(() => { title.style.opacity = 1; cursor.style.opacity = 1; }, typeAt - 40);
          chars.forEach((c, i) => timeline.call(() => { c.style.display = ''; }, typeAt + i * T));
          timeline.add(cursor, { opacity: [1, 0], duration: 220, ease: 'linear' }, typed + 140);
          rest.forEach((line, k) => timeline.add(line, { opacity: [0, 1], translateY: [8, 0], duration: 320 }, typed + 60 + k * 170));
        }
      };
      return self;
    })();

    const renderIntro = (scene, p) => {
      const open = span(p, .04, .42), zoom = span(p, .42, 1), blow = span(p, .02, .26);
      pose(scene, open, zoom);
      if (scene.postit) {
        scene.postit.style.transform = `translate3d(${(blow * 70).toFixed(1)}vw, ${(blow * 12).toFixed(1)}vw, ${(blow * 700).toFixed(0)}px) rotateZ(${(-5 + blow * 220).toFixed(1)}deg) rotateY(${(blow * 70).toFixed(1)}deg)`;
        scene.postit.style.opacity = (1 - clamp01((blow - .55) / .45)).toFixed(3);
      }
      scene.stage.style.setProperty('--hint', (1 - clamp01(p * 12)).toFixed(3));
      if (open > .45) boot?.play();                   // the screen wakes as the lid lifts
      else if (open < .3 && introPlayer?.target === 0) boot?.reset();
    };
    const renderOutro = (scene, p) => {
      const zoom = 1 - span(p, 0, .4), open = 1 - span(p, .34, .64), rise = span(p, .64, 1);
      pose(scene, open, zoom);
      scene.stage.style.setProperty('--rise', rise.toFixed(4));
      scene.stage.classList.toggle('panel-live', rise > .9);
    };
    const player = (scene, render, msFull, onDone) => {
      const self = { p: 0, target: 0, frame: 0, start: 0, from: 0, ms: 0, doneAt: 0 };
      const tick = now => {
        if (!self.start) self.start = now;
        const t = clamp01((now - self.start) / self.ms);
        self.p = self.from + (self.target - self.from) * t;
        render(scene, self.p);
        self.frame = t < 1 ? requestAnimationFrame(tick) : 0;
        if (t >= 1) { self.doneAt = now; onDone?.(self.target); }
        syncNav();
      };
      self.play = target => {
        if (self.target === target && (self.frame || self.p === target)) return;
        cancelAnimationFrame(self.frame);
        self.from = self.p; self.target = target; self.start = 0;
        self.ms = Math.max(1, Math.abs(target - self.p) * msFull);
        self.frame = requestAnimationFrame(tick);
      };
      self.set = v => { cancelAnimationFrame(self.frame); self.frame = 0; self.p = self.target = v; render(scene, v); syncNav(); };
      self.busy = () => self.frame !== 0;
      return self;
    };

    /* The page itself is locked (overflow hidden on <html>) while a scene is closed or playing,
       so no wheel, fling, key or scrollbar drag can carry you past either animation. */
    const on = () => root.classList.contains('intro-3d');
    const lock = v => root.classList.toggle('scene-lock', v);
    let pendingHash = '', unlockTimer = 0;
    const unlockSoon = after => { clearTimeout(unlockTimer); unlockTimer = setTimeout(() => {
      lock(false);
      if (after) document.querySelector(after)?.scrollIntoView({ behavior: 'smooth' });
    }, 450); };
    const introPlayer = introScene && player(introScene, renderIntro, 2600, target => {
      if (target === 1) { unlockSoon(pendingHash); pendingHash = ''; }
    });
    const outroPlayer = outroScene && player(outroScene, renderOutro, 3000, target => { if (target === 1) unlockSoon(); });
    const syncNav = () => {
      const cinematic = on() && ((introPlayer && introPlayer.p < .98 && window.scrollY < window.innerHeight) || (outroPlayer && outroPlayer.busy()));
      document.body.classList.toggle('intro-active', !!cinematic);
    };
    const jumpTop = y => window.scrollTo({ top: y, behavior: 'instant' });

    if (introPlayer) {
      const closed = () => introPlayer.target === 0;
      const hold = e => { if (e.cancelable) e.preventDefault(); };
      const open = () => { lock(true); introPlayer.play(1); };
      const intent = dir => {
        if (!on()) return false;
        if (introPlayer.busy() || root.classList.contains('scene-lock')) {
          if (closed() && dir > 0 && !introPlayer.busy()) open();
          return true;
        }
        if (!closed() && dir < 0 && window.scrollY <= 2) { lock(true); introPlayer.play(0); return true; }
        return false;
      };
      window.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > 1 && intent(Math.sign(e.deltaY))) hold(e); }, { passive: false });
      let touchY = 0;
      window.addEventListener('touchstart', e => { touchY = e.touches[0].clientY; }, { passive: true });
      window.addEventListener('touchmove', e => { const dy = touchY - e.touches[0].clientY; if (Math.abs(dy) > 8 && intent(Math.sign(dy))) hold(e); }, { passive: false });
      window.addEventListener('keydown', e => {
        if (e.target.closest('input, textarea, [contenteditable]')) return;
        const dir = { ArrowDown: 1, PageDown: 1, ' ': e.shiftKey ? -1 : 1, End: 1, ArrowUp: -1, PageUp: -1, Home: -1 }[e.key];
        if (dir && intent(dir)) hold(e);
      });
      introScene.stage.querySelector('.intro-hint')?.addEventListener('click', open);
      intro.addEventListener('focusin', () => { if (on() && closed()) open(); });
      // in-page links clicked before the laptop is open: play the opening, then go
      document.addEventListener('click', e => {
        const a = e.target.closest('a[href*="#"]');
        if (!a || !on() || !closed() || a.pathname !== location.pathname) return;
        if (!a.hash || a.hash === '#main') return;
        e.preventDefault();
        pendingHash = a.hash;
        open();
      });
    }

    let outroPlayed = false;
    window.addEventListener('scroll', () => {
      if (!on()) return;
      if (introPlayer && (introPlayer.target === 0 || introPlayer.busy()) && window.scrollY > 2) jumpTop(0);   // nothing gets past the opening
      if (outroPlayer) {
        const r = outro.getBoundingClientRect();
        if (!outroPlayed && r.top < window.innerHeight * .5 && r.bottom > 0) {
          outroPlayed = true;
          jumpTop(outro.offsetTop);
          lock(true);
          outroPlayer.set(0);
          outroPlayer.play(1);
        } else if (outroPlayed && r.top > window.innerHeight) {
          outroPlayed = false;
          outroPlayer.set(0);
        }
      }
      syncNav();
    }, { passive: true });

    const setMode = () => {
      const active = wide.matches && !reducedMotion.matches;
      root.classList.toggle('intro-3d', active);
      if (!active) {
        lock(false);
        document.body.classList.remove('intro-active');
        boot?.finish();
        scenes.forEach(s => { s.laptop.removeAttribute('style'); s.base.removeAttribute('style'); s.deskRig.removeAttribute('style'); s.desk.removeAttribute('style'); s.stage.removeAttribute('style'); s.postit?.removeAttribute('style'); });
        return;
      }
      outroPlayer?.set(0);
      const deepLink = location.hash && location.hash !== '#main' && document.querySelector(location.hash);
      if (deepLink) { introPlayer?.set(1); boot?.finish(); lock(false); return; }
      if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
      jumpTop(0);
      boot?.reset();
      introPlayer?.set(0);
      lock(true);
    };
    wide.addEventListener('change', setMode);
    reducedMotion.addEventListener('change', setMode);
    setMode();

    // the contact panel leans a few degrees toward the pointer
    if (outroScene?.card) {
      outroScene.card.addEventListener('pointermove', e => {
        const r = outroScene.card.getBoundingClientRect();
        outroScene.stage.style.setProperty('--tilt-y', `${(((e.clientX - r.left) / r.width - .5) * 8).toFixed(2)}deg`);
        outroScene.stage.style.setProperty('--tilt-x', `${((.5 - (e.clientY - r.top) / r.height) * 6).toFixed(2)}deg`);
      });
      outroScene.card.addEventListener('pointerleave', () => { outroScene.stage.style.setProperty('--tilt-y', '0deg'); outroScene.stage.style.setProperty('--tilt-x', '0deg'); });
    }
  }

  /* ---------- tmux status clock (Princeton time) ---------- */
  const clockEl = document.querySelector('[data-clock]');
  if (clockEl) {
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
    const tickClock = () => { clockEl.textContent = fmt.format(new Date()); };
    tickClock(); setInterval(tickClock, 15000);
  }

  /* ---------- Trajectory study ---------- */
  const study = document.querySelector('.trajectory-study');
  if (study) {
    const plot = study.querySelector('svg');
    const path = study.querySelector('.motion-path');
    const motion = study.querySelector('animateMotion');
    const caption = study.querySelector('.study-caption');
    const status = study.querySelector('.study-status');
    const pause = study.querySelector('.motion-toggle');
    const modes = {
      plan: ['M45 234C112 234 92 80 193 80S301 221 396 57', '1. Choose a route', 'Follow the robot from start to goal. Try adding a push, then correcting it.'],
      drift: ['M45 234C122 250 110 139 202 114S306 213 404 105', '2. Add a disturbance', 'A push sends the robot away from its planned route. Without correction, it misses the goal.'],
      track: ['M45 234C90 248 106 102 153 94S187 67 211 87S262 160 295 145S354 128 396 57', '3. Correct the course', 'Sensors reveal the error. Small steering corrections bring the robot back to its goal.']
    };
    study.querySelectorAll('[data-trajectory]').forEach(button => {
      button.addEventListener('click', () => {
        const [d, label, text] = modes[button.dataset.trajectory];
        study.querySelectorAll('[data-trajectory]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        path.setAttribute('d', d);
        motion.setAttribute('path', d);
        path.style.animation = 'none'; void path.getBoundingClientRect(); path.style.animation = '';
        caption.textContent = text;
        status.textContent = label;
      });
    });
    let manuallyPaused = false;
    const syncMotion = () => {
      const stopped = manuallyPaused || reducedMotion.matches || document.hidden;
      if (stopped) plot.pauseAnimations(); else plot.unpauseAnimations();
      pause.setAttribute('aria-pressed', String(manuallyPaused || reducedMotion.matches));
      pause.setAttribute('aria-label', stopped ? 'Play trajectory animation' : 'Pause trajectory animation');
      pause.textContent = stopped ? '▷' : 'Ⅱ';
      study.classList.toggle('motion-paused', stopped);
    };
    pause.addEventListener('click', () => { if (reducedMotion.matches) return; manuallyPaused = !manuallyPaused; syncMotion(); });
    const motionPreference = () => { pause.disabled = reducedMotion.matches; syncMotion(); };
    motionPreference();
    reducedMotion.addEventListener('change', motionPreference);
    document.addEventListener('visibilitychange', syncMotion);
  }

  /* ---------- Navigation state + reading progress ---------- */
  const navigation = document.querySelector('.site-nav');
  const progress = document.querySelector('.reading-progress');
  let scrollFrame = 0;
  const onScroll = () => {
    scrollFrame = 0;
    navigation?.classList.toggle('nav-scrolled', window.scrollY > 24);
    const distance = root.scrollHeight - window.innerHeight;
    if (progress) progress.style.transform = `scaleX(${distance > 0 ? Math.min(1, window.scrollY / distance) : 0})`;
  };
  window.addEventListener('scroll', () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(onScroll); }, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  /* ---------- Active nav link ---------- */
  if ('IntersectionObserver' in window) {
    const links = new Map([...document.querySelectorAll('.nav-links a')].map(a => [a.hash, a]));
    const current = new IntersectionObserver(entries => entries.forEach(entry => {
      const link = links.get('#' + entry.target.id);
      if (link) link.classList.toggle('is-current', entry.isIntersecting);
    }), { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('.sec[id]').forEach(el => current.observe(el));
  }
})();
