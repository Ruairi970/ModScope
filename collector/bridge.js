const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("tool", {
  call: (op, arg) => ipcRenderer.invoke("tool", op, arg),
  progress: (f) => ipcRenderer.on("progress", (_, x) => f(x)),
});
