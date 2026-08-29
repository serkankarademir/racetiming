import { app, BrowserWindow, Menu, dialog } from 'electron';
import { fork } from 'child_process';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let serverProcess = null;
let isQuitting = false;

const PORT = Number(process.env.PORT) || 3000;
const SERVER_URL = `http://127.0.0.1:${PORT}`;

// Enforce single instance lock
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });
}

function stopServer() {
    if (serverProcess && !serverProcess.killed) {
        try {
            serverProcess.kill('SIGTERM');
            // Force kill fallback after 2s if still running
            setTimeout(() => {
                try {
                    if (serverProcess && !serverProcess.killed) {
                        serverProcess.kill('SIGKILL');
                    }
                } catch {
                    // Ignore error on forced kill
                }
            }, 2000);
        } catch (err) {
            console.error('Error stopping server process:', err);
        }
        serverProcess = null;
    }
}

function startServer() {
    return new Promise((resolve, reject) => {
        const serverScript = path.join(__dirname, 'server.js');

        if (!fs.existsSync(serverScript)) {
            return reject(new Error(`Server script not found at: ${serverScript}`));
        }

        let isResolved = false;
        let exitError = null;

        serverProcess = fork(serverScript, [], {
            env: {
                ...process.env,
                PORT: String(PORT),
                HOST: '127.0.0.1',
                NODE_ENV: 'production'
            },
            stdio: ['ignore', 'inherit', 'inherit', 'ipc']
        });

        serverProcess.on('error', (err) => {
            console.error('Server process encountered an error:', err);
            if (!isResolved) {
                isResolved = true;
                reject(new Error(`Server process error: ${err.message}`));
            }
        });

        serverProcess.on('exit', (code, signal) => {
            if (!isResolved) {
                isResolved = true;
                const reason = signal ? `signal ${signal}` : `exit code ${code}`;
                reject(new Error(`Express server terminated unexpectedly with ${reason}`));
            }
        });

        const startTime = Date.now();
        const MAX_TIMEOUT_MS = 30000; // 30 seconds max timeout
        const RETRY_INTERVAL_MS = 300;

        const checkServer = () => {
            if (isResolved || isQuitting) return;

            if (Date.now() - startTime > MAX_TIMEOUT_MS) {
                isResolved = true;
                stopServer();
                return reject(new Error(`Express server startup timed out after ${MAX_TIMEOUT_MS / 1000}s. Check for port conflicts on port ${PORT}.`));
            }

            const req = http.get(SERVER_URL, (res) => {
                if (!isResolved) {
                    isResolved = true;
                    resolve();
                }
            });

            req.on('error', () => {
                if (!isResolved && !isQuitting) {
                    setTimeout(checkServer, RETRY_INTERVAL_MS);
                }
            });

            req.setTimeout(1500, () => {
                req.destroy();
            });
        };

        checkServer();
    });
}

async function createWindow() {
    const iconPath = path.join(__dirname, 'static', 'favicon.ico');
    const windowConfig = {
        width: 1366,
        height: 800,
        minWidth: 1024,
        minHeight: 600,
        title: 'Yarış Projesi - Bisiklet Zamanlama & Klasman',
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    };

    if (fs.existsSync(iconPath)) {
        windowConfig.icon = iconPath;
    }

    mainWindow = new BrowserWindow(windowConfig);
    mainWindow.maximize();
    Menu.setApplicationMenu(null); // Clean window without default menu bar

    try {
        await mainWindow.loadURL(SERVER_URL);
    } catch (err) {
        console.error('Failed to load application URL:', err);
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

app.whenReady().then(async () => {
    try {
        await startServer();
        await createWindow();
    } catch (err) {
        console.error('Application initialization failed:', err);
        dialog.showErrorBox(
            'Sunucu Başlatma Hatası',
            `Uygulama arka plan sunucusu başlatılamadı:\n\n${err.message}\n\nLütfen port ${PORT}'nin başka bir program tarafından kullanılmadığından emin olun.`
        );
        stopServer();
        app.quit();
        return;
    }

    app.on('activate', async () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            await createWindow();
        }
    });
}).catch((err) => {
    console.error('Electron whenReady caught error:', err);
});

app.on('window-all-closed', () => {
    isQuitting = true;
    stopServer();
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('before-quit', () => {
    isQuitting = true;
    stopServer();
});

app.on('will-quit', () => {
    isQuitting = true;
    stopServer();
});

process.on('SIGINT', () => {
    isQuitting = true;
    stopServer();
    process.exit(0);
});

process.on('SIGTERM', () => {
    isQuitting = true;
    stopServer();
    process.exit(0);
});
