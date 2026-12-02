// Shared roster identity helpers: shape badges, profile pictures, and the header gear.

// Identity badges. Only people who RSVPed yes (signed in/set a password, not declined, not maybe)
// get one. Ranked oldest-first by first_signed_in_at (order of RSVPing yes): rank 0 = triangle +
// Maize & Blue, rank 1 = square + Scarlet/Gray/White, rank 2 = pentagon + Maize & Blue ...
// shape = 3 + rank % 7 (triangle to nonagon), color = rank % 2. Existing ranks never change
// unless someone switches to maybe/no.
const SHAPE_NAMES = ["Triangle", "Square", "Pentagon", "Hexagon", "Heptagon", "Octagon", "Nonagon"];
const SVG_NS = "http://www.w3.org/2000/svg";

export const isYes = (p) => Boolean(p.first_signed_in_at && !p.declined_at && !p.maybe_at);

// display_name -> { rank, id }
export function computeIdentities(people) {
  const yes = people
    .filter(isYes)
    .sort((a, b) => new Date(a.first_signed_in_at) - new Date(b.first_signed_in_at));
  return new Map(yes.map((p, rank) => [p.display_name, { rank, id: p.id }]));
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

export function shapeBadge(identities, name) {
  const id = identities.get(name);
  if (!id) {
    return Object.assign(document.createElement("span"), { className: "shape-none", textContent: "-", title: "No RSVP yes yet" });
  }
  const sides = 3 + (id.rank % 7);
  const maizeBlue = id.rank % 2 === 0;
  const points = Array.from({ length: sides }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides; // first vertex points up
    return `${(12 + 9.5 * Math.cos(a)).toFixed(2)},${(12 + 9.5 * Math.sin(a)).toFixed(2)}`;
  }).join(" ");
  const svg = svgEl("svg", { viewBox: "0 0 24 24", class: "shape", role: "img" });
  svg.setAttribute("aria-label", `${SHAPE_NAMES[sides - 3]}, ${maizeBlue ? "maize and blue" : "scarlet, gray and white"}`);
  if (maizeBlue) {
    svg.append(svgEl("polygon", { points, fill: "#FFCB05", stroke: "#00274C", "stroke-width": 2.4, "stroke-linejoin": "round" }));
  } else {
    // gray outline, scarlet fill, white inner stroke
    svg.append(svgEl("polygon", { points, fill: "#BB0000", stroke: "#8a8d8f", "stroke-width": 3.4, "stroke-linejoin": "round" }));
    svg.append(svgEl("polygon", { points, fill: "#BB0000", stroke: "#ffffff", "stroke-width": 1.2, "stroke-linejoin": "round" }));
  }
  const title = svgEl("title", {});
  title.textContent = svg.getAttribute("aria-label");
  svg.append(title);
  return svg;
}

// A yes RSVP's uploaded picture replaces their shape. avatars: person id -> data URL.
export function badge(identities, avatars, name) {
  const id = identities.get(name);
  const src = id && avatars.get(id.id);
  if (!src) return shapeBadge(identities, name);
  return Object.assign(document.createElement("img"), { className: "shape avatar", src, alt: name });
}

// avatars come from list_avatars(); only data:image URLs (checked again by the database).
export function avatarMap(rows) {
  return new Map(
    (rows || [])
      .filter((r) => typeof r.avatar === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(r.avatar))
      .map((r) => [r.person_id, r.avatar])
  );
}

const GEAR_ROWS = [
  ".....XXX.....",
  "..X..XXX..X..",
  ".XXXXXXXXXXX.",
  "..XXXXXXXXX..",
  "..XXX...XXX..",
  "XXXX.....XXXX",
  "XXXX.....XXXX",
  "XXXX.....XXXX",
  "..XXX...XXX..",
  "..XXXXXXXXX..",
  ".XXXXXXXXXXX.",
  "..X..XXX..X..",
  ".....XXX.....",
];
const GEAR_ART = GEAR_ROWS.map((row) => row.replace(/X/g, "##").replace(/\./g, "  ")).join("\n");

export function gearIcon() {
  const wrap = Object.assign(document.createElement("span"), { className: "gear" });
  wrap.setAttribute("aria-hidden", "true");
  wrap.append(Object.assign(document.createElement("pre"), { textContent: GEAR_ART }));
  return wrap;
}
