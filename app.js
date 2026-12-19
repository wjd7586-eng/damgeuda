"use strict";

const COUPON_URL = "";
const FALL_TIMES = [820, 760, 700, 640, 580];
const DROP_DELAY = [500, 1800];
const WRONG_TAP_MS = 600;
const HEADROOM = 0.15;
const GRADES = [
  { limit: 0.2, points: 100, label: "번개 손" },
  { limit: 0.45, points: 70, label: "빠름" },
  { limit: 0.7, points: 40, label: "좋아요" },
  { limit: 1, points: 10, label: "아슬아슬" },
];
const MISS = { points: 0, label: "놓침" };
const items = {
  sauna: { name: "사우나백·때타월 세트", art: "assets/sauna.png", color: "#226457" },
  bath: { name: "아로마 입욕제·배쓰밤", art: "assets/bath.png", color: "#8a4a66" },
  snack: { name: "고단백·효소 회복 간식", art: "assets/snack.png", color: "#826039" },
};

const byId = (id) => document.getElementById(id);
const steps = [...document.querySelectorAll(".steps li")];
const sections = [...document.querySelectorAll("main > section")];
const board = byId("board");
const banner = byId("banner");
const feedback = byId("hit-message");
const viewResult = byId("view-result");
const shareStatus = byId("share-status");
const manualShare = byId("manual-share");
const shareText = byId("share-text");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const localDev = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const canTrack = (location.protocol === "https:" || localDev) && typeof crypto.randomUUID === "function";
const visitId = canTrack ? crypto.randomUUID() : null;
const visitorId = canTrack ? getVisitorId() : null;

let screen = "intro";
let selectedItem;
let round;
let timer;
let animation;
let offerTimer;

function getVisitorId() {
  const key = "damgeuda.visitor";
  const newId = crypto.randomUUID();
  try {
    const storedId = localStorage.getItem(key);
    if (uuid.test(storedId ?? "")) return storedId;
    localStorage.setItem(key, newId);
  } catch {
    // Storage can be disabled. The ID still works for this page visit.
  }
  return newId;
}

function track(type, details = {}) {
  if (!canTrack) return;
  const body = JSON.stringify({
    id: crypto.randomUUID(),
    type,
    visitorId,
    visitId,
    ...details,
  });
  const send = () => fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  });
  // Reuse the event ID so a retry cannot add a second row.
  void send()
    .then((response) => response.status === 502, () => true)
    .then((retry) => retry ? send() : undefined)
    .catch(() => {});
}

const lanes = FALL_TIMES.map((_, index) => {
  const lane = document.createElement("button");
  lane.className = "lane";
  lane.type = "button";
  lane.setAttribute("aria-label", `${index + 1}번 줄`);
  lane.innerHTML = '<span class="track" aria-hidden="true"><span class="stick"><img alt="" width="24" height="24"></span></span><span class="lane-number" aria-hidden="true"></span>';
  lane.querySelector(".lane-number").textContent = index + 1;
  lane.addEventListener("pointerdown", (event) => {
    if (event.button === 0 && event.isPrimary) pressLane(index);
  });
  lane.addEventListener("click", (event) => {
    if (event.detail === 0) pressLane(index);
  });
  byId("lanes").append(lane);
  return { lane, stick: lane.querySelector(".stick"), image: lane.querySelector("img") };
});

let priorLimit = 0;
byId("zones").style.setProperty("--headroom", `${HEADROOM * 100}%`);
for (const { limit, points } of GRADES) {
  const zone = document.createElement("div");
  zone.className = "zone";
  zone.style.flexBasis = `${(limit - priorLimit) * (1 - HEADROOM) * 100}%`;
  zone.textContent = `+${points}`;
  byId("zones").append(zone);
  priorLimit = limit;
}

if (COUPON_URL) {
  byId("coupon-link").href = COUPON_URL;
  byId("coupon-link").hidden = false;
  byId("coupon-pending").hidden = true;
}

function showScreen(next) {
  screen = next;
  const currentStep = next === "intro" ? 0 : next === "play" ? 1 : 2;
  steps.forEach((step, index) => {
    if (index === currentStep) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  for (const section of sections) section.hidden = section.id !== next;
  byId(next).querySelector("h1, h2").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function shuffledLanes() {
  const order = FALL_TIMES.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

function showBanner(message) {
  banner.textContent = message;
  banner.hidden = !message;
}

function beginCountdown(count) {
  showBanner(count > 0 ? String(count) : "시작!");
  timer = window.setTimeout(() => {
    if (count > 0) {
      beginCountdown(count - 1);
      return;
    }
    showBanner("");
    round.running = true;
    feedback.textContent = "막대가 떨어질 때까지 기다리세요.";
    queueDrop();
  }, count > 0 ? 650 : 500);
}

function queueDrop() {
  const [min, max] = DROP_DELAY;
  timer = window.setTimeout(drop, min + Math.random() * (max - min));
}

function drop() {
  const turn = round.records.length;
  const index = round.order[turn];
  const { lane } = lanes[index];
  round.live = { index, startedAt: performance.now(), fallMs: FALL_TIMES[turn] };
  byId("round-count").textContent = turn + 1;
  lane.dataset.state = "falling";
  lane.setAttribute("aria-label", `${index + 1}번 줄, 막대 떨어지는 중`);
  feedback.textContent = `${index + 1}번 줄!`;
  if (reducedMotion.matches) timer = window.setTimeout(() => resolve(null), round.live.fallMs);
  else animation = requestAnimationFrame(tick);
}

function tick(now) {
  const { index, startedAt, fallMs } = round.live;
  const progress = Math.max(0, (now - startedAt) / fallMs);
  if (progress >= 1) {
    resolve(null);
    return;
  }
  lanes[index].stick.style.setProperty("--fall", progress ** 2);
  animation = requestAnimationFrame(tick);
}

function pressLane(index) {
  if (screen !== "play" || !round.running) return;
  const now = performance.now();
  if (now < round.stunnedUntil) return;

  const active = round.live;
  if (active?.index === index) {
    const elapsed = now - active.startedAt;
    resolve(elapsed >= active.fallMs ? null : elapsed);
    return;
  }

  round.stunnedUntil = now + WRONG_TAP_MS;
  round.combo = 0;
  board.dataset.stunned = "true";
  feedback.textContent = "헛손질! 잠깐 기다려요.";
  window.clearTimeout(round.stunTimer);
  round.stunTimer = window.setTimeout(() => delete board.dataset.stunned, WRONG_TAP_MS);
}

function resolve(reaction) {
  window.clearTimeout(timer);
  cancelAnimationFrame(animation);
  const { index, fallMs } = round.live;
  round.live = null;

  const caught = reaction !== null;
  const fallen = caught ? (reaction / fallMs) ** 2 : 1;
  const pastHeadroom = Math.max(0, (fallen - HEADROOM) / (1 - HEADROOM));
  const grade = caught ? GRADES.find(({ limit }) => pastHeadroom <= limit) : MISS;
  const ms = caught ? Math.round(reaction) : null;
  round.records.push({ grade, ms });
  round.score += grade.points;
  round.combo = caught ? round.combo + 1 : 0;

  const { lane, stick } = lanes[index];
  lane.dataset.state = caught ? "caught" : "missed";
  lane.setAttribute("aria-label", `${index + 1}번 줄, ${grade.label}`);
  if (!reducedMotion.matches) stick.style.setProperty("--fall", fallen);
  byId("score").textContent = round.score;
  if (caught) {
    round.best = Math.min(round.best, ms);
    byId("best-time").textContent = seconds(round.best);
  }
  const combo = round.combo >= 2 ? ` · ${round.combo}연속` : "";
  feedback.textContent = caught ? `+${grade.points} ${grade.label} · ${seconds(ms)}${combo}` : grade.label;

  if (round.records.length < FALL_TIMES.length) {
    queueDrop();
    return;
  }

  round.running = false;
  track("round_completed", {
    roundId: round.id,
    item: selectedItem,
    points: round.records.map(({ grade }) => grade.points),
  });
  showBanner("게임 끝!");
  timer = window.setTimeout(showOffer, 1000);
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(2)}초`;
}

function showOffer() {
  byId("coupon-status").textContent = "";
  showScreen("offer");
  const unlockAt = performance.now() + 3000;
  const update = () => {
    const left = Math.max(0, Math.ceil((unlockAt - performance.now()) / 1000));
    viewResult.disabled = left > 0;
    viewResult.textContent = left ? `${left}초 후 결과 보기` : "결과 보기";
    if (left) offerTimer = window.setTimeout(update, 1000);
  };
  update();
}

function showResult() {
  window.clearTimeout(offerTimer);
  const item = items[selectedItem];
  const caught = round.records.filter(({ ms }) => ms !== null).length;
  byId("result-art").src = item.art;
  byId("result-item").textContent = item.name;
  byId("result-score").textContent = round.score;
  byId("result-copy").textContent = `막대 ${FALL_TIMES.length}개 중 ${caught}개를 잡았어요.`;
  byId("caught-count").textContent = `${caught} / ${FALL_TIMES.length}`;
  byId("records").replaceChildren(...round.records.map(({ grade, ms }, index) => {
    const record = document.createElement("li");
    record.textContent = `${index + 1}회 · ${grade.label} · +${grade.points}${ms === null ? "" : ` · ${seconds(ms)}`}`;
    return record;
  }));
  shareStatus.textContent = "";
  manualShare.hidden = true;
  showScreen("result");
}

byId("start-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (screen !== "intro") return;
  selectedItem = new FormData(event.currentTarget).get("item");
  const item = items[selectedItem];
  round = {
    id: canTrack ? crypto.randomUUID() : null,
    order: shuffledLanes(),
    records: [],
    score: 0,
    best: Infinity,
    combo: 0,
    live: null,
    running: false,
    stunnedUntil: 0,
    stunTimer: null,
  };
  byId("target-art").src = item.art;
  byId("target-name").textContent = item.name;
  byId("score").textContent = "0";
  byId("round-count").textContent = "1";
  byId("best-time").textContent = "–";
  board.style.setProperty("--item-color", item.color);
  delete board.dataset.stunned;
  lanes.forEach(({ lane, stick, image }, index) => {
    delete lane.dataset.state;
    lane.setAttribute("aria-label", `${index + 1}번 줄`);
    stick.style.setProperty("--fall", 0);
    image.src = item.art;
  });
  feedback.textContent = "곧 시작해요.";
  showScreen("play");
  beginCountdown(3);
});

document.addEventListener("keydown", (event) => {
  if (screen !== "play" || event.repeat || event.altKey || event.ctrlKey || event.metaKey || !/^[1-5]$/.test(event.key)) return;
  event.preventDefault();
  pressLane(Number(event.key) - 1);
});

byId("coupon-pending").addEventListener("click", () => {
  track("ad_clicked", { roundId: round.id, destinationConfigured: false });
  byId("coupon-status").textContent = "쿠폰 페이지를 준비 중이에요.";
});
byId("coupon-link").addEventListener("click", () => {
  track("ad_clicked", { roundId: round.id, destinationConfigured: true });
});
viewResult.addEventListener("click", showResult);
byId("replay").addEventListener("click", () => showScreen("intro"));

const request = new URLSearchParams(location.search);
const sharedResult = /^([a-z]+):(0|[1-9]\d{0,2})$/.exec(request.get("r") ?? "");
let referralRoundId = null;
if (request.get("via") === "share" && sharedResult && Object.hasOwn(items, sharedResult[1])) {
  const [, item, score] = sharedResult;
  let possibleScores = [0];
  for (const _ of FALL_TIMES) {
    possibleScores = [...new Set(possibleScores.flatMap((total) => [...GRADES, MISS].map(({ points }) => total + points)))];
  }
  if (possibleScores.includes(Number(score))) {
    byId("challenge").textContent = `친구의 기록 · ${items[item].name} ${score}점`;
    byId("challenge").hidden = false;
    const reference = request.get("ref");
    if (uuid.test(reference ?? "")) referralRoundId = reference;
  }
}
track("visit", { referralRoundId });

byId("share").addEventListener("click", async () => {
  const result = round;
  const message = `나는 오늘 ${items[selectedItem].name} 잡고 ${result.score}점!\n너는 퇴근하고 뭐로 회복할래?`;
  const payload = { title: document.title, text: message };
  if (location.protocol === "http:" || location.protocol === "https:") {
    const url = new URL(location.href);
    url.search = new URLSearchParams({ via: "share", r: `${selectedItem}:${result.score}` }).toString();
    url.hash = "";
    if (result.id) {
      url.searchParams.set("ref", result.id);
      track("share_link_created", { roundId: result.id });
    }
    payload.url = url.href;
  }

  if (navigator.share && payload.url) {
    try {
      await navigator.share(payload);
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }

  const copy = payload.url ? `${message}\n${payload.url}` : message;
  try {
    await navigator.clipboard.writeText(copy);
    if (screen === "result" && round === result) shareStatus.textContent = "공유 문구를 복사했어요.";
  } catch {
    if (screen !== "result" || round !== result) return;
    shareText.value = copy;
    manualShare.hidden = false;
    shareText.focus();
    shareText.select();
    shareStatus.textContent = "아래 문구를 복사해 공유할 수 있어요.";
  }
});
