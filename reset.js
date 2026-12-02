import { supabase, verifyRecoveryCode, endSession } from "./supabaseClient.js?v=19";

const $ = (id) => document.getElementById(id);
const STEPS = ["email-form", "code-form", "password-form"];
const show = (step) => {
  for (const id of STEPS) $(id).hidden = id !== step;
};
const setStatus = (text, kind = "") => {
  $("status").textContent = text;
  $("status").className = `status ${kind}`;
};

// Supabase Auth refuses a second email to the same address within this window.
const RESEND_WAIT_S = 60;
const SENT_MESSAGE = "If that email has an account, we sent a code.";

let email = "";
let cooldownTimer = null;

function describe(error) {
  if (error.code === "over_request_rate_limit") return "Too many attempts. Wait a few minutes and try again.";
  return error.message;
}

function startCooldown() {
  clearInterval(cooldownTimer);
  let left = RESEND_WAIT_S;
  const tick = () => {
    $("resend").disabled = left > 0;
    $("resend").textContent = left > 0 ? `Resend code (${left}s)` : "Resend code";
    if (left-- <= 0) clearInterval(cooldownTimer);
  };
  tick();
  cooldownTimer = setInterval(tick, 1000);
}

function stopCooldown() {
  clearInterval(cooldownTimer);
  $("resend").disabled = false;
  $("resend").textContent = "Resend code";
}

// Auth answers the same way whether or not the address has an account.
async function sendCode() {
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (!error) startCooldown();
  return error;
}

function startEmailStep() {
  stopCooldown();
  $("sub").textContent = "Forgot your password? We'll email you a code.";
  show("email-form");
  $("email").focus();
}

$("email-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const value = $("email").value.trim();
  if (value.toLowerCase().endsWith("@guest.massanutten.invalid")) {
    return setStatus("Not activated yet? Use the link in your invitation email.", "error");
  }
  $("send-code").disabled = true;
  setStatus("");
  email = value;
  const error = await sendCode();
  $("send-code").disabled = false;
  if (error) return setStatus(describe(error), "error");
  $("sub").textContent = "Enter the code we emailed you.";
  show("code-form");
  setStatus(SENT_MESSAGE, "ok");
  $("code").focus();
});

$("resend").addEventListener("click", async () => {
  $("resend").disabled = true;
  setStatus("");
  const error = await sendCode();
  if (error) {
    stopCooldown();
    return setStatus(describe(error), "error");
  }
  setStatus(SENT_MESSAGE, "ok");
});

$("change-email").addEventListener("click", () => {
  $("code").value = "";
  setStatus("");
  startEmailStep();
});

$("code-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("verify-code").disabled = true;
  setStatus("");
  const { error } = await verifyRecoveryCode(email, $("code").value.trim());
  $("verify-code").disabled = false;
  if (error) {
    const limited = error.code === "over_request_rate_limit";
    return setStatus(limited ? describe(error) : "That code is wrong or expired.", "error");
  }
  stopCooldown();
  $("code").value = "";
  $("sub").textContent = "Choose a new password.";
  show("password-form");
  $("new-password").focus();
});

$("password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = $("new-password").value;
  if (password !== $("confirm-password").value) {
    return setStatus("The passwords don't match.", "error");
  }
  $("save-password").disabled = true;
  setStatus("");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    $("save-password").disabled = false;
    return setStatus(describe(error), "error");
  }
  await supabase.auth.signOut({ scope: "others" });
  window.location.replace("./");
});

async function init() {
  const { data } = await supabase.auth.getSession();
  if (data.session) await endSession();
  startEmailStep();
}

init();
