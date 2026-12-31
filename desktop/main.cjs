const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");
const EXPORTS_DIR = path.join(ROOT_DIR, "storage", "exports");

let mainWindow = null;
let backendProcess = null;
let backendPort = null;

function findFreePort(preferred = 8765) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once("error", () => {
      const fallback = net.createServer();
      fallback.listen(0, "127.0.0.1", () => {
        const port = fallback.address().port;
        fallback.close(() => resolve(port));
      });
    });
    tester.once("listening", () => {
      tester.close(() => resolve(preferred));
    });
    tester.listen(preferred, "127.0.0.1");
  });
}

function getPythonExecutable() {
  const winVenv = path.join(BACKEND_DIR, ".venv", "Scripts", "python.exe");
  if (fs.existsSync(winVenv)) return winVenv;
  const nixVenv = path.join(BACKEND_DIR, ".venv", "bin", "python");
  if (fs.existsSync(nixVenv)) return nixVenv;
  return "python";
}

function startBackend(port) {
  const pythonExe = getPythonExecutable();
  const args = [
    "-m",
    "uvicorn",
    "app.main:app",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--log-level",
    "warning",
  ];

  backendProcess = spawn(pythonExe, args, {
    cwd: BACKEND_DIR,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PYTHONUNBUFFERED: "1",
    },
  });

  backendProcess.stderr.on("data", (chunk) => {
    console.error(`[backend] ${chunk.toString().trim()}`);
  });
  backendProcess.stdout.on("data", (chunk) => {
    console.log(`[backend] ${chunk.toString().trim()}`);
  });
  backendProcess.on("exit", (code) => {
    console.log(`[backend] exited with code ${code}`);
    backendProcess = null;
  });
}

function stopBackend() {
  if (!backendProcess || !backendProcess.pid) return;
  const pid = backendProcess.pid;
  backendProcess = null;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    } else {
      process.kill(pid, "SIGTERM");
    }
  } catch (err) {
    console.error("Failed to stop backend:", err);
  }
}

function waitForBackend(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else {
          retry();
        }
      });
      req.on("error", retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };

    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Timed out waiting for Content Clipper backend to start."));
        return;
      }
      setTimeout(check, 250);
    };

    check();
  });
}

function splashHtml(message) {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body { height: 100%; margin: 0; background: #09090b; color: #f4f4f5;
    font-family: "Segoe UI", system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
  .card { text-align: center; }
  .logo { width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 16px;
    background: linear-gradient(135deg, #7c3aed, #06b6d4); display: flex; align-items: center; justify-content: center;
    font-size: 26px; font-weight: 800; color: white; box-shadow: 0 12px 40px rgba(124,58,237,.35); }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { font-size: 13px; color: #a1a1aa; margin: 0; }
  .spinner { width: 22px; height: 22px; border: 2px solid #27272a; border-top-color: #8b5cf6;
    border-radius: 50%; animation: spin .75s linear infinite; margin: 20px auto 0; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
  <div class="card">
    <div class="logo">C</div>
    <h1>Content Clipper</h1>
    <p>${message}</p>
    <div class="spinner"></div>
  </div>
</body>
</html>`)}`;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    title: "Content Clipper",
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: "#09090b",
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(splashHtml("Starting local AI engine..."));

  // Open external links in default browser instead of inside app window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${backendPort}`)) {
      return { action: "allow" };
    }
    shell.openExternal(url);
    return { action: "deny" };
  });

  try {
    backendPort = await findFreePort(8765);
    startBackend(backendPort);
    await waitForBackend(backendPort);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://127.0.0.1:${backendPort}`);
    }
  } catch (err) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(splashHtml(`Startup failed: ${err.message}`));
    }
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// IPC handlers for native desktop integration
ipcMain.handle("desktop:open-exports-folder", async () => {
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  await shell.openPath(EXPORTS_DIR);
  return EXPORTS_DIR;
});

ipcMain.handle("desktop:reveal-file", async (_event, filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return true;
  }
  return false;
});

// Single-instance desktop app lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("before-quit", () => {
    stopBackend();
  });

  app.on("window-all-closed", () => {
    stopBackend();
    if (process.platform !== "darwin") app.quit();
  });
}
