import { supabase, sessionExpired, endSession, noAuthAnswer } from "../supabaseClient.js?v=21";
import { computeIdentities, badge, avatarMap } from "../identity.js?v=21";

const $ = (id) => document.getElementById(id);
const toLogin = () => window.location.replace("../login.html");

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
  await render();
}

let rendered = false;

// get_person_profile returns a row only for active yes RSVPs, and a phone only when the viewer is one too.
async function render() {
  if (rendered) {
    $("app").hidden = false;
    return;
  }
  rendered = true;
  const personId = Number(new URLSearchParams(window.location.search).get("id"));
  const valid = Number.isSafeInteger(personId) && personId > 0;
  const [profile, people] = valid
    ? await Promise.all([
        supabase.rpc("get_person_profile", { p_person_id: personId }),
        supabase.from("people").select("id,display_name,first_signed_in_at,declined_at,maybe_at"),
      ])
    : [{ data: [] }, { data: [] }];
  const row = !profile.error && profile.data?.[0];
  if (!row) {
    $("unavailable").hidden = false;
    $("app").hidden = false;
    return;
  }

  const identities = people.error ? new Map() : computeIdentities(people.data);
  const avatars = avatarMap([{ person_id: personId, avatar: row.avatar }]);
  $("badge").replaceChildren(badge(identities, avatars, row.display_name));
  $("name").textContent = row.display_name;
  document.title = `${row.display_name} | Massanutten New Year's`;
  if (row.pronouns) {
    $("pronouns").textContent = row.pronouns;
    $("pronouns").hidden = false;
  }
  if (row.phone) {
    $("phone").textContent = row.phone;
    $("phone").href = `tel:${row.phone.replace(/[^0-9+]/g, "")}`;
    $("phone-row").hidden = false;
  }
  $("profile").hidden = false;
  $("app").hidden = false;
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
