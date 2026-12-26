/* Cloud login + progress sync via Supabase (REST, no SDK). Active only when supabase-config.js defines SUPABASE.
   Progress lives in one row per user (table `progress`, protected by row-level security).
   Every sync pulls, merges (see mergeState in app.js), then pushes — so two devices never overwrite each other. */
const Sync = (() => {
  const KEY = "ptt-sb-session";
  const cfg = () => window.SUPABASE;
  let session = null, timer = null, busy = false, again = false;
  try { session = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}

  const setStatus = t => { const el = document.getElementById("syncStatus"); if (el) el.textContent = t; };
  /* In the iPhone app the session is also kept in the Keychain, which WebKit does not clear. Elsewhere it is only the page copy. */
  const native = () => !!(window.Capacitor && Capacitor.isNativePlatform());
  /* Calls one of the app's own native plugins (KeychainStore, GitHubSignIn) through the bridge. */
  const nativeCall = (plugin, method, options) => Capacitor.nativePromise(plugin, method, options);
  function keep(s) {
    session = s;
    try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch (e) {}
    if (native()) (s ? nativeCall("KeychainStore", "set", { key: KEY, value: JSON.stringify(s) }) : nativeCall("KeychainStore", "remove", { key: KEY })).catch(e => console.error("Keychain:", e));
  }
  /* Runs before the sign-in check: brings the session back from the Keychain if the page copy is gone. */
  async function restore() {
    if (session || !native()) return;
    try {
      const r = await nativeCall("KeychainStore", "get", { key: KEY });
      if (r && r.value) { session = JSON.parse(r.value); try { localStorage.setItem(KEY, r.value); } catch (e) {} }
    } catch (e) { console.error("Keychain restore failed:", e); }
  }
  const headers = extra => Object.assign({ apikey: cfg().anonKey, "Content-Type": "application/json" }, extra);

  /* GitHub sign-in (iPhone and Mac apps). The native sheet or the Mac sign-in window returns Supabase's tokens in the callback URL. */
  const desktop = () => !!(window.desktopAuth && window.desktopAuth.githubSignIn);
  const REDIRECT = () => (desktop() ? "easychinese://login-callback" : "ch.easychinese.app://login-callback");
  async function signInWithGitHub() {
    const url = `${cfg().url}/auth/v1/authorize?provider=github&redirect_to=${encodeURIComponent(REDIRECT())}`;
    const back = desktop() ? await window.desktopAuth.githubSignIn(url) : await nativeCall("GitHubSignIn", "signIn", { url });
    const hash = new URLSearchParams(String(back.url).split("#")[1] || "");
    if (hash.get("error_description")) throw new Error(hash.get("error_description"));
    const access = hash.get("access_token");
    if (!access) throw new Error("GitHub sign-in did not return a session");
    const r = await fetch(`${cfg().url}/auth/v1/user`, { headers: headers({ Authorization: `Bearer ${access}` }) });
    if (!r.ok) throw new Error("could not confirm the GitHub account");
    const u = await r.json();
    keep({ access_token: access, refresh_token: hash.get("refresh_token"), expires_at: Math.floor(Date.now() / 1000) + Number(hash.get("expires_in") || 3600), user: { id: u.id, email: u.email } });
    return session;
  }

  async function authCall(grant, body) {
    const r = await fetch(`${cfg().url}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.msg || j.message || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + j.expires_in, user: { id: j.user.id, email: j.user.email } };
  }

  async function signIn(email, password) {
    keep(await authCall("password", { email: email.trim(), password }));
    return session;
  }

  async function token() {
    if (session.expires_at - 60 < Date.now() / 1000) {
      try { keep(await authCall("refresh_token", { refresh_token: session.refresh_token })); }
      catch (e) { if (e.status === 400 || e.status === 401) { keep(null); location.reload(); } throw e; }
    }
    return session.access_token;
  }

  async function rest(path, opts = {}) {
    const r = await fetch(`${cfg().url}/rest/v1/${path}`, Object.assign({}, opts, { headers: headers(Object.assign({ Authorization: `Bearer ${await token()}` }, opts.headers)) }));
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(`${r.status} ${j.code || ""} ${j.message || j.msg || ""}`.trim());
    }
    const text = await r.text(); // an upsert that updates an existing row answers 200 with an empty body
    return text ? JSON.parse(text) : null;
  }

  async function run() {
    if (!session || !navigator.onLine) { setStatus(session ? "offline — will sync later" : ""); return; }
    if (busy) { again = true; return; }
    busy = true;
    try {
      setStatus("syncing…");
      const rows = await rest(`progress?select=data&user_id=eq.${session.user.id}`);
      if (rows && rows[0]) mergeState(rows[0].data);
      await rest("progress", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ user_id: session.user.id, data: exportState(), updated_at: new Date().toISOString() }),
      });
      setStatus(`synced ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
    } catch (e) {
      console.error("Sync failed:", e);
      setStatus(`sync failed (${String(e.message || e).slice(0, 90)})`);
    }
    busy = false;
    if (again) { again = false; schedule(); }
  }

  function schedule() { if (!session) return; clearTimeout(timer); timer = setTimeout(run, 2500); }

  async function signOut() {
    if (session) fetch(`${cfg().url}/auth/v1/logout`, { method: "POST", headers: headers({ Authorization: `Bearer ${session.access_token}` }) }).catch(() => {});
    keep(null);
    location.reload();
  }

  function start() {
    run();
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", () => (document.hidden ? run() : schedule()));
  }

  return { enabled: () => !!cfg(), signedIn: () => !!session, signIn, signOut, start, schedule, restore, signInWithGitHub, githubAvailable: () => native() || desktop() };
})();
