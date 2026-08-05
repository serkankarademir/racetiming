import { app, BrowserWindow, Menu } from 'electron';
import { fork } from 'child_process';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow = null;
let serverProcess = null;

const PORT = process.env.PORT || 3000;
const SERVER_URL = `http://localhost:${PORT}`;

function startServer() {
    return new Promise((resolve) => {
        const serverScript = path.join(__dirname, 'server.js');
        
        serverProcess = fork(serverScript, [], {
            env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' }
        });

        serverProcess.on('error', (err) => {
            console.error('Server process error:', err);
        });

        // Poll server until ready
        const checkServer = () => {
            http.get(SERVER_URL, (res) => {
                resolve();
            }).on('error', () => {
                setTimeout(checkServer, 300);
            });
        };

        checkServer();
    });
}

async function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1366,
        height: 800,
        minWidth: 1024,
        minHeight: 600,
        title: 'Yarış Projesi - Bisiklet Zamanlama & Klasman',
        icon: path.join(__dirname, 'static', 'favicon.ico'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    mainWindow.maximize();
    Menu.setApplicationMenu(null); // Clean window without default menu bar
    await mainWindow.loadURL(SERVER_URL);

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

app.whenReady().then(async () => {
    await startServer();
    await createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (serverProcess) {
        serverProcess.kill();
    }
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

app.on('will-quit', () => {
    if (serverProcess) {
        serverProcess.kill();
    }
});
