const { ipcRenderer, contextBridge, webUtils } = require("electron");
contextBridge.exposeInMainWorld("api", {
  call: (op, arg) => ipcRenderer.invoke("call", op, arg),
  progress: (fn) => ipcRenderer.on("progress", (_, x) => fn(x)),
  path: (f) => webUtils.getPathForFile(f),
});
