const API_BASE = "http://localhost:3000";

function $(id) {
  return document.getElementById(id);
}

function setActiveNav(page) {
  const link = document.querySelector(`a[data-page="${page}"]`);
  if (link) link.classList.add("active");
}

function getUserId() {
  return localStorage.getItem("userId");
}

function requireLogin() {
  const uid = getUserId();
  if (!uid) window.location.href = "login.html";
  return uid;
}

function logout() {
  localStorage.removeItem("userId");
  window.location.href = "login.html";
}

async function api(path, method = "GET", body = null) {
  const opts = { method, headers: { "Content-Type": "application/json" } };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(API_BASE + path, opts);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const msg = data.message || "Request failed";
    throw new Error(msg);
  }
  return data;
}
