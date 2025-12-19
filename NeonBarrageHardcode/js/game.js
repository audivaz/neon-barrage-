/* =========================================================
   Mortar Wars - game.js
   Drop-in file for: <script src="js/game.js"></script>
========================================================= */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

// --------------------
// DOM
// --------------------
const angleSlider = document.getElementById("angle-slider");
const powerSlider = document.getElementById("power-slider");
const angleValue = document.getElementById("angle-value");
const powerValue = document.getElementById("power-value");
const fireBtn = document.getElementById("fire-btn");

const menuOverlay = document.getElementById("menu-overlay");
const btn1p = document.getElementById("btn-1p");
const btn2p = document.getElementById("btn-2p");

const gameOverOverlay = document.getElementById("game-over-overlay");
const gameOverTitle = document.getElementById("game-over-title");
const btnPlayAgain = document.getElementById("btn-play-again");

const weaponButtons = document.querySelectorAll(".weapon");

const p1Name = document.getElementById("p1-name");
const p2Name = document.getElementById("p2-name");

// top HUD bars
const p1HealthEl = document.getElementById("p1-health");
const p2HealthEl = document.getElementById("p2-health");
const roundLabelEl = document.getElementById("round-label");
const turnLabelEl = document.getElementById("turn-label");

// --------------------
// MODE / STATE
// --------------------
const MODE_CPU = "CPU";
const MODE_PVP = "PVP";
let gameMode = MODE_CPU;

const STATE_MENU = "MENU";
const STATE_PLAYING = "PLAYING";
const STATE_GAMEOVER = "GAMEOVER";
let gameState = STATE_MENU;

// --------------------
// TURN / LOCKS
// --------------------
const TURN_P1 = "P1";
const TURN_P2 = "P2";
let currentTurn = TURN_P1;
let round = 1;

// Prevent multi-frame turn flipping & UI flicker
let shotInProgress = false;

// Prevent repeated game-over scheduling
let gameOverScheduled = false;

// --------------------
// TERRAIN
// --------------------
const terrainResolution = 4;
let terrain = [];

function generateTerrain() {
  terrain = [];
  const baseHeight = canvas.height - 80;
  const variation = 60;
  let height = baseHeight;

  for (let x = 0; x <= canvas.width; x += terrainResolution) {
    height += (Math.random() - 0.5) * 10;
    height = Math.max(baseHeight - variation, Math.min(baseHeight + variation, height));
    terrain.push(height);
  }
}

// --------------------
// BACKGROUND
// --------------------
let stars = [];

function initStars() {
  stars = Array.from({ length: 140 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: Math.random() * 1.4 + 0.2,
    a: Math.random() * 0.6 + 0.15
  }));
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, "#050012");
  g.addColorStop(1, "#0b0014");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "white";
  for (const s of stars) {
    ctx.globalAlpha = s.a;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // vertical grid lines
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,246,255,0.08)";
  for (let x = 0; x < canvas.width; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
}

// --------------------
// ENTITIES
// --------------------
const p1 = { x: 100, y: 0, radius: 8, health: 100, maxHealth: 100 };
const p2 = { x: 0, y: 0, radius: 8, health: 100, maxHealth: 100 };

// Aim state PER PLAYER
const WEAPON_HE = "HE";
const WEAPON_CLUSTER = "CLUSTER";
const WEAPON_AIRSTRIKE = "AIRSTRIKE";
const WEAPON_NAPALM = "NAPALM";
const weaponNames = [WEAPON_HE, WEAPON_CLUSTER, WEAPON_AIRSTRIKE, WEAPON_NAPALM];

const p1Aim = { angle: 45, power: 50, weapon: WEAPON_HE };
const p2Aim = { angle: 45, power: 50, weapon: WEAPON_HE };

// Projectiles / FX
let projectile = null;        // main projectile
let subProjectiles = [];      // cluster bomblets
let pendingAirStrikes = [];   // airstrike pending
let airStrikeBombs = [];      // for the falling bombs
let napalmFires = [];         // for napalm fire pools
let explosions = [];
let projectileTrail = [];

const gravity = 0.6;

// Tuning
const POWER_SCALE = 0.33;

// Crater tuning (safer / less destructive)
const CRATER_RADIUS = 36;
const CRATER_DEPTH_MULT = 0.55;

// CPU
let cpuThinkTimer = 0;

// Screen shake
let screenShake = { intensity: 0, duration: 0 };

// --------------------
// RESIZE
// --------------------
function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.floor(rect.width);
  canvas.height = Math.floor(rect.height);

  generateTerrain();
  initStars();

  // reposition players
  p1.x = 100;
  p2.x = canvas.width - 100;

  snapToTerrain(p1);
  snapToTerrain(p2);

  // clear mid-air stuff to avoid weirdness on resize
  projectile = null;
  subProjectiles = [];
  pendingAirStrikes = [];
  airStrikeBombs = [];
  napalmFires = [];
  explosions = [];
  projectileTrail = [];
  shotInProgress = false;

  setFireButtonState(true);
}

window.addEventListener("resize", resizeCanvas);

// --------------------
// HELPERS
// --------------------
const isGameOver = () => p1.health <= 0 || p2.health <= 0;

function getCurrentAim() {
  return currentTurn === TURN_P1 ? p1Aim : p2Aim;
}

function getCurrentShooter() {
  return currentTurn === TURN_P1 ? p1 : p2;
}

function getCurrentTarget() {
  // opponent of current shooter (no friendly fire)
  return currentTurn === TURN_P1 ? p2 : p1;
}

function updateSliderVisual(slider) {
  const max = Number(slider.max || 100);
  const val = Number(slider.value || 0);
  const pct = max === 0 ? 0 : (val / max) * 100;
  slider.style.setProperty("--val", `${pct}%`);
}

// keep DOM changes from thrashing every frame
let lastCanFire = null;

function setFireButtonState(force = false) {
  const canFire =
    gameState === STATE_PLAYING &&
    !isGameOver() &&
    !projectile &&
    subProjectiles.length === 0 &&
    pendingAirStrikes.length === 0 &&
    airStrikeBombs.length === 0 &&
    napalmFires.length === 0 &&
    !(gameMode === MODE_CPU && currentTurn === TURN_P2);

  if (!force && canFire === lastCanFire) return;
  lastCanFire = canFire;

  fireBtn.disabled = !canFire;
  fireBtn.classList.toggle("can-fire", canFire);
}

function syncWeaponUI() {
  const aim = getCurrentAim();
  weaponButtons.forEach((btn, idx) => {
    btn.classList.toggle("active", weaponNames[idx] === aim.weapon);
  });
}

function syncSlidersToCurrentTurn() {
  const aim = getCurrentAim();
  angleSlider.value = String(aim.angle);
  powerSlider.value = String(aim.power);
  angleValue.textContent = `${aim.angle}°`;
  powerValue.textContent = `${aim.power}%`;

  updateSliderVisual(angleSlider);
  updateSliderVisual(powerSlider);

  syncWeaponUI();
  setFireButtonState(true);
}

function endTurn() {
  cpuThinkTimer = 0;
  shotInProgress = false;

  currentTurn = currentTurn === TURN_P1 ? TURN_P2 : TURN_P1;
  if (currentTurn === TURN_P1) round++;

  syncSlidersToCurrentTurn();
}

function showGameOver() {
  gameState = STATE_GAMEOVER;

  const p1Wins = p2.health <= 0;
  const winnerName = p1Wins ? p1Name.textContent : p2Name.textContent;

  gameOverTitle.textContent = `${winnerName} WINS!`;
  gameOverOverlay.style.display = "flex";

  // keep your theme coloring
  btnPlayAgain.classList.toggle("cyan", p1Wins);
  btnPlayAgain.classList.toggle("pink", !p1Wins);
}

// --------------------
// TERRAIN / FX
// --------------------
function snapToTerrain(entity) {
  const idx = Math.floor(entity.x / terrainResolution);
  if (terrain[idx] != null) entity.y = terrain[idx] - entity.radius;
}

function destroyTerrain(x, radius) {
  const centerIndex = Math.floor(x / terrainResolution);
  const craterRadius = Math.floor(radius / terrainResolution);

  for (let i = -craterRadius; i <= craterRadius; i++) {
    const idx = centerIndex + i;
    if (idx < 0 || idx >= terrain.length) continue;

    const dist = Math.abs(i) * terrainResolution;
    const depth = Math.sqrt(Math.max(0, radius * radius - dist * dist));
    terrain[idx] += depth * CRATER_DEPTH_MULT;
  }
}

function createExplosion(x, y) {
  explosions.push({ x, y, radius: 5, life: 1 });

  // screen shake
  screenShake.intensity = 12;
  screenShake.duration = 18;
}

// --------------------
// FIRING / WEAPONS
// --------------------
function fireProjectile(shooter, aim) {
  const rad = (aim.angle * Math.PI) / 180;
  const dir = shooter === p1 ? 1 : -1;

  projectile = {
    x: shooter.x,
    y: shooter.y,
    vx: Math.cos(rad) * aim.power * POWER_SCALE * dir,
    vy: Math.sin(rad) * aim.power * POWER_SCALE * -1,
    radius: 6,
    weapon: aim.weapon
  };

  projectileTrail = [];
  shotInProgress = true;
  setFireButtonState(true);
}

function cpuFire() {
  p2Aim.weapon = WEAPON_HE;
  p2Aim.angle = 35 + Math.random() * 40;
  p2Aim.power = 45 + Math.random() * 35;
  fireProjectile(p2, p2Aim);
}

// --------------------
// INPUT
// --------------------
btn1p?.addEventListener("click", () => startGame(MODE_CPU));
btn2p?.addEventListener("click", () => startGame(MODE_PVP));

btnPlayAgain?.addEventListener("click", () => {
  gameOverOverlay.style.display = "none";
  startGame(gameMode);
});

angleSlider?.addEventListener("input", () => {
  if (gameState !== STATE_PLAYING) return;
  const aim = getCurrentAim();
  aim.angle = Number(angleSlider.value);
  angleValue.textContent = `${aim.angle}°`;
  updateSliderVisual(angleSlider);
});

powerSlider?.addEventListener("input", () => {
  if (gameState !== STATE_PLAYING) return;
  const aim = getCurrentAim();
  aim.power = Number(powerSlider.value);
  powerValue.textContent = `${aim.power}%`;
  updateSliderVisual(powerSlider);
});

fireBtn?.addEventListener("click", () => {
  if (gameState !== STATE_PLAYING) return;
  if (projectile || subProjectiles.length || pendingAirStrikes.length || airStrikeBombs.length) return;
  if (gameMode === MODE_CPU && currentTurn === TURN_P2) return;

  fireProjectile(getCurrentShooter(), getCurrentAim());
});

window.addEventListener("keydown", (e) => {
  if (gameState !== STATE_PLAYING) return;

  // P1 quick fire
  if (e.key === " " && currentTurn === TURN_P1 && !projectile && subProjectiles.length === 0) {
    fireProjectile(p1, p1Aim);
    return;
  }

  // P2 controls in PVP
  if (gameMode === MODE_PVP && currentTurn === TURN_P2 && !projectile && subProjectiles.length === 0) {
    const k = e.key.toLowerCase();
    if (k === "a") p2Aim.angle = Math.max(0, p2Aim.angle - 1);
    if (k === "d") p2Aim.angle = Math.min(90, p2Aim.angle + 1);
    if (k === "w") p2Aim.power = Math.min(100, p2Aim.power + 1);
    if (k === "s") p2Aim.power = Math.max(0, p2Aim.power - 1);

    if (e.key === "Enter") {
      fireProjectile(p2, p2Aim);
      return;
    }

    syncSlidersToCurrentTurn();
  }
});

// Weapon selection (use current player's aim)
weaponButtons.forEach((btn, index) => {
  btn.addEventListener("click", () => {
    if (gameState !== STATE_PLAYING) return;
    const aim = getCurrentAim();
    aim.weapon = weaponNames[index];
    syncWeaponUI();
  });
});

// --------------------
// GAME START
// --------------------
function startGame(mode) {
  gameMode = mode;
  gameState = STATE_PLAYING;

  menuOverlay.style.display = "none";
  gameOverOverlay.style.display = "none";

  gameOverScheduled = false;
  shotInProgress = false;
  cpuThinkTimer = 0;

  p1.health = p1.maxHealth = 100;
  p2.health = p2.maxHealth = 100;
  round = 1;
  currentTurn = TURN_P1;

  p1Aim.angle = 45; p1Aim.power = 50; p1Aim.weapon = WEAPON_HE;
  p2Aim.angle = 45; p2Aim.power = 50; p2Aim.weapon = WEAPON_HE;

  p1Name.textContent = "PLAYER 1";
  p2Name.textContent = (mode === MODE_CPU) ? "CPU" : "PLAYER 2";

  projectile = null;
  subProjectiles = [];
  pendingAirStrikes = [];
  airStrikeBombs = [];
  explosions = [];
  projectileTrail = [];

  resizeCanvas();
  syncSlidersToCurrentTurn();
}

// --------------------
// UPDATE
// --------------------
function update() {
  if (gameState !== STATE_PLAYING) return;

  if (isGameOver()) {
    if (!gameOverScheduled) {
      gameOverScheduled = true;
      setTimeout(showGameOver, 700);
    }
    return;
  }

  // shake decay
  if (screenShake.duration > 0) {
    screenShake.duration--;
    screenShake.intensity *= 0.9;
  }

  snapToTerrain(p1);
  snapToTerrain(p2);

  // CPU turn (only fires if no shot active)
  if (
    gameMode === MODE_CPU &&
    currentTurn === TURN_P2 &&
    !projectile &&
    subProjectiles.length === 0 &&
    pendingAirStrikes.length === 0 &&
    airStrikeBombs.length === 0 &&
    napalmFires.length === 0 &&
    !shotInProgress
  ) {
    cpuThinkTimer++;
    if (cpuThinkTimer > 60) {
      cpuThinkTimer = 0;
      cpuFire();
    }
  }

  // Airstrike scheduling -> spawn bombs after delay
  for (let i = pendingAirStrikes.length - 1; i >= 0; i--) {
    const strike = pendingAirStrikes[i];
    strike.delay--;
    if (strike.delay <= 0) {
      // Spawn a few bombs above the target zone
      const count = 5;
      for (let b = 0; b < count; b++) {
        airStrikeBombs.push({
          x: strike.targetX + (Math.random() - 0.5) * 140,
          y: -30 - Math.random() * 120,
          vx: (Math.random() - 0.5) * 1.2,
          vy: 2.0 + Math.random() * 1.2,
          radius: 5,
          damage: 14
        });
      }
      pendingAirStrikes.splice(i, 1);
    }
  }

  // Airstrike bombs update
  for (let i = airStrikeBombs.length - 1; i >= 0; i--) {
    const bomb = airStrikeBombs[i];

    bomb.vy += gravity * 0.25;
    bomb.x += bomb.vx;
    bomb.y += bomb.vy;

    // out of bounds
    if (bomb.x < -50 || bomb.x > canvas.width + 50 || bomb.y > canvas.height + 80) {
      airStrikeBombs.splice(i, 1);
      continue;
    }

    // player hit first
    const target = getCurrentTarget();
    const dxp = bomb.x - target.x;
    const dyp = bomb.y - target.y;
    if (Math.hypot(dxp, dyp) < bomb.radius + target.radius) {
      target.health = Math.max(0, target.health - bomb.damage);
      createExplosion(bomb.x, bomb.y);
      destroyTerrain(bomb.x, CRATER_RADIUS * 0.35);
      airStrikeBombs.splice(i, 1);
      continue;
    }

    // terrain hit
    const tIdx = Math.floor(bomb.x / terrainResolution);
    if (tIdx >= 0 && tIdx < terrain.length && bomb.y >= terrain[tIdx]) {
      createExplosion(bomb.x, bomb.y);
      destroyTerrain(bomb.x, CRATER_RADIUS * 0.6);
      airStrikeBombs.splice(i, 1);
      continue;
    }
  }

  // Main projectile
  if (projectile) {
    projectile.vy += gravity;
    projectile.x += projectile.vx;
    projectile.y += projectile.vy;

    // Cluster split (once)
    if (projectile.weapon === WEAPON_CLUSTER && projectile.vy > 0) {

      for (let i = 0; i < 5; i++) {
        subProjectiles.push({
          x: projectile.x,
          y: projectile.y,
          vx: projectile.vx + (Math.random() - 0.5) * 4,
          vy: projectile.vy + (Math.random() - 0.5) * 3,
          radius: 4,
          damage: 8
        });
      }

      projectile = null;
      // The turn end logic will handle re-enabling the fire button
    } else {
      projectileTrail.push({
        x: projectile.x,
        y: projectile.y,
        radius: projectile.radius * (0.5 + Math.random() * 0.5),
        alpha: 1,
        life: 25
      });

      // --- Projectile Collision Detection ---
      const tIdx = Math.floor(projectile.x / terrainResolution);
      const hitTerrain = tIdx >= 0 && tIdx < terrain.length && projectile.y >= terrain[tIdx];
      const target = getCurrentTarget();
      const hitPlayer = Math.hypot(projectile.x - target.x, projectile.y - target.y) < projectile.radius + target.radius;
      const outOfBounds = projectile.x < -50 || projectile.x > canvas.width + 50 || projectile.y > canvas.height + 50;

      if (hitTerrain || hitPlayer || outOfBounds) {
        // This is where the projectile has landed or hit something.
        if (projectile.weapon === WEAPON_AIRSTRIKE) {
          // FIXED: Use the projectile's actual impact point.
          pendingAirStrikes.push({ targetX: projectile.x, delay: 20 });

        } else if (projectile.weapon === WEAPON_NAPALM) {
          // NEW: Create a fire pool on impact.
          napalmFires.push({ x: projectile.x, radius: 60, life: 180 }); // 3 seconds

        } else { // Default for HE Shell
          if (hitPlayer) {
            target.health = Math.max(0, target.health - 25);
          }
          createExplosion(projectile.x, projectile.y);
          if (hitTerrain) {
            destroyTerrain(projectile.x, CRATER_RADIUS);
          }
        }

        // The projectile is now gone.
        projectile = null;
      }
    }
  }

  // Cluster bomblets (safe backward loop)
  for (let i = subProjectiles.length - 1; i >= 0; i--) {
    const sub = subProjectiles[i];

    sub.vy += gravity;
    sub.x += sub.vx;
    sub.y += sub.vy;

    if (sub.x < -50 || sub.x > canvas.width + 50 || sub.y > canvas.height + 50) {
      subProjectiles.splice(i, 1);
      continue;
    }

    // Splash damage for cluster bombs (check both players)
    for (const player of [p1, p2]) {
      const dx = sub.x - player.x;
      const dy = sub.y - player.y;
      if (Math.hypot(dx, dy) < sub.radius + player.radius) {
        player.health = Math.max(0, player.health - sub.damage);
        createExplosion(sub.x, sub.y);
        subProjectiles.splice(i, 1);
        break; // Stop checking players for this bomblet
      }
    }
    
    const tIdx = Math.floor(sub.x / terrainResolution);
    if (tIdx >= 0 && tIdx < terrain.length && sub.y >= terrain[tIdx]) {
      createExplosion(sub.x, sub.y);
      destroyTerrain(sub.x, CRATER_RADIUS * 0.45);
      subProjectiles.splice(i, 1);
      continue;
    }
  }

  // Napalm fire update
  for (let i = napalmFires.length - 1; i >= 0; i--) {
    const fire = napalmFires[i];
    fire.life--;

    // Damage players standing in the fire
    for (const player of [p1, p2]) {
      // Check if player is inside the fire radius
      if (Math.abs(player.x - fire.x) < fire.radius) {
        // Damage is per frame, so keep it low
        player.health = Math.max(0, player.health - 0.2);
      }
    }

    if (fire.life <= 0) {
      napalmFires.splice(i, 1);
    }
  }

  // Explosions update
  for (const e of explosions) {
    e.radius += 3;
    e.life -= 0.05;
  }
  explosions = explosions.filter(e => e.life > 0);

  // Trail update
  for (const p of projectileTrail) {
    p.life--;
    p.alpha = p.life / 25;
  }
  projectileTrail = projectileTrail.filter(p => p.life > 0);

  // TURN END — only once per shot
  if (shotInProgress) {
    const projectilesInAir =
      projectile ||
      subProjectiles.length > 0 ||
      pendingAirStrikes.length > 0 ||
      airStrikeBombs.length > 0 ||
      napalmFires.length > 0;

    const explosionsActive = explosions.length > 0;
    const explosionsFading = explosions.every(e => e.life < 0.8);

    if (!projectilesInAir && (!explosionsActive || explosionsFading)) {
      endTurn();
    }
  }
}

// --------------------
// DRAW
// --------------------
function drawTerrain() {
  ctx.beginPath();
  ctx.moveTo(0, canvas.height);
  for (let i = 0; i < terrain.length; i++) {
    ctx.lineTo(i * terrainResolution, terrain[i]);
  }
  ctx.lineTo(canvas.width, canvas.height);
  ctx.closePath();
  ctx.fillStyle = "rgba(10,5,20,0.95)";
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < terrain.length; i++) {
    ctx.lineTo(i * terrainResolution, terrain[i]);
  }
  ctx.strokeStyle = "#ff00ff";
  ctx.lineWidth = 2;
  ctx.save();
  ctx.shadowBlur = 18;
  ctx.shadowColor = "#ff00ff";
  ctx.stroke();
  ctx.restore();
}

function drawExplosions() {
  for (const e of explosions) {
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,0,${e.life})`;
    ctx.fill();
  }
}

function drawTrajectoryPreview() {
  if (gameState !== STATE_PLAYING) return;
  if (projectile || subProjectiles.length || pendingAirStrikes.length || airStrikeBombs.length) return;
  if (gameMode === MODE_CPU && currentTurn === TURN_P2) return;

  const shooter = getCurrentShooter();
  const aim = getCurrentAim();
  const dir = shooter === p1 ? 1 : -1;

  ctx.beginPath();
  ctx.moveTo(shooter.x, shooter.y);

  let tx = shooter.x;
  let ty = shooter.y;

  const rad = (aim.angle * Math.PI) / 180;
  let vx = Math.cos(rad) * aim.power * POWER_SCALE * dir;
  let vy = Math.sin(rad) * aim.power * POWER_SCALE * -1;

  for (let i = 0; i < 34; i++) {
    vy += gravity * 0.1;
    tx += vx * 0.1;
    ty += vy * 0.1;
    ctx.lineTo(tx, ty);
  }

  ctx.strokeStyle = currentTurn === TURN_P1 ? "rgba(0,246,255,0.4)" : "rgba(255,0,255,0.35)";
  ctx.stroke();
}

function drawProjectileTrail() {
  for (const p of projectileTrail) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 246, 255, ${p.alpha * 0.7})`;
    ctx.save();
    ctx.shadowBlur = 8;
    ctx.shadowColor = "#00f6ff";
    ctx.fill();
    ctx.restore();
  }
}

function drawProjectile() {
  if (!projectile) return;
  ctx.beginPath();
  ctx.arc(projectile.x, projectile.y, projectile.radius, 0, Math.PI * 2);
  ctx.fillStyle = "#00f6ff";
  ctx.save();
  ctx.shadowBlur = 15;
  ctx.shadowColor = "#00f6ff";
  ctx.fill();
  ctx.restore();
}

function drawSubProjectiles() {
  for (const p of subProjectiles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = "#ffdd00";
    ctx.save();
    ctx.shadowBlur = 10;
    ctx.shadowColor = "#ffdd00";
    ctx.fill();
    ctx.restore();
  }
}

/* ✅ FIX: Missing function that was crashing your game */
function drawAirStrikeBombs() {
  if (!airStrikeBombs || airStrikeBombs.length === 0) return;

  for (const bomb of airStrikeBombs) {
    ctx.beginPath();
    ctx.arc(bomb.x, bomb.y, bomb.radius ?? 5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffdd00";
    ctx.save();
    ctx.shadowBlur = 14;
    ctx.shadowColor = "#ffdd00";
    ctx.fill();
    ctx.restore();
  }
}

function drawNapalmFires() {
  for (const fire of napalmFires) {
    const lifePercent = fire.life / 180;
    // Draw several flickering particles for the fire effect
    for (let i = 0; i < 15; i++) {
      ctx.beginPath();
      // Position particles along the ground within the radius
      const particleX = fire.x + (Math.random() - 0.5) * fire.radius * 1.8;
      const terrainY = terrain[Math.floor(particleX / terrainResolution)] || fire.y;
      const particleY = terrainY - Math.random() * 25; // Flames go up from terrain
      const radius = Math.random() * 6 + 2;
      const alpha = (Math.random() * 0.5 + 0.3) * lifePercent;

      // Alternate between orange and yellow
      const color = Math.random() > 0.5 ? `rgba(255, 165, 0, ${alpha})` : `rgba(255, 220, 0, ${alpha})`;
      ctx.fillStyle = color;
      ctx.arc(particleX, particleY, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawLauncher(entity, color, aim) {
  const dir = entity === p1 ? 1 : -1;

  ctx.strokeStyle = color;
  ctx.lineWidth = 3;

  const x = entity.x;
  const y = entity.y;

  // head
  ctx.beginPath();
  ctx.arc(x, y - 18, 6, 0, Math.PI * 2);
  ctx.stroke();

  // body
  ctx.beginPath();
  ctx.moveTo(x, y - 12);
  ctx.lineTo(x, y);
  ctx.stroke();

  // arms
  ctx.beginPath();
  ctx.moveTo(x, y - 8);
  ctx.lineTo(x + dir * 10, y - 2);
  ctx.stroke();

  // legs
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - dir * 6, y + 10);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dir * 10, y + 10);
  ctx.stroke();

  // mortar tube
  const rad = (aim.angle * Math.PI) / 180;
  const tubeLen = 18;
  const tx = x + Math.cos(rad) * tubeLen * dir;
  const ty = y + Math.sin(rad) * tubeLen * -1;

  ctx.beginPath();
  ctx.moveTo(x, y - 2);
  ctx.lineTo(tx, ty);
  ctx.stroke();
}

function draw() {
  ctx.save();

  // screen shake translate
  if (screenShake.duration > 0) {
    const sx = (Math.random() - 0.5) * screenShake.intensity;
    const sy = (Math.random() - 0.5) * screenShake.intensity;
    ctx.translate(sx, sy);
  }

  drawBackground();
  drawTerrain();
  drawExplosions();
  drawTrajectoryPreview();

  drawProjectileTrail();
  drawProjectile();
  drawSubProjectiles();
  drawAirStrikeBombs();
  drawNapalmFires();

  drawLauncher(p1, "#00f6ff", p1Aim);
  drawLauncher(p2, "#ff00ff", p2Aim);

  ctx.restore();
}

// --------------------
// UI
// --------------------
function updateUI() {
  // health bars
  p1HealthEl.style.width = `${(p1.health / p1.maxHealth) * 100}%`;
  p2HealthEl.style.width = `${(p2.health / p2.maxHealth) * 100}%`;

  // round/turn labels
  roundLabelEl.textContent = `ROUND ${round}`;
  const turnText =
    currentTurn === TURN_P1
      ? "P1 TURN"
      : (gameMode === MODE_CPU ? "CPU TURN" : "P2 TURN");
  turnLabelEl.textContent = turnText;

  // keep slider readout accurate
  const aim = getCurrentAim();
  angleValue.textContent = `${aim.angle}°`;
  powerValue.textContent = `${aim.power}%`;

  setFireButtonState(false);
}

// --------------------
// LOOP
// --------------------
function loop() {
  try {
    update();
    draw();
    updateUI();
  } catch (err) {
    console.error("Game loop error:", err);
    return;
  }
  requestAnimationFrame(loop);
}

// --------------------
// BOOT
// --------------------
function boot() {
  resizeCanvas();

  // initialize slider visuals
  angleSlider.value = String(p1Aim.angle);
  powerSlider.value = String(p1Aim.power);
  updateSliderVisual(angleSlider);
  updateSliderVisual(powerSlider);

  syncWeaponUI();
  setFireButtonState(true);

  // Start in menu
  gameState = STATE_MENU;
  menuOverlay.style.display = "flex";
  if (gameOverOverlay) gameOverOverlay.style.display = "none";
}

boot();
loop();
