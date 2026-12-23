const $ = id => document.getElementById(id);
const groups = ["jsonfile", "simple-json-db", "data-store", "node-persist"];
let lastPicture = "";

function sentence(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text[0].toUpperCase() + text.slice(1) + (text.endsWith(".") ? "" : ".");
}

function clock(value) {
  if (!value) return "—";
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function shiftDuration(startedAt, finishedAt) {
  const start = new Date(startedAt).getTime();
  const finish = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) return "0 h 00 min";
  const minutes = Math.floor((finish - start) / 60000);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

function makeBreaker() {
  const cell = document.createElement("article");
  cell.className = "breaker";
  const slot = document.createElement("div");
  slot.className = "slot";
  slot.setAttribute("aria-hidden", "true");
  const handle = document.createElement("span");
  handle.className = "handle";
  for (let line = 0; line < 3; line += 1) {
    handle.append(document.createElement("i"));
  }
  slot.append(handle);
  const plate = document.createElement("div");
  plate.className = "plate";
  const operation = document.createElement("div");
  operation.className = "operation";
  const state = document.createElement("div");
  state.className = "state";
  const lost = document.createElement("div");
  lost.className = "lost";
  const tags = document.createElement("div");
  tags.className = "tags";
  plate.append(operation, state, lost, tags);
  cell.append(slot, plate);
  return cell;
}

function makeRow(library) {
  const row = document.createElement("section");
  row.className = "library";
  row.dataset.library = library;
  const label = document.createElement("h2");
  label.className = "label";
  label.textContent = library;
  row.append(label);
  for (let index = 0; index < 4; index += 1) {
    const blank = document.createElement("article");
    blank.className = "breaker blank";
    blank.setAttribute("aria-hidden", "true");
    row.append(blank);
  }
  return row;
}

function renderTotals(data) {
  const totals = $("totals");
  totals.replaceChildren();
  const values = [
    [data.nightKills?.kills ?? 0, "Random kills tonight"],
    [data.merged ?? 0, "Fixes merged"],
    [data.refused ?? 0, "Fixes refused"],
    [data.crashes ?? 0, "Crashes survived"]
  ];
  for (const [value, labelText] of values) {
    const item = document.createElement("div");
    item.className = "total";
    const number = document.createElement("span");
    number.className = "total-value";
    number.textContent = Number(value).toLocaleString();
    const label = document.createElement("span");
    label.className = "total-label";
    label.textContent = labelText;
    item.append(number, label);
    totals.append(item);
  }
}

function render(data) {
  if (!data || data.waiting) {
    $("headline").textContent = "Waiting for the crew";
    $("summary").textContent = "The shift has not reported in yet.";
    return;
  }
  const breakers = Array.isArray(data.breakers) ? data.breakers : [];
  const tripped = Number(data.tripped ?? breakers.filter(item => Number(item.lost) > 0).length);
  const untested = Number(data.untested ?? breakers.filter(item => Number(item.kills) === 0).length);
  const count = breakers.length;
  if (tripped === 0 && untested === 0) {
    $("headline").textContent = `All ${count} breakers holding`;
  } else {
    $("headline").textContent = `${tripped} of ${count} breakers tripped`;
  }
  const now = data.now ?? { kills: 0, lost: 0 };
  const before = data.before ?? { kills: 0, lost: 0 };
  $("summary").textContent = `${now.lost} of ${now.kills} kills lost data. When the shift began: ${before.lost} of ${before.kills}.`;
  const ended = Boolean(data.finishedAt);
  const duration = shiftDuration(data.startedAt, data.finishedAt);
  $("shift").textContent = ended ? `Shift over ${duration}` : `On shift ${duration}`;
  $("switch").classList.toggle("off", ended);
  $("ends").textContent = data.endsAt ? `Ends ${clock(data.endsAt)}` : "";
  $("doing").textContent = sentence(data.nowDoing) || "Waiting for the next breaker.";
  const start = new Date(data.startedAt).getTime();
  const end = new Date(data.endsAt).getTime();
  const span = end - start;
  const elapsed = Date.now() - start;
  const progress = Number.isFinite(span) && span > 0 ? Math.max(0, Math.min(100, elapsed / span * 100)) : 0;
  $("progress").style.width = `${progress}%`;

  const grid = $("grid");
  if (!grid.children.length) {
    for (const library of groups) grid.append(makeRow(library));
  }
  for (const library of groups) {
    const row = grid.querySelector(`[data-library="${library}"]`);
    const items = breakers.filter(item => item.library === library);
    items.forEach((breaker, index) => {
      let cell = row.children[index + 1];
      if (!cell || cell.classList.contains("blank")) {
        cell = makeBreaker();
        if (row.children[index + 1]) row.replaceChild(cell, row.children[index + 1]);
        else row.append(cell);
      }
      const untestedBreaker = Number(breaker.kills) === 0;
      const isTripped = !untestedBreaker && Number(breaker.lost) > 0;
      cell.classList.toggle("tripped", isTripped);
      cell.classList.toggle("holding", !untestedBreaker && !isTripped);
      cell.classList.toggle("untested", untestedBreaker);
      let stateText = "Holding";
      if (untestedBreaker) stateText = "Not tested yet";
      else if (isTripped) stateText = "Tripped";
      cell.querySelector(".operation").textContent = breaker.operation;
      cell.querySelector(".state").textContent = stateText;
      cell.querySelector(".lost").textContent = `${breaker.lost} of ${breaker.kills} lost`;
      const tags = cell.querySelector(".tags");
      tags.replaceChildren();
      if (breaker.before?.lost && !breaker.lost) {
        const fixed = document.createElement("span");
        fixed.className = "tag fixed";
        fixed.textContent = "Fixed tonight";
        tags.append(fixed);
      }
      if (breaker.working) {
        const working = document.createElement("span");
        working.className = "tag working";
        working.textContent = "Crew working here";
        tags.append(working);
      }
      cell.setAttribute("aria-label", `${breaker.library} ${breaker.operation}: ${stateText}, ${breaker.lost} of ${breaker.kills} lost`);
    });
  }

  const events = $("events");
  const entries = Array.isArray(data.events) ? data.events : [];
  events.replaceChildren();
  for (const event of entries) {
    const item = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = clock(event.time);
    const text = document.createElement("span");
    text.textContent = event.text;
    item.append(time, text);
    events.append(item);
  }
  renderTotals(data);
}

async function poll() {
  try {
    const response = await fetch("/api/panel", { cache: "no-store" });
    if (!response.ok) throw new Error("Panel request failed");
    const data = await response.json();
    render(data);
    lastPicture = clock(Date.now());
    $("contact").textContent = "";
    document.title = "The breaker panel";
  } catch (error) {
    if (lastPicture) {
      const message = `Lost contact, showing last update from ${lastPicture}.`;
      $("contact").textContent = message;
      document.title = message;
    }
  }
}

const snapshot = $("snapshot");
if (snapshot) {
  render(JSON.parse(snapshot.textContent));
} else {
  await poll();
  setInterval(poll, 5000);
}

