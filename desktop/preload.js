/* Exposes one narrow call to the web page: start GitHub sign-in. Nothing else from Electron reaches the page. */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopAuth", {
  githubSignIn: url => ipcRenderer.invoke("github-sign-in", String(url)),
});
