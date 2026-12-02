import { supabase, sessionExpired, endSession, noAuthAnswer } from "../supabaseClient.js?v=22";
import { computeIdentities, badge, gearIcon } from "../identity.js?v=22";

const $ = (id) => document.getElementById(id);
const toLogin = () => window.location.replace("../login.html");

const AVATAR_PX = 160;
const PHONE_RE = /^[0-9 +().-]*$/;

let me = null; // my_details() row
let identities = new Map();
let avatar = null; // saved picture
let pendingAvatar; // undefined = unchanged, null = remove, string = new picture

function setStatus(message, kind) {
  const node = $("status");
  node.textContent = message;
  node.className = kind ? "status " + kind : "status";
}

function accountLabel(user) {
  return user.email.endsWith("@guest.massanutten.invalid")
    ? user.email.split("@")[0]
    : user.email;
}

// Auth gate. Stay hidden until the server confirms this session, same as the home page.
async function guard() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return toLogin();
  if (sessionExpired()) {
    await endSession();
    return toLogin();
  }
  const { data: userData, error } = await supabase.auth.getUser();
  if (noAuthAnswer(error)) return;
  if (error || !userData.user) {
    await endSession();
    return toLogin();
  }
  await render(userData.user);
}

let rendered = false;

// my_details() returns only the signed-in user's own roster row.
async function render(user) {
  if (rendered) {
    $("app").hidden = false;
    return;
  }
  rendered = true;
  const [details, people] = await Promise.all([
    supabase.rpc("my_details"),
    supabase.from("people").select("id,display_name,first_signed_in_at,declined_at,maybe_at"),
  ]);
  me = !details.error && details.data?.[0] ? details.data[0] : null;
  identities = people.error ? new Map() : computeIdentities(people.data);
  $("who-name").textContent = me?.display_name || accountLabel(user);
  $("who").append(gearIcon());
  if (me) {
    showRsvp(rsvpOf(people.data?.find((p) => p.id === me.person_id)));
    $("rsvp").hidden = false;
    fillForm();
    await loadDrivers();
    await loadLiquor();
  } else {
    for (const node of $("profile-form").elements) node.disabled = true;
  }
  $("app").hidden = false;
  if (details.error) return setStatus(details.error.message, "error");
  if (!me) setStatus("This account has no roster entry, so there is no profile to edit.", "error");
}

// A yes needs first_signed_in_at, which mark_first_sign_in() sets, same as accepting on the invite page.
const RSVP_RPC = { yes: "accept_invite", maybe: "maybe_invite", no: "decline_invite" };

// null when unanswered, or when RLS hides a yes_only row that is not a yes.
function rsvpOf(person) {
  if (!person) return null;
  if (person.declined_at) return "no";
  if (person.maybe_at) return "maybe";
  return person.first_signed_in_at ? "yes" : null;
}

function showRsvp(state) {
  for (const button of document.querySelectorAll("[data-rsvp]")) {
    const on = button.dataset.rsvp === state;
    button.setAttribute("aria-pressed", String(on));
    button.classList.toggle("ghost", !on);
  }
}

$("rsvp").addEventListener("click", async (e) => {
  const choice = e.target.closest("[data-rsvp]")?.dataset.rsvp;
  if (!choice || !me) return;
  const buttons = document.querySelectorAll("[data-rsvp]");
  for (const button of buttons) button.disabled = true;
  setStatus("");
  let { error } = await supabase.rpc(RSVP_RPC[choice]);
  if (!error && choice === "yes") ({ error } = await supabase.rpc("mark_first_sign_in"));
  for (const button of buttons) button.disabled = false;
  if (error) return setStatus(error.message, "error");
  showRsvp(choice);
  setStatus("RSVP updated.", "ok");
  const { data } = await supabase.from("people").select("id,display_name,first_signed_in_at,declined_at,maybe_at");
  if (data) {
    identities = computeIdentities(data);
    showPicture();
  }
  $("drivers").hidden = true;
  await loadDrivers();
});

function fillForm() {
  avatar = me.avatar || null;
  $("phone").value = me.phone || "";
  const options = [...$("pronouns").options].map((o) => o.value);
  const pronouns = me.pronouns || "";
  const preset = options.includes(pronouns) && pronouns !== "custom";
  $("pronouns").value = preset ? pronouns : "custom";
  $("custom-pronouns").value = preset ? "" : pronouns;
  $("custom-pronouns").hidden = preset;
  showPicture();
}

function showPicture() {
  const src = pendingAvatar === undefined ? avatar : pendingAvatar;
  const avatars = src ? new Map([[me.person_id, src]]) : new Map();
  // Same badge as the roster. Before an RSVP yes there is no shape, but a chosen picture still previews.
  const ids = identities.has(me.display_name) ? identities : new Map([[me.display_name, { rank: 0, id: me.person_id }]]);
  const node = src || identities.has(me.display_name)
    ? badge(ids, avatars, me.display_name)
    : Object.assign(document.createElement("span"), { className: "shape-none", textContent: "-" });
  $("pic-preview").replaceChildren(node);
  $("remove-picture").hidden = !src;
}

// Center-crop to a small square JPEG so the stored data URL stays around 10 KB.
async function toAvatar(file) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#071428";
  ctx.fillRect(0, 0, AVATAR_PX, AVATAR_PX);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

$("picture").addEventListener("change", async () => {
  const file = $("picture").files[0];
  if (!file) return;
  setStatus("");
  try {
    pendingAvatar = await toAvatar(file);
    showPicture();
  } catch {
    setStatus("That file could not be read as an image.", "error");
  }
  $("picture").value = "";
});

$("remove-picture").addEventListener("click", () => {
  pendingAvatar = null;
  showPicture();
});

$("pronouns").addEventListener("change", () => {
  const custom = $("pronouns").value === "custom";
  $("custom-pronouns").hidden = !custom;
  if (custom) $("custom-pronouns").focus();
});

const cleanText = (text) => text.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim();

$("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const phone = $("phone").value.trim();
  if (!PHONE_RE.test(phone)) {
    return setStatus("Phone numbers can only use digits, spaces, and + ( ) - .", "error");
  }
  const pronouns = $("pronouns").value === "custom" ? cleanText($("custom-pronouns").value) : $("pronouns").value;
  $("save-profile").disabled = true;
  setStatus("");
  const { error } = await supabase.rpc("update_my_details", { p_phone: phone, p_pronouns: pronouns });
  if (!error && pendingAvatar !== undefined) {
    const { error: picError } = await supabase.rpc("set_my_avatar", { p_avatar: pendingAvatar });
    if (picError) {
      $("save-profile").disabled = false;
      return setStatus(picError.message, "error");
    }
    avatar = pendingAvatar;
    pendingAvatar = undefined;
  }
  $("save-profile").disabled = false;
  if (error) return setStatus(error.message, "error");
  showPicture();
  setStatus("Profile saved.", "ok");
});

// Only the signed-in person's target. Empty until the draw is published. Failures stay blank.
async function loadLiquor() {
  const { data, error } = await supabase.rpc("my_secret_liquor");
  if (error || typeof data !== "string" || data.length === 0) return;
  $("liquor-name").textContent = data;
  $("liquor").hidden = false;
}

// The RPC errors unless the signed-in roster row is allowed. Failures stay blank.
async function loadDrivers() {
  const { data, error } = await supabase.rpc("list_potential_drivers");
  if (error || !Array.isArray(data)) return;
  const body = $("drivers-body");
  body.replaceChildren();
  if (data.length === 0) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.className = "empty";
    td.textContent = "None yet.";
    tr.append(td);
    body.append(tr);
  } else {
    for (const row of data) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.textContent = typeof row.driver_name === "string" ? row.driver_name : "";
      tr.append(td);
      body.append(tr);
    }
  }
  $("drivers").hidden = false;
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT" || !session) setTimeout(() => { $("app").hidden = true; toLogin(); }, 0);
});

window.addEventListener("pageshow", (e) => {
  if (e.persisted) {
    $("app").hidden = true;
    guard();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") guard();
});

guard();
