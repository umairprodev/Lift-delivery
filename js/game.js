(() => {
  "use strict";

  /* ------------------------- Config ------------------------- */
  const FOODS = ["pizza","burger","fries","juice"];
  const FOOD_IMG = {
    pizza: "assets/food-pizza.png",
    burger: "assets/food-burger.png",
    fries:  "assets/food-fries.png",
    juice:  "assets/food-juice.png",
  };
  const FOOD_BG = { pizza:"#fdeacb", burger:"#fce1c2", fries:"#ffe1c9", juice:"#ffe6c2" };
  const RIDER_SPRITE = "assets/rider.png";
  const TENANT_SPRITES = [
    "assets/tenant-male.png",
    "assets/tenant-female.png",
    "assets/tenant-girl.png",
    "assets/tenant-boy.png",
  ];
  const SESSION_MS = 90_000;
  const LIFT_MS_PER_FLOOR = 700;
  const DOOR_MS = 380;
  const BASE_PATIENCE_MS = 22_000;
  const CORRECT_PTS = 120;
  const WRONG_PTS = -50;
  const EXPIRE_PTS = -30;
  const BONUS_MS = 1600;
  const HS_KEY = "lift-delivery.highScore";
  const MUTE_KEY = "lift-delivery.muted";
  const TOTAL_FLOORS = 4; // 0..3 (0=ground)

  /* ------------------------- Audio ------------------------- */
  let audioCtx = null;
  let muted = localStorage.getItem(MUTE_KEY) === "1";
  const getCtx = () => {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  };
  const tone = (freq, dur, {type="sine", gain=.15, slideTo, delay=0} = {}) => {
    if (muted) return;
    const c = getCtx(); if (!c) return;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + .01);
    g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
    o.connect(g).connect(c.destination);
    o.start(t0); o.stop(t0 + dur + .02);
  };
  const sfx = {
    pickup(){ tone(520,.08,{type:"triangle",gain:.18}); tone(780,.12,{type:"triangle",gain:.16,delay:.07}); },
    door(){ tone(240,.18,{type:"sawtooth",gain:.08,slideTo:180}); },
    lift(){ tone(180,.25,{type:"sine",gain:.06,slideTo:260}); },
    ding(){ tone(880,.15,{gain:.14}); tone(1320,.25,{gain:.12,delay:.08}); },
    correct(){ tone(660,.1,{type:"triangle",gain:.16}); tone(880,.1,{type:"triangle",gain:.16,delay:.08}); tone(1180,.18,{type:"triangle",gain:.16,delay:.16}); },
    wrong(){ tone(260,.12,{type:"square",gain:.1}); tone(180,.18,{type:"square",gain:.1,delay:.1}); },
    tick(){ tone(1200,.04,{type:"square",gain:.05}); },
    over(){ tone(520,.15,{type:"triangle",gain:.14}); tone(392,.15,{type:"triangle",gain:.14,delay:.14}); tone(330,.15,{type:"triangle",gain:.14,delay:.28}); tone(262,.4,{type:"triangle",gain:.14,delay:.42}); },
    click(){ tone(640,.05,{type:"square",gain:.08}); },
  };

  /* ------------------------- State ------------------------- */
  const state = {
    phase: "menu", // menu | playing | paused | over
    score: 0,
    highScore: Number(localStorage.getItem(HS_KEY) || 0),
    timeLeft: SESSION_MS,
    difficulty: 1,
    lift: { floor: 0, target: 0, moving: false, doorsOpen: true },
    tenants: [], // {id,floor,side,order,patience,patienceMax,seed}
    held: null,
    counterFood: null,
    streak: 0,
    lastTick: 0,
    spawnAcc: 0,
    tickAcc: 0,
  };
  let nextTenantId = 1;

  /* ------------------------- DOM refs ------------------------- */
  const $ = sel => document.querySelector(sel);
  const els = {
    building: $("#building"),
    floors: $("#floors"),
    car: $("#car"),
    carDoors: $("#car-doors"),
    carDisplay: $("#car-display"),
    riderCar: $("#rider-in-car"),
    riderCarInner: $("#rider-car-inner"),
    calls: $("#calls"),
    overlay: $("#overlay"),
    overlayCard: $("#overlay-card"),
    txtTime: $("#txt-time"),
    txtScore: $("#txt-score"),
    txtHigh: $("#txt-high"),
    txtLvl: $("#txt-lvl"),
    chipTime: $("#chip-time"),
    btnPause: $("#btn-pause"),
    btnRestart: $("#btn-restart"),
    btnMute: $("#btn-mute"),
    mbUp: $("#mb-up"),
    mbDown: $("#mb-down"),
    mbAct: $("#mb-act"),
  };

  /* ------------------------- Rendering ------------------------- */
  function spriteHTML(url) {
    return `<img class="char-sprite" src="${url}" alt="" draggable="false" />`;
  }
  function foodImgHTML(kind, cls = "food-icon") {
    return `<img class="${cls}" src="${FOOD_IMG[kind]}" alt="${kind}" draggable="false" />`;
  }

  function buildFloors() {
    els.floors.innerHTML = "";
    // Render top to bottom: 3, 2, 1, ground
    for (let i = 3; i >= 0; i--) {
      const isGround = i === 0;
      const floor = document.createElement("div");
      floor.className = "floor" + (isGround ? " ground" : "");
      floor.dataset.floor = i;
      floor.innerHTML = `
        <div class="apt apt-left" data-side="left" data-floor="${i}">
          ${isGround ? "" : `<div class="door right" data-door="l${i}"><div class="knob"></div></div>`}
          ${!isGround ? `<div class="light-switch left"></div>` : ""}
          ${isGround ? `
            <div class="ground-inner">
              <div class="pickup">
                <div class="food-plate" id="counter-plate" style="display:none"></div>
                <button class="btn-pick" id="btn-pickup" disabled>PICK UP</button>
                <div class="counter"></div>
              </div>
              <div class="rider-holder" id="rider-ground">
                <div class="rider"></div>
              </div>
            </div>` : ""}
          ${!isGround ? `<div class="plant" style="left:6px"><div class="pot"></div><div class="leaves">🪴</div></div>` : ""}
        </div>
        <div></div>
        <div class="apt apt-right" data-side="right" data-floor="${i}">
          ${isGround ? "" : `<div class="door left" data-door="r${i}"><div class="knob"></div></div>`}
          ${!isGround ? `<div class="light-switch right"></div>` : ""}
          ${!isGround ? `<div class="plant" style="right:6px"><div class="pot"></div><div class="leaves">🪴</div></div>` : ""}
          ${isGround ? `<div class="floor-label" style="position:absolute;right:10px;top:10px;left:auto">Ground</div>` : ""}
        </div>
        ${!isGround ? `<div class="floor-label">Floor ${i}</div>` : ""}
        <div class="floor-line"></div>
      `;
      els.floors.appendChild(floor);
    }
    // Render call buttons (up / down on right side of lift door)
    els.calls.innerHTML = "";
    const upBtn = document.createElement("button");
    upBtn.className = "call-btn call-up";
    upBtn.dataset.dir = "up";
    upBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 19V5"/><path d="M5 12l7-7 7 7"/></svg>`;
    upBtn.setAttribute("aria-label", "Move lift up");
    upBtn.addEventListener("click", () => { unlock(); sfx.click(); callLift(Math.min(3, state.lift.floor + 1)); });
    els.calls.appendChild(upBtn);
    const downBtn = document.createElement("button");
    downBtn.className = "call-btn call-down";
    downBtn.dataset.dir = "down";
    downBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/></svg>`;
    downBtn.setAttribute("aria-label", "Move lift down");
    downBtn.addEventListener("click", () => { unlock(); sfx.click(); callLift(Math.max(0, state.lift.floor - 1)); });
    els.calls.appendChild(downBtn);
    // Render ground-floor rider
    renderRider(document.querySelector("#rider-ground .rider"));
    renderRider(els.riderCarInner);
    // Pickup button wire
    document.getElementById("btn-pickup").addEventListener("click", () => { unlock(); doPickup(); });
  }

  function renderRider(container) {
    if (!container) return;
    container.innerHTML = spriteHTML(RIDER_SPRITE);
    container.style.position = "relative";
    container.style.display = "inline-block";
    container.style.width = "68px";
    container.style.height = "88px";
  }

  function renderTenants() {
    const liftReady = !state.lift.moving && state.lift.doorsOpen;
    const existing = new Map();
    document.querySelectorAll(".tenant").forEach(n => {
      const id = Number(n.dataset.id);
      if (!isNaN(id)) existing.set(id, n);
      else n.remove();
    });

    for (const t of state.tenants) {
      const apt = document.querySelector(`.apt[data-floor="${t.floor}"][data-side="${t.side}"]`);
      if (!apt) continue;
      const canDeliver = liftReady && state.lift.floor === t.floor && !!state.held;
      const isMatch = state.held === t.order;
      const sprite = TENANT_SPRITES[t.seed % TENANT_SPRITES.length];
      const pct = Math.max(0, Math.min(1, t.patience / t.patienceMax));
      const ringColor = pct > .5 ? "#43b39a" : pct > .25 ? "#f2b53a" : "#e2504a";
      const r = 13, C = 2 * Math.PI * r;

      let wrap = existing.get(t.id);
      if (!wrap) {
        wrap = document.createElement("div");
        wrap.className = "tenant";
        wrap.dataset.id = t.id;
        wrap.innerHTML = `
          <div class="bubble">${foodImgHTML(t.order)}</div>
          <svg class="patience" width="34" height="34" viewBox="0 0 34 34">
            <circle cx="17" cy="17" r="${r}" stroke="rgba(255,255,255,.7)" stroke-width="4" fill="none"/>
            <circle class="patience-ring" cx="17" cy="17" r="${r}" stroke="${ringColor}" stroke-width="4" fill="none" stroke-linecap="round"
              stroke-dasharray="${C}" stroke-dashoffset="${C*(1-pct)}" transform="rotate(-90 17 17)"/>
          </svg>
          <div class="body">${spriteHTML(sprite)}</div>
        `;
        wrap.addEventListener("click", () => { if (wrap.classList.contains("can-deliver")) doDeliver(t.id); });
        apt.appendChild(wrap);
      }

      wrap.classList.toggle("can-deliver", canDeliver);
      const ring = wrap.querySelector(".patience-ring");
      if (ring) {
        ring.setAttribute("stroke", ringColor);
        ring.setAttribute("stroke-dashoffset", String(C * (1 - pct)));
      }

      let btn = wrap.querySelector(".deliver-btn");
      if (canDeliver) {
        const desiredClass = "deliver-btn " + (isMatch ? "match" : "wrong");
        const desiredText = isMatch ? "✅ DELIVER" : "❌ WRONG";
        if (!btn) {
          btn = document.createElement("button");
          btn.className = desiredClass;
          btn.textContent = desiredText;
          btn.addEventListener("click", e => { e.stopPropagation(); if (wrap.classList.contains("can-deliver")) doDeliver(t.id); });
          wrap.appendChild(btn);
        } else {
          btn.className = desiredClass;
          btn.textContent = desiredText;
        }
      } else if (btn) {
        btn.remove();
      }
    }

    // Remove tenants that despawned
    const aliveIds = new Set(state.tenants.map(t => t.id));
    existing.forEach((el, id) => { if (!aliveIds.has(id)) el.remove(); });
  }

  function updateHUD() {
    els.txtScore.textContent = state.score;
    els.txtHigh.textContent = state.highScore;
    els.txtLvl.textContent = state.difficulty;
    const total = Math.max(0, Math.ceil(state.timeLeft / 1000));
    const m = Math.floor(total / 60), s = total % 60;
    els.txtTime.textContent = `${m}:${String(s).padStart(2,"0")}`;
    els.chipTime.classList.toggle("danger", state.phase === "playing" && state.timeLeft < 15_000);
    const paused = state.phase === "paused";
    els.btnPause.innerHTML = paused
      ? `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.5"/><rect x="14" y="5" width="4" height="14" rx="1.5"/></svg>`;
    els.btnMute.innerHTML = muted
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9v6h4l5 4V5L9 9H5z"/><path d="M22 9l-6 6"/><path d="M16 9l6 6"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9v6h4l5 4V5L9 9H5z"/><path d="M17 8a5 5 0 0 1 0 8"/></svg>`;

    // Call button active / disabled state
    document.querySelectorAll(".call-btn").forEach(b => {
      const dir = b.dataset.dir;
      const atTop = state.lift.floor >= 3;
      const atBottom = state.lift.floor <= 0;
      b.classList.toggle("active", !state.lift.moving && ((dir === "up" && !atTop) || (dir === "down" && !atBottom)));
      b.disabled = state.lift.moving || (dir === "up" && atTop) || (dir === "down" && atBottom);
    });

    // Mobile action button label
    els.mbAct.textContent = state.held ? "DELIVER" : "PICK UP";
  }

  function updateLift() {
    const idx = state.lift.moving ? state.lift.target : state.lift.floor;
    const pct = (idx / (TOTAL_FLOORS - 1)) * (100 - 100/TOTAL_FLOORS);
    els.car.style.bottom = pct + "%";
    els.car.style.transitionDuration = (LIFT_MS_PER_FLOOR * Math.abs(state.lift.target - state.lift.floor) / 1000) + "s";
    els.carDoors.classList.toggle("open", state.lift.doorsOpen && !state.lift.moving);
    els.carDisplay.textContent = state.lift.moving ? "•••" : (idx === 0 ? "G" : String(idx));
    // Rider inside/outside
    if (state.lift.floor === 0 && !state.lift.moving) {
      els.riderCar.style.display = "none";
      const ground = document.getElementById("rider-ground");
      if (ground) ground.style.display = "";
    } else {
      const ground = document.getElementById("rider-ground");
      if (ground) ground.style.display = "none";
      els.riderCar.style.display = "";
      els.riderCar.style.bottom = `calc(${pct}% + 12px)`;
      els.riderCar.style.transitionDuration = els.car.style.transitionDuration;
    }
    // Rider held food
    document.querySelectorAll(".rider").forEach(r => {
      const existing = r.querySelector(".food-hold");
      if (existing) existing.remove();
      if (state.held) {
        const el = document.createElement("div");
        el.className = "food-hold";
        el.style.background = FOOD_BG[state.held];
        el.innerHTML = foodImgHTML(state.held, "food-hold-img");
        r.appendChild(el);
      }
    });
    // Apartment doors: open when lift is at that floor with matching order held
    document.querySelectorAll(".door").forEach(d => {
      const key = d.dataset.door; // l1/r1 etc.
      const side = key[0] === "l" ? "left" : "right";
      const floor = Number(key.slice(1));
      const tenant = state.tenants.find(t => t.floor === floor && t.side === side);
      const open = tenant && state.lift.floor === floor && !state.lift.moving && state.held === tenant.order;
      d.classList.toggle("open", !!open);
    });
  }

  function updateCounter() {
    const plate = document.getElementById("counter-plate");
    const btn = document.getElementById("btn-pickup");
    if (!plate || !btn) return;
    if (state.counterFood) {
      plate.style.display = "";
      plate.style.background = FOOD_BG[state.counterFood];
      plate.innerHTML = foodImgHTML(state.counterFood, "food-plate-img");
      plate.classList.remove("pop"); void plate.offsetWidth; plate.classList.add("pop");
    } else {
      plate.style.display = "none";
    }
    const canPick = state.lift.floor === 0 && !state.lift.moving && state.lift.doorsOpen
      && !state.held && !!state.counterFood && state.phase === "playing";
    btn.disabled = !canPick;
  }

  /* ------------------------- Game actions ------------------------- */
  function callLift(f) {
    if (state.phase !== "playing") return;
    if (state.lift.moving) return;
    if (state.lift.floor === f && state.lift.doorsOpen) return;
    state.lift.target = f;
    state.lift.moving = true;
    state.lift.doorsOpen = false;
    sfx.lift();
    updateLift(); updateCounter(); renderTenants();
    const distance = Math.abs(state.lift.target - state.lift.floor);
    setTimeout(() => {
      state.lift.floor = state.lift.target;
      state.lift.moving = false;
      state.lift.doorsOpen = true;
      sfx.ding();
      updateLift(); updateCounter(); renderTenants(); updateHUD();
    }, distance * LIFT_MS_PER_FLOOR);
  }

  function doPickup() {
    if (state.phase !== "playing") return;
    if (state.held || state.lift.floor !== 0 || !state.counterFood) return;
    state.held = state.counterFood;
    sfx.pickup();
    // Roll new counter food
    state.counterFood = pickCounterFood();
    updateCounter(); updateLift(); renderTenants(); updateHUD();
  }

  function doDeliver(tenantId) {
    if (state.phase !== "playing") return;
    const t = state.tenants.find(x => x.id === tenantId);
    if (!t || !state.held || state.lift.floor !== t.floor) return;
    const correct = t.order === state.held;
    const apt = document.querySelector(`.apt[data-floor="${t.floor}"][data-side="${t.side}"]`);
    let x = 50, y = 30 + (3 - t.floor) * 22;
    if (apt) {
      const b = els.building.getBoundingClientRect();
      const a = apt.getBoundingClientRect();
      x = ((a.left + a.width/2 - b.left) / b.width) * 100;
      y = ((a.top + 40 - b.top) / b.height) * 100;
    }
    if (correct) {
      state.streak++;
      const streakBonus = Math.min(80, state.streak * 10);
      const patienceBonus = Math.floor((t.patience / t.patienceMax) * 40);
      const gained = CORRECT_PTS + streakBonus + patienceBonus;
      state.score += gained;
      state.tenants = state.tenants.filter(x => x.id !== t.id);
      state.timeLeft = Math.min(SESSION_MS, state.timeLeft + BONUS_MS);
      sfx.correct(); sfx.door();
      showPopup(`+${gained}`, "good", x, y);
    } else {
      state.score = Math.max(0, state.score + WRONG_PTS);
      state.streak = 0;
      sfx.wrong();
      showPopup(`${WRONG_PTS}`, "bad", x, y);
    }
    state.held = null;
    // Refresh counter food if it no longer matches any tenant
    ensureCounterFood();
    updateHUD(); updateCounter(); updateLift(); renderTenants();
  }

  function showPopup(text, kind, xPct, yPct) {
    const el = document.createElement("div");
    el.className = "popup " + kind;
    el.style.left = xPct + "%";
    el.style.top = yPct + "%";
    el.textContent = text;
    els.building.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  function pickCounterFood() {
    if (!state.tenants.length) return FOODS[Math.floor(Math.random()*FOODS.length)];
    const sorted = [...state.tenants].sort((a,b) => a.patience - b.patience);
    return sorted[Math.floor(Math.random() * Math.min(3, sorted.length))].order;
  }
  function ensureCounterFood() {
    if (state.held) return;
    const valid = new Set(state.tenants.map(t => t.order));
    if (state.counterFood && valid.has(state.counterFood)) return;
    state.counterFood = pickCounterFood();
  }

  function spawnTenant() {
    const empties = [];
    for (const f of [1,2,3]) {
      for (const s of ["left","right"]) {
        if (!state.tenants.some(t => t.floor === f && t.side === s)) empties.push({floor:f, side:s});
      }
    }
    if (!empties.length) return;
    const slot = empties[Math.floor(Math.random()*empties.length)];
    const patienceMax = Math.max(9000, BASE_PATIENCE_MS - state.difficulty * 2200);
    state.tenants.push({
      id: nextTenantId++,
      floor: slot.floor, side: slot.side,
      order: FOODS[Math.floor(Math.random()*FOODS.length)],
      patience: patienceMax, patienceMax,
      seed: Math.floor(Math.random()*1000),
    });
    ensureCounterFood();
  }

  /* ------------------------- Game loop ------------------------- */
  function tick(now) {
    requestAnimationFrame(tick);
    if (state.phase !== "playing") { state.lastTick = now; return; }
    const dt = state.lastTick ? Math.min(200, now - state.lastTick) : 16;
    state.lastTick = now;

    state.timeLeft = Math.max(0, state.timeLeft - dt);
    const elapsed = SESSION_MS - state.timeLeft;
    const newDifficulty = Math.min(5, 1 + Math.floor(elapsed / 15_000));

    // Patience
    let expired = 0;
    for (const t of state.tenants) t.patience -= dt;
    const alive = state.tenants.filter(t => t.patience > 0);
    expired = state.tenants.length - alive.length;
    if (expired > 0) {
      state.tenants = alive;
      state.score = Math.max(0, state.score + EXPIRE_PTS * expired);
      state.streak = 0;
      sfx.wrong();
      ensureCounterFood();
    }

    // Spawn
    const desired = Math.min(5, 2 + Math.floor(state.difficulty / 2));
    const cooldown = Math.max(600, 2600 - state.difficulty * 350);
    state.spawnAcc += dt;
    if (state.tenants.length < desired && state.spawnAcc > cooldown) {
      state.spawnAcc = 0;
      spawnTenant();
    }

    // Tick sound at low time
    state.tickAcc += dt;
    if (state.tickAcc > 1000) {
      state.tickAcc = 0;
      if (state.timeLeft < 10_000 && state.timeLeft > 0) sfx.tick();
    }

    state.difficulty = newDifficulty;

    // Efficient partial updates
    updateHUD();
    renderTenants();
    updateCounter();

    if (state.timeLeft <= 0) endGame();
  }

  /* ------------------------- Overlays ------------------------- */
  function showMenu() {
    state.phase = "menu";
    els.overlay.classList.add("show");
    els.overlayCard.innerHTML = `
      <div class="emoji-big">🛗🍕</div>
      <h2>Lift Food Delivery</h2>
      <p>Race the lift, match the orders, unlock a discount coupon.</p>
      <button class="btn-primary" id="btn-start">START DELIVERING</button>
      <div class="kbd-hints">
        <div>↑ ↓ move lift</div>
        <div>Space = pick up / deliver</div>
      </div>
    `;
    document.getElementById("btn-start").addEventListener("click", startGame);
  }

  function showPaused() {
    els.overlay.classList.add("show");
    els.overlayCard.innerHTML = `
      <div class="emoji-big">⏸️</div>
      <h2>Paused</h2>
      <p>Take a breath. Your timer is safe.</p>
      <div class="actions">
        <button class="btn-primary" id="btn-resume" style="margin-top:0">Resume</button>
        <button class="btn-secondary" id="btn-restart2">Restart</button>
      </div>
    `;
    document.getElementById("btn-resume").addEventListener("click", () => { unlock(); resumeGame(); });
    document.getElementById("btn-restart2").addEventListener("click", () => { unlock(); startGame(); });
  }

  function showGameOver() {
    const coupon =
      state.score >= 1000 ? { code:"FOODIE10", label:"10% OFF", tier:"gold" }
      : state.score >= 500 ? { code:"FOODIE05", label:"5% OFF", tier:"silver" }
      : null;
    els.overlay.classList.add("show");
    const confetti = coupon ? `<div class="confetti">${
      Array.from({length:24}).map((_,i) => {
        const colors = ["#e26a3d","#43b39a","#f2b53a","#e15a8a","#8bb7d6"];
        const c = colors[i%5], left = Math.random()*100, dur = 1.4 + Math.random()*1.2, delay = Math.random()*.6, size = 6 + Math.random()*8;
        return `<span style="left:${left}%;width:${size}px;height:${size*.4}px;background:${c};animation-duration:${dur}s;animation-delay:${delay}s"></span>`;
      }).join("")
    }</div>` : "";
    els.overlayCard.innerHTML = `
      ${confetti}
      <div class="emoji-big">${coupon ? "🎉" : "🛵"}</div>
      <h2>${coupon ? "Nice run!" : "Round over"}</h2>
      <div class="row">
        <div class="stat"><div class="lab">Score</div><div class="val">${state.score}</div></div>
        <div class="stat"><div class="lab">Best</div><div class="val">${state.highScore}</div></div>
      </div>
      ${coupon ? `
        <div class="coupon ${coupon.tier}">
          <div class="shimmer"></div>
          <div class="top">
            <div>
              <div class="lab">Coupon unlocked</div>
              <div class="val">${coupon.label}</div>
            </div>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" opacity=".95"><path d="M4 6h16v2a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V6zm4 3v6h2V9H8zm4 0v6h4V9h-4z"/></svg>
          </div>
          <div class="code-row">
            <span class="code">${coupon.code}</span>
            <button class="copy" id="btn-copy">Copy</button>
          </div>
        </div>
      ` : `<p style="margin-top:14px">Score <b>500+</b> for a 5% coupon, <b>1000+</b> for 10%.</p>`}
      <div class="actions">
        <button class="btn-primary" id="btn-again" style="margin-top:0">↻ Play again</button>
        <button class="btn-secondary" id="btn-home">⌂ Home</button>
      </div>
    `;
    document.getElementById("btn-again").addEventListener("click", () => { unlock(); startGame(); });
    document.getElementById("btn-home").addEventListener("click", () => { unlock(); resetToMenu(); });
    const copyBtn = document.getElementById("btn-copy");
    if (copyBtn) copyBtn.addEventListener("click", () => {
      if (navigator.clipboard) navigator.clipboard.writeText(coupon.code);
      copyBtn.textContent = "Copied!";
      setTimeout(() => copyBtn.textContent = "Copy", 1500);
    });
  }

  function hideOverlay() { els.overlay.classList.remove("show"); }

  /* ------------------------- Game control ------------------------- */
  function startGame() {
    unlock();
    state.phase = "playing";
    state.score = 0;
    state.timeLeft = SESSION_MS;
    state.difficulty = 1;
    state.lift = { floor: 0, target: 0, moving: false, doorsOpen: true };
    state.tenants = [];
    state.held = null;
    state.counterFood = null;
    state.streak = 0;
    state.spawnAcc = 0;
    state.tickAcc = 0;
    state.lastTick = 0;
    // Seed first tenant
    spawnTenant();
    ensureCounterFood();
    hideOverlay();
    sfx.click();
    updateHUD(); updateLift(); updateCounter(); renderTenants();
  }
  function pauseGame() {
    if (state.phase !== "playing") return;
    state.phase = "paused";
    showPaused();
    updateHUD();
  }
  function resumeGame() {
    if (state.phase !== "paused") return;
    state.phase = "playing";
    state.lastTick = 0;
    hideOverlay();
    updateHUD();
  }
  function endGame() {
    state.phase = "over";
    if (state.score > state.highScore) {
      state.highScore = state.score;
      try { localStorage.setItem(HS_KEY, String(state.highScore)); } catch {}
    }
    sfx.over();
    updateHUD();
    showGameOver();
  }
  function resetToMenu() {
    state.phase = "menu";
    state.tenants = []; state.held = null; state.counterFood = null;
    state.lift = { floor: 0, target: 0, moving: false, doorsOpen: true };
    updateHUD(); updateLift(); updateCounter(); renderTenants();
    showMenu();
  }

  /* ------------------------- Wiring ------------------------- */
  function unlock() { getCtx(); }
  els.btnPause.addEventListener("click", () => {
    unlock(); sfx.click();
    if (state.phase === "playing") pauseGame();
    else if (state.phase === "paused") resumeGame();
  });
  els.btnRestart.addEventListener("click", () => { unlock(); sfx.click(); startGame(); });
  els.btnMute.addEventListener("click", () => {
    unlock();
    muted = !muted;
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    updateHUD();
    if (!muted) sfx.click();
  });

  els.mbUp.addEventListener("click", () => {
    unlock(); sfx.click();
    const next = Math.min(3, state.lift.floor + 1);
    callLift(next);
  });
  els.mbDown.addEventListener("click", () => {
    unlock(); sfx.click();
    const next = Math.max(0, state.lift.floor - 1);
    callLift(next);
  });
  els.mbAct.addEventListener("click", () => {
    unlock();
    if (state.lift.floor === 0 && !state.held) doPickup();
    else if (state.held) {
      const match = state.tenants.find(t => t.floor === state.lift.floor && t.order === state.held)
        || state.tenants.find(t => t.floor === state.lift.floor);
      if (match) doDeliver(match.id);
    }
  });

  window.addEventListener("keydown", e => {
    if (["ArrowUp","ArrowDown"," ","Enter"].includes(e.key)) e.preventDefault();
    if (e.key.toLowerCase() === "p") {
      unlock();
      if (state.phase === "playing") pauseGame();
      else if (state.phase === "paused") resumeGame();
      return;
    }
    if (state.phase !== "playing") return;
    if (e.key === "ArrowUp") callLift(Math.min(3, state.lift.floor + 1));
    else if (e.key === "ArrowDown") callLift(Math.max(0, state.lift.floor - 1));
    else if (e.key === " " || e.key === "Enter") {
      unlock();
      if (state.lift.floor === 0 && !state.held) doPickup();
      else if (state.held) {
        const match = state.tenants.find(t => t.floor === state.lift.floor && t.order === state.held)
          || state.tenants.find(t => t.floor === state.lift.floor);
        if (match) doDeliver(match.id);
      }
    }
  });

  /* ------------------------- Boot ------------------------- */
  buildFloors();
  updateHUD();
  updateLift();
  updateCounter();
  renderTenants();
  showMenu();
  requestAnimationFrame(tick);
})();
