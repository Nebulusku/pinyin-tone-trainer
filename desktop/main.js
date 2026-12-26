/* Mac shell: serves the bundled web app from app://easychinese/ so storage, login and sync behave as on the website. */
const { app, BrowserWindow, Menu, ipcMain, net, protocol, session, systemPreferences } = require("electron");
const path = require("path");
const { pathToFileURL } = require("url");

const CALLBACK = "easychinese://login-callback";

const ORIGIN = "app://easychinese";
const WEB = path.join(__dirname, "web");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

function serve(request) {
  const url = new URL(request.url);
  const file = path.join(WEB, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
  if (url.host !== "easychinese") return new Response(null, { status: 404 });
  if (!file.startsWith(WEB + path.sep)) return new Response(null, { status: 403 });
  return net.fetch(pathToFileURL(file).toString(), { headers: request.headers }).catch(() => new Response(null, { status: 404 }));
}

/* Only this app's own page may use the microphone; every other permission is refused. */
function setupPermissions() {
  const own = url => String(url || "").startsWith(ORIGIN);
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) =>
    permission === "media" && details.mediaType !== "video" && own(origin));
  session.defaultSession.setPermissionRequestHandler(async (wc, permission, done, details) => {
    const audioOnly = permission === "media" && !(details.mediaTypes || []).includes("video");
    if (!audioOnly || !own(details.requestingUrl)) return done(false);
    done(await systemPreferences.askForMediaAccess("microphone"));
  });
}

/* GitHub sign-in: opens Supabase's GitHub login in its own window (no shared cookies) and
   returns the callback URL, which carries the session tokens in its #fragment. */
function githubSignIn(event, rawUrl) {
  const target = new URL(rawUrl);
  if (target.protocol !== "https:" || !target.hostname.endsWith(".supabase.co") || target.pathname !== "/auth/v1/authorize") {
    throw new Error("unexpected sign-in address");
  }
  return new Promise((resolve, reject) => {
    const parent = BrowserWindow.fromWebContents(event.sender);
    const win = new BrowserWindow({
      parent, modal: true, width: 480, height: 720, title: "Sign in with GitHub",
      webPreferences: { partition: "github-login", contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let done = false;
    const finish = (url, err) => {
      if (done) return;
      done = true;
      if (!win.isDestroyed()) win.close();
      err ? reject(err) : resolve({ url });
    };
    const catchCallback = (e, url) => {
      if (String(url).startsWith(CALLBACK)) { e.preventDefault(); finish(url); }
    };
    win.webContents.on("will-redirect", catchCallback);
    win.webContents.on("will-navigate", catchCallback);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.on("closed", () => finish(null, new Error("cancelled")));
    win.loadURL(target.toString());
  });
}

function openWindow() {
  const win = new BrowserWindow({
    width: 960, height: 860, minWidth: 380, minHeight: 500,
    title: "Easy Chinese", backgroundColor: "#fffdf6",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(ORIGIN + "/")) e.preventDefault(); });
  win.loadURL(ORIGIN + "/");
}

app.whenReady().then(() => {
  protocol.handle("app", serve);
  ipcMain.handle("github-sign-in", githubSignIn);
  setupPermissions();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
  ]));
  openWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) openWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
