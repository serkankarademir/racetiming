import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import multer from 'multer';
import * as XLSX from 'xlsx';
import AdmZip from 'adm-zip';
import { generateStartListPDF, generateResultsPDF, generateDynamicPDF, generateDynamicExcel, generatePodiumPDF, generateUnicodeTestPDF, setAttachmentHeader, formatResultForExport } from './pdfExport.js';

const CATEGORY_PALETTE = [
    '#2563eb', // Royal Blue
    '#16a34a', // Emerald Green
    '#ea580c', // Vivid Orange
    '#9333ea', // Purple
    '#0891b2', // Teal / Cyan
    '#e11d48', // Rose Red
    '#d97706', // Amber Gold
    '#4f46e5', // Indigo
    '#059669', // Mint / Jade
    '#c026d3', // Fuchsia / Magenta
    '#0284c7', // Sky Blue
    '#dc2626', // Crimson Red
    '#65a30d', // Lime
    '#7c3aed', // Deep Violet
    '#0d9488', // Dark Teal
    '#ca8a04'  // Golden Ochre
];

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{3,4}$|^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{8}$/;

function getNextCategoryColor(existingCats = []) {
    const used = new Set((existingCats || []).map(c => (c.color || '').toLowerCase().trim()).filter(Boolean));
    for (const col of CATEGORY_PALETTE) {
        if (!used.has(col.toLowerCase())) {
            return col;
        }
    }
    const count = (existingCats || []).length;
    if (count < CATEGORY_PALETTE.length * 2) {
        return CATEGORY_PALETTE[count % CATEGORY_PALETTE.length];
    }
    const h = Math.round((count * 137.508) % 360);
    const s = 0.70, l = 0.48;
    const a = s * Math.min(l, 1 - l);
    const f = n => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}
import { TimeService } from './timeService.js';
import { createUmutPackage, extractUmutPackage, buildUmutBuffer } from './umutService.js';
import {
    initDatabase,
    getDb,
    runInTransaction,
    listRaces,
    loadRaceConfig,
    saveRaceConfig,
    loadRaceData,
    saveRaceData,
    loadClockState as loadRaceClockState,
    saveClockState as saveRaceClockState,
    deleteRace as deleteDbRace,
    renameRace as renameDbRace,
    duplicateRace as duplicateDbRace,
    getRecentProjects as getDbRecentProjects,
    addRecentProject as addDbRecentProject,
    getDatabaseStats,
    checkDatabaseIntegrity,
    backupDatabase as backupSqliteDatabase,
    restoreDatabase as restoreSqliteDatabase,
    getDatabasePath,
    listMappingProfiles,
    saveMappingProfile,
    deleteMappingProfile
} from './database.js';

// Initialize SQLite Database and run auto-migrations
initDatabase();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const upload = multer({ storage: multer.memoryStorage() });

const app = express();
app.disable('x-powered-by');
const PORT = 3000;
const HOST = '0.0.0.0';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use('/static', express.static(path.join(__dirname, 'static')));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'static', 'favicon.ico')));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// --- Request-safe Timezone middleware ---
app.use((req, res, next) => {
    let clientTz = req.headers['x-timezone'];
    if (!clientTz && req.query) {
        clientTz = req.query.timezone || req.query.tz || req.query.timeZone;
    }
    if (!clientTz && req.body) {
        clientTz = req.body.timezone || req.body.client_timezone || req.body.clientTZ || req.body.timeZone;
    }
    if (!clientTz && req.headers.cookie) {
        const match = req.headers.cookie.match(/(?:^|;\s*)app_timezone=([^;]+)/);
        if (match) clientTz = decodeURIComponent(match[1]);
    }
    const validTz = TimeService.validateTimeZone(clientTz);
    req.timeZone = validTz || (process.env.TZ ? TimeService.validateTimeZone(process.env.TZ) : null) || TimeService.getTimeZone();
    next();
});

// --- Atomic File Write Helper ---
function atomicWriteJsonSync(filePath, data) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tempPath = path.join(dir, `.tmp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.json`);
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
}

// --- Directories & Persistent State Setup ---
const PROJECTS_DIR = process.env.YARIS_PROJECTS_DIR || path.join(__dirname, 'projects');
const INSTANCE_DIR = process.env.YARIS_INSTANCE_DIR || path.join(__dirname, 'instance');

if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
if (!fs.existsSync(INSTANCE_DIR)) fs.mkdirSync(INSTANCE_DIR, { recursive: true });

// --- Path Traversal & Security Validation Helpers ---
function validateProjectName(name) {
    if (!name || typeof name !== 'string') return { valid: false, reason: 'Yarış adı zorunludur' };
    const trimmed = name.trim();
    if (!trimmed) return { valid: false, reason: 'Yarış adı zorunludur' };
    if (trimmed === '.' || trimmed === '..') return { valid: false, reason: 'Geçersiz yarış adı' };
    
    if (/[/\\]/.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
        return { valid: false, reason: 'Yarış adı geçersiz karakterler içeriyor' };
    }
    
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(trimmed)) {
        return { valid: false, reason: 'Yarış adı sistem tarafından ayrılmış bir sözcüktür' };
    }

    if (/[<>:"|?*]/.test(trimmed)) {
        return { valid: false, reason: 'Yarış adı geçersiz karakterler ( < > : " | ? * ) içeremez' };
    }

    return { valid: true, name: trimmed };
}

function getSafeProjectPath(projectName) {
    const val = validateProjectName(projectName);
    if (!val.valid) {
        throw new Error(val.reason);
    }
    const resolvedPath = path.resolve(PROJECTS_DIR, val.name);
    if (!resolvedPath.startsWith(PROJECTS_DIR + path.sep) && resolvedPath !== PROJECTS_DIR) {
        throw new Error('Güvenlik ihlali: Geçersiz dizin erişimi');
    }
    return resolvedPath;
}

function validateBackupFilename(filename) {
    if (!filename || typeof filename !== 'string') return { valid: false, reason: 'Yedek dosya adı zorunludur' };
    const trimmed = filename.trim();
    if (!trimmed || !trimmed.toLowerCase().endsWith('.json')) return { valid: false, reason: 'Geçersiz yedek dosyası adı' };
    if (/[/\\]/.test(trimmed) || trimmed.includes('..') || /[\x00-\x1f\x7f]/.test(trimmed) || /[<>:"|?*]/.test(trimmed)) {
        return { valid: false, reason: 'Yedek dosya adı geçersiz karakterler veya dizin geçişi içeriyor' };
    }
    return { valid: true, filename: path.basename(trimmed) };
}

function getSafeBackupPath(projectName, backupFilename) {
    const projectPath = getSafeProjectPath(projectName);
    const backupsDir = path.join(projectPath, 'backups');
    const val = validateBackupFilename(backupFilename);
    if (!val.valid) throw new Error(val.reason);
    
    const resolvedBackupPath = path.resolve(backupsDir, val.filename);
    if (!resolvedBackupPath.startsWith(backupsDir + path.sep)) {
        throw new Error('Güvenlik ihlali: Geçersiz yedek dosyası erişimi');
    }
    return resolvedBackupPath;
}

let activeProjectName = null;

// ==========================================
// Centralized Publication Architecture & Dedicated Server
// ==========================================
const GLOBAL_PUBLISH_SETTINGS_FILE = path.join(INSTANCE_DIR, 'publish_settings.json');
const DEFAULT_PUBLISH_PORT = 5000;

function getLocalIpAddress() {
    try {
        const interfaces = os.networkInterfaces();
        for (const name of Object.keys(interfaces)) {
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    if (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(iface.address)) {
                        return iface.address;
                    }
                }
            }
        }
        for (const name of Object.keys(interfaces)) {
            for (const iface of interfaces[name]) {
                if (iface.family === 'IPv4' && !iface.internal) {
                    return iface.address;
                }
            }
        }
    } catch (e) {
        console.error('[Network] Error resolving LAN IP:', e);
    }
    return '127.0.0.1';
}

function loadGlobalPublishSettings() {
    if (fs.existsSync(GLOBAL_PUBLISH_SETTINGS_FILE)) {
        try {
            return JSON.parse(fs.readFileSync(GLOBAL_PUBLISH_SETTINGS_FILE, 'utf-8'));
        } catch (e) {
            console.error('[PublishingService] Error reading global publish settings:', e);
        }
    }
    return null;
}

function saveGlobalPublishSettings(settings) {
    try {
        const data = {
            mode: settings.mode || 'automatic',
            interval: parseInt(settings.interval, 10) || 5,
            destination: settings.destination || 'localhost',
            port: parseInt(settings.port, 10) || DEFAULT_PUBLISH_PORT,
            remoteUrl: settings.remoteUrl || '',
            apiKey: settings.apiKey || ''
        };
        atomicWriteJsonSync(GLOBAL_PUBLISH_SETTINGS_FILE, data);
    } catch (e) {
        console.error('[PublishingService] Error saving global publish settings:', e);
    }
}

const initialGlobalSettings = loadGlobalPublishSettings() || {};

let publicationState = {
    active: false,
    mode: initialGlobalSettings.mode || 'automatic',
    interval: parseInt(initialGlobalSettings.interval, 10) || 5,
    destination: initialGlobalSettings.destination || 'localhost',
    port: parseInt(initialGlobalSettings.port, 10) || DEFAULT_PUBLISH_PORT,
    remoteUrl: initialGlobalSettings.remoteUrl || '',
    apiKey: initialGlobalSettings.apiKey || '',
    lastPublishedAt: null,
    publishedPayload: null,
    listeningPort: null,
    lastError: null
};

let publicationTimer = null;
let publicationHttpServer = null;

// Dedicated Express Application for Web Publication (Live Results Only)
const publicationApp = express();
publicationApp.disable('x-powered-by');
publicationApp.set('view engine', 'ejs');
publicationApp.set('views', path.join(__dirname, 'views'));

// Security Headers & Scoped CORS Middleware for Public Server
publicationApp.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // CORS is allowed ONLY for read-only public endpoints
    if (req.path.startsWith('/api/public/') || req.path === '/api/results/export') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Timezone');
        if (req.method === 'OPTIONS') {
            return res.sendStatus(204);
        }
    }
    next();
});

// Whitelist of allowed public routes on publication server
const ALLOWED_PUBLIC_ROUTES = new Set([
    '/',
    '/public-results',
    '/api/public/results-data',
    '/api/publish/status',
    '/api/health',
    '/api/results/export'
]);

// Strict Whitelist Enforcement Middleware
publicationApp.use((req, res, next) => {
    const method = req.method.toUpperCase();
    const cleanPath = (req.path.length > 1 && req.path.endsWith('/')) ? req.path.slice(0, -1) : req.path;

    // 1. Static files whitelist (/static/*)
    if (cleanPath.startsWith('/static/')) {
        if (method === 'GET' || method === 'HEAD') {
            return next();
        }
        return res.status(405).type('text/plain').send('Method Not Allowed');
    }

    // 2. Whitelisted public endpoints
    if (ALLOWED_PUBLIC_ROUTES.has(cleanPath)) {
        if (method === 'GET' || method === 'HEAD') {
            return next();
        }
        // /api/results/export may accept POST with table column configurations
        if (cleanPath === '/api/results/export' && method === 'POST') {
            return next();
        }
        return res.status(405).type('text/plain').send('Method Not Allowed');
    }

    // 3. Reject all other non-whitelisted paths (admin pages, admin APIs, DB files, dotfiles, etc.)
    if (cleanPath.startsWith('/api/')) {
        return res.status(404).json({ error: 'Bulunamadı' });
    }
    return res.status(404).type('text/plain').send('404 Not Found');
});

// Safe static asset serving (no dotfiles, no directory browsing, no fallthrough)
publicationApp.use('/static', express.static(path.join(__dirname, 'static'), {
    dotfiles: 'ignore',
    index: false,
    maxAge: '1d',
    fallthrough: false
}));

publicationApp.use(express.json({ limit: '10mb' }));
publicationApp.use(express.urlencoded({ limit: '10mb', extended: true }));

publicationApp.use((req, res, next) => {
    let clientTz = req.headers['x-timezone'] || req.query?.timezone || req.query?.tz || req.query?.timeZone;
    const validTz = TimeService.validateTimeZone(clientTz);
    req.timeZone = validTz || (process.env.TZ ? TimeService.validateTimeZone(process.env.TZ) : null) || TimeService.getTimeZone();
    next();
});

publicationApp.get('/', (req, res) => {
    res.redirect('/public-results');
});

publicationApp.get('/public-results', (req, res) => {
    const activeConfig = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    res.render('public_results', {
        isPublished: Boolean(publicationState.active),
        activeConfig: activeConfig,
        activeProjectName: activeProjectName,
        publicationState: publicationState
    });
});

publicationApp.get('/api/public/results-data', (req, res) => {
    if (!publicationState.active) {
        return res.json({ isPublished: false });
    }
    if (!publicationState.publishedPayload) {
        publicationState.publishedPayload = getPublishedResultsPayload();
    }
    res.json({
        isPublished: true,
        lastPublishedAt: publicationState.lastPublishedAt,
        data: publicationState.publishedPayload
    });
});

publicationApp.get('/api/publish/status', (req, res) => {
    const lanIp = getLocalIpAddress();
    const port = publicationState.port || DEFAULT_PUBLISH_PORT;
    const isListening = Boolean(publicationHttpServer && publicationHttpServer.listening);
    res.json({
        isPublished: Boolean(publicationState.active),
        port: port,
        listeningPort: publicationState.listeningPort,
        serverRunning: isListening,
        lanIp: lanIp,
        localUrl: `http://localhost:${port}/public-results`,
        lanUrl: `http://${lanIp}:${port}/public-results`,
        activeProject: activeProjectName
    });
});

publicationApp.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        service: 'public-results-server',
        port: publicationState.port,
        listeningPort: publicationState.listeningPort,
        active: publicationState.active
    });
});

// Production-safe error handler for publication server
publicationApp.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (req.path.startsWith('/api/')) {
        return res.status(err.status || 500).json({ error: 'İstek işlenirken bir hata oluştu' });
    }
    return res.status(err.status || 500).type('text/plain').send('404 Not Found');
});

function stopPublicationTimer() {
    if (publicationTimer) {
        clearInterval(publicationTimer);
        publicationTimer = null;
    }
}

function startPublicationTimer() {
    stopPublicationTimer();
    if (publicationState.active && publicationState.mode === 'automatic') {
        const intervalMs = Math.max(1, parseInt(publicationState.interval, 10) || 5) * 1000;
        publicationTimer = setInterval(async () => {
            await executePublishPush();
        }, intervalMs);
    }
}

function startPublicationServer(portToUse) {
    return new Promise((resolve, reject) => {
        const port = Number(portToUse) || publicationState.port || DEFAULT_PUBLISH_PORT;

        if (isNaN(port) || port < 1 || port > 65535) {
            return reject(new Error('Geçersiz port numarası. 1 ile 65535 arasında bir port girin.'));
        }

        // If a server is already listening on this exact port, resolve immediately
        if (publicationHttpServer && publicationHttpServer.listening) {
            const addr = publicationHttpServer.address();
            if (addr && addr.port === port) {
                publicationState.active = true;
                publicationState.port = port;
                publicationState.listeningPort = port;
                publicationState.lastError = null;
                return resolve({ port, alreadyRunning: true });
            }
            try {
                publicationHttpServer.close();
            } catch (e) {
                console.error('[PublicationServer] Error closing previous publication server:', e);
            }
            publicationHttpServer = null;
        }

        const server = http.createServer(publicationApp);
        let responded = false;

        server.on('error', (err) => {
            if (!responded) {
                responded = true;
                publicationHttpServer = null;
                publicationState.active = false;
                publicationState.listeningPort = null;
                publicationState.lastError = err.message;
                stopPublicationTimer();

                if (err.code === 'EADDRINUSE') {
                    return reject(new Error(`Port ${port} başka bir uygulama tarafından kullanılıyor.`));
                } else if (err.code === 'EACCES') {
                    return reject(new Error(`Port ${port} için erişim yetkisi yetersiz (1024 altındaki portlar yönetici yetkisi gerektirebilir).`));
                } else {
                    return reject(new Error(`Yayın sunucusu başlatılamadı: ${err.message}`));
                }
            }
        });

        server.listen(port, '0.0.0.0', () => {
            if (!responded) {
                responded = true;
                publicationHttpServer = server;
                publicationState.active = true;
                publicationState.port = port;
                publicationState.listeningPort = port;
                publicationState.lastError = null;
                startPublicationTimer();
                executePublishPush();
                console.log(`[PublicationServer] Live results publication server listening on http://0.0.0.0:${port}`);
                return resolve({ port, alreadyRunning: false });
            }
        });
    });
}

function stopPublicationServer() {
    return new Promise((resolve) => {
        stopPublicationTimer();
        publicationState.active = false;
        publicationState.listeningPort = null;
        if (publicationHttpServer) {
            try {
                publicationHttpServer.close(() => {
                    publicationHttpServer = null;
                    console.log('[PublicationServer] Live results publication server stopped.');
                    resolve();
                });
                return;
            } catch (e) {
                console.error('[PublicationServer] Error closing server:', e);
                publicationHttpServer = null;
            }
        }
        resolve();
    });
}

function getPublishedResultsPayload() {
    if (!activeProjectName) return null;
    const cfg = loadProjectConfig(activeProjectName) || { name: activeProjectName };
    const data = loadProjectData(activeProjectName);
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const categoryResults = {};
    const categoryCounts = {};
    const isLap = cfg ? cfg.is_lap_race !== false : true;
    Object.keys(byCategory).forEach(catName => {
        const catGroup = applyResultsDisplayRules(rankGroup(byCategory[catName], cfg), cfg);
        categoryResults[catName] = catGroup;
        categoryCounts[catName] = {
            starters: catGroup.filter(e => e.status !== 'dns' && e.status !== 'not_started').length,
            finishers: catGroup.filter(e => {
                const s = String(e.status || '').toLowerCase();
                if (s === 'dns' || s === 'not_started' || s === 'dnf' || s === 'dq' || s === 'otl') return false;
                const hasValidRank = (typeof e.position === 'number' && e.position > 0) || (!isNaN(parseInt(e.position, 10)) && parseInt(e.position, 10) > 0);
                const hasValidFinishTime = (typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || (e.adjusted_time && e.adjusted_time !== '-' && e.adjusted_time !== '');
                const isIncomplete = (e.gap && typeof e.gap === 'string' && /-\s*\d+\s*Lap/i.test(e.gap)) || (typeof e.laps_completed === 'number' && e.laps_completed > 0 && isLap);
                return hasValidRank && (hasValidFinishTime || isIncomplete);
            }).length,
            dnf: catGroup.filter(e => e.status === 'dnf').length,
            dns: catGroup.filter(e => e.status === 'dns' || e.status === 'not_started').length,
            dq: catGroup.filter(e => e.status === 'dq').length,
            otl: catGroup.filter(e => e.status === 'otl').length
        };
    });

    const overallResults = applyResultsDisplayRules(rankGroup(entries));

    // Team summary
    const byTeam = {};
    entries.forEach(e => {
        const team = e.team || 'Unattached';
        if (!byTeam[team]) byTeam[team] = [];
        byTeam[team].push(e);
    });
    const teamResults = Object.keys(byTeam).map(team => {
        const members = byTeam[team];
        const finishers = members.filter(m => m.status === 'finished');
        return {
            team: team,
            athlete_count: members.length,
            finisher_count: finishers.length
        };
    });
    teamResults.sort((a, b) => b.finisher_count - a.finisher_count);

    // Fastest laps
    const byAthlete = {};
    entries.forEach(e => {
        if (e.laps && e.laps.length > 0) {
            let fastest = null;
            e.laps.forEach(l => {
                const ms = parseLapTimeMs(l.lap_time);
                if (ms > 0 && (!fastest || ms < fastest.ms)) {
                    fastest = { lap_number: l.lap_number, lap_time: l.lap_time, ms: ms };
                }
            });
            if (fastest) {
                byAthlete[e.bib_number] = {
                    bib_number: e.bib_number,
                    first_name: e.first_name,
                    last_name: e.last_name,
                    category_name: e.category_name,
                    team: e.team,
                    fastest_lap: fastest
                };
            }
        }
    });
    const fastestLaps = Object.values(byAthlete);
    fastestLaps.sort((a, b) => a.fastest_lap.ms - b.fastest_lap.ms);

    return {
        timestamp: new Date().toISOString(),
        race: {
            name: activeProjectName,
            date: cfg.race_date || '',
            start_time: cfg.start_time || '',
            race_type: cfg.race_type || '',
            is_lap_race: cfg.is_lap_race !== false,
            is_time_trial: Boolean(cfg.is_time_trial),
            has_subcategories: Boolean(cfg.has_subcategories),
            organizer: cfg.organizer || '',
            city: cfg.city || '',
            description: cfg.description || '',
            logo_left: cfg.logo_left || null,
            logo_right: cfg.logo_right || null
        },
        categories: data.categories || [],
        category_results: categoryResults,
        category_counts: categoryCounts,
        overall_results: overallResults,
        team_results: teamResults,
        fastest_laps: fastestLaps,
        athletes_count: data.athletes ? data.athletes.length : 0
    };
}

async function executePublishPush() {
    if (!publicationState.active) return;
    const payload = getPublishedResultsPayload();
    publicationState.publishedPayload = payload;
    publicationState.lastPublishedAt = payload ? payload.timestamp : new Date().toISOString();

    if (activeProjectName) {
        try {
            const cfg = loadProjectConfig(activeProjectName) || { name: activeProjectName };
            if (!cfg.publishingSettings) cfg.publishingSettings = {};
            cfg.publishingSettings.mode = publicationState.mode;
            cfg.publishingSettings.interval = publicationState.interval;
            cfg.publishingSettings.destination = publicationState.destination;
            cfg.publishingSettings.port = publicationState.port;
            cfg.publishingSettings.remoteUrl = publicationState.remoteUrl;
            cfg.publishingSettings.apiKey = publicationState.apiKey;
            cfg.publishingSettings.lastPublishedAt = publicationState.lastPublishedAt;
            saveProjectConfig(activeProjectName, cfg);
        } catch (e) {
            console.error('[PublishingService] Error persisting publishing settings:', e);
        }
    }

    if (publicationState.destination === 'remote' && publicationState.remoteUrl) {
        try {
            const headers = { 'Content-Type': 'application/json' };
            if (publicationState.apiKey) {
                headers['X-API-Key'] = publicationState.apiKey;
                headers['Authorization'] = `Bearer ${publicationState.apiKey}`;
            }
            await fetch(publicationState.remoteUrl, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify(payload)
            });
        } catch (e) {
            console.error('[PublishingService] Remote publishing error:', e.message);
        }
    }
}

function syncPublishingConfigFromProject(cfg) {
    const globalSettings = loadGlobalPublishSettings() || {};
    if (cfg && cfg.publishingSettings) {
        publicationState.mode = cfg.publishingSettings.mode || globalSettings.mode || 'automatic';
        publicationState.interval = parseInt(cfg.publishingSettings.interval, 10) || parseInt(globalSettings.interval, 10) || 5;
        publicationState.destination = cfg.publishingSettings.destination || globalSettings.destination || 'localhost';
        publicationState.port = parseInt(cfg.publishingSettings.port, 10) || parseInt(globalSettings.port, 10) || DEFAULT_PUBLISH_PORT;
        publicationState.remoteUrl = cfg.publishingSettings.remoteUrl !== undefined ? cfg.publishingSettings.remoteUrl : (globalSettings.remoteUrl || '');
        publicationState.apiKey = cfg.publishingSettings.apiKey !== undefined ? cfg.publishingSettings.apiKey : (globalSettings.apiKey || '');
        publicationState.lastPublishedAt = cfg.publishingSettings.lastPublishedAt || null;
    } else {
        if (globalSettings.mode) publicationState.mode = globalSettings.mode;
        if (globalSettings.interval) publicationState.interval = parseInt(globalSettings.interval, 10) || 5;
        if (globalSettings.destination) publicationState.destination = globalSettings.destination;
        if (globalSettings.port) publicationState.port = parseInt(globalSettings.port, 10) || DEFAULT_PUBLISH_PORT;
        if (globalSettings.remoteUrl) publicationState.remoteUrl = globalSettings.remoteUrl;
        if (globalSettings.apiKey) publicationState.apiKey = globalSettings.apiKey;
    }
}
function getRecentProjects() {
    return getDbRecentProjects();
}

function addRecentProject(name) {
    if (!name) return;
    addDbRecentProject(name);
}

function listProjects() {
    return listRaces();
}

// Auto-open most recent project if available, or stay null
function ensureActiveProject() {
    if (!activeProjectName) {
        const availableProjects = listProjects();
        const recentProjects = getRecentProjects();
        if (recentProjects.length > 0 && availableProjects.includes(recentProjects[0])) {
            activeProjectName = recentProjects[0];
        } else if (availableProjects.length > 0) {
            activeProjectName = availableProjects[0];
        } else {
            activeProjectName = null;
        }
    }
    if (activeProjectName) {
        syncPublishingConfigFromProject(loadProjectConfig(activeProjectName));
    }
    return activeProjectName;
}

// Initial project discovery (no auto-creation)
ensureActiveProject();

// --- Data Helpers per Project ---
function getProjectDir(name) {
    return getSafeProjectPath(name);
}

function getConfigFile(name) {
    return path.join(getProjectDir(name), 'config.json');
}

function getClockFile(name) {
    return path.join(getProjectDir(name), 'clock.json');
}

function getDataFile(name) {
    return path.join(getProjectDir(name), 'data.json');
}

function loadProjectConfig(name) {
    if (!name) return null;
    return loadRaceConfig(name);
}

function syncActiveUmutFile(name) {
    if (!name) return;
    try {
        const cfg = loadProjectConfig(name);
        if (cfg && cfg.active_file_path) {
            const data = loadProjectData(name);
            const clock = loadClockState(name);
            const projectDir = getProjectDir(name);
            createUmutPackage({ config: cfg, data, clock, projectDir }, cfg.active_file_path);
        }
    } catch (e) {
        console.error(`Failed to sync .umut file for ${name}:`, e.message);
    }
}

function saveProjectConfig(name, config) {
    if (!name || !config) return;
    saveRaceConfig(name, config);
    syncActiveUmutFile(name);
}

function loadClockState(name) {
    if (!name) return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };
    return loadRaceClockState(name);
}

function saveClockState(name, state) {
    if (!name || !state) return;
    saveRaceClockState(name, state);
    syncActiveUmutFile(name);
}

function displayExportValue(value) {
    if (value === null || value === undefined) return '-';
    const s = String(value).trim();
    if (s === '' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return '-';
    return String(value);
}

function parseAthleteStringField(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (s === '' || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s === '*') return null;
    return s;
}

function parseAthleteGenderField(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).trim();
    if (s === '' || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s === '*') return null;
    const lower = s.toLowerCase();
    if (lower === 'erkek' || lower === 'e' || lower === 'male' || lower === 'm') return 'Erkek';
    if (lower === 'kadın' || lower === 'kadin' || lower === 'k' || lower === 'female' || lower === 'f') return 'Kadın';
    return s;
}

function normalizeChipValue(val) {
    if (val == null) return '-';
    const s = String(val).trim();
    return s === '' || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' ? '-' : s;
}

function sanitizeProjectData(data) {
    if (!data) return { data, dataModified: false };
    let dataModified = false;

    if (!Array.isArray(data.categories)) {
        data.categories = [];
        dataModified = true;
    }

    if (!data.nextSubcategoryId) {
        data.nextSubcategoryId = 1;
        dataModified = true;
    }

    data.categories.forEach(cat => {
        if (!Array.isArray(cat.subcategories)) {
            cat.subcategories = [];
            dataModified = true;
        }
    });

    if (!Array.isArray(data.athletes)) {
        data.athletes = [];
        dataModified = true;
    }

    const validCategoryIds = new Set(data.categories.map(c => c.id));

    data.athletes.forEach(athlete => {
        if (athlete.category_id !== null && athlete.category_id !== undefined && !validCategoryIds.has(Number(athlete.category_id))) {
            athlete.category_id = null;
            athlete.subcategory_id = null;
            dataModified = true;
        } else if (athlete.category_id !== null && athlete.category_id !== undefined) {
            athlete.category_id = Number(athlete.category_id);
            if (athlete.subcategory_id !== null && athlete.subcategory_id !== undefined) {
                const parentCat = data.categories.find(c => c.id === athlete.category_id);
                const validSub = (parentCat && Array.isArray(parentCat.subcategories))
                    ? parentCat.subcategories.find(s => s.id === Number(athlete.subcategory_id))
                    : null;
                if (!validSub) {
                    athlete.subcategory_id = null;
                    dataModified = true;
                } else {
                    athlete.subcategory_id = Number(athlete.subcategory_id);
                }
            }
        }

        ['first_name', 'last_name', 'gender', 'license_number', 'team', 'athlete_start_time', 'print_start_time', 'saat'].forEach(f => {
            if (athlete[f] != null) {
                const s = String(athlete[f]).trim();
                if (s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s === '') {
                    athlete[f] = (f === 'first_name') ? (athlete[f] || 'Unknown') : null;
                    dataModified = true;
                }
            }
        });

        if (athlete.birth_year != null) {
            const s = String(athlete.birth_year).trim();
            if (s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s === '' || isNaN(Number(s))) {
                athlete.birth_year = null;
                dataModified = true;
            } else {
                athlete.birth_year = Number(s);
            }
        }

        const normChipNo = normalizeChipValue(athlete.chip_number);
        if (athlete.chip_number !== normChipNo) {
            athlete.chip_number = normChipNo;
            dataModified = true;
        }

        const normChipId = normalizeChipValue(athlete.chip_id);
        if (athlete.chip_id !== normChipId) {
            athlete.chip_id = normChipId;
            dataModified = true;
        }
    });

    return { data, dataModified };
}

function loadProjectData(name) {
    if (!name) {
        return {
            nextCategoryId: 1,
            nextSubcategoryId: 1,
            nextAthleteId: 1,
            nextLapId: 1,
            categories: [],
            athletes: [],
            laps: []
        };
    }
    const data = loadRaceData(name);
    const { data: sanitized, dataModified } = sanitizeProjectData(data);
    if (dataModified) {
        try {
            saveRaceData(name, sanitized);
            syncActiveUmutFile(name);
        } catch (e) {
            console.error('[Sanitize] Failed to auto-save sanitized data:', e);
        }
    }
    return sanitized;
}

function saveProjectData(name, data) {
    if (!name || !data) return;
    sanitizeProjectData(data);
    saveRaceData(name, data);
    syncActiveUmutFile(name);
}

// --- Time & Formatting Utilities ---
function timeStrToSeconds(timeStr) {
    if (!timeStr) return 0.0;
    let str = String(timeStr).trim();
    if (!str || str === '-') return 0.0;

    if (str.startsWith('+')) str = str.substring(1);

    let hours = 0;
    if (str.includes('h')) {
        const parts = str.split('h');
        hours = parseFloat(parts[0]) || 0;
        str = parts[1] || '';
    }

    if (str.includes("'") || str.includes('"')) {
        let minutes = 0, seconds = 0, ms = 0;
        if (str.includes("'")) {
            const mParts = str.split("'");
            minutes = parseFloat(mParts[0]) || 0;
            str = mParts[1] || '';
        }
        if (str.includes('"')) {
            const secParts = str.split('"');
            seconds = parseFloat(secParts[0]) || 0;
            if (secParts[1] && secParts[1].startsWith('.')) {
                ms = parseFloat(secParts[1]) || 0;
            }
        } else if (str) {
            seconds = parseFloat(str) || 0;
        }
        return hours * 3600 + minutes * 60 + seconds + ms;
    }

    if (str.includes(':')) {
        const parts = str.split(':').map(Number);
        let secAcc = 0.0;
        for (const part of parts) {
            if (!isNaN(part)) secAcc = secAcc * 60 + part;
        }
        return hours * 3600 + secAcc;
    }

    const sec = parseFloat(str) || 0.0;
    return hours * 3600 + sec;
}

function clockTimeToSeconds(timeStr) {
    if (!timeStr) return 0.0;
    const parts = String(timeStr).trim().split(':').map(Number);
    if (parts.length === 2) return parts[0] * 3600 + parts[1] * 60;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0.0;
}

function formatRaceTime(totalSeconds, milliseconds = false) {
    if (totalSeconds === null || totalSeconds === undefined) return '-';
    if (typeof totalSeconds === 'string') {
        if (totalSeconds === '' || totalSeconds === '-') return '-';
        totalSeconds = timeStrToSeconds(totalSeconds);
    }
    totalSeconds = Math.max(0.0, totalSeconds);

    const pad = (n, len = 2) => String(n).padStart(len, '0');

    if (milliseconds) {
        let totalMs = Math.round(totalSeconds * 1000);
        let ms = totalMs % 1000;
        let totalSecs = Math.floor(totalMs / 1000);
        let hours = Math.floor(totalSecs / 3600);
        let minutes = Math.floor((totalSecs % 3600) / 60);
        let seconds = totalSecs % 60;

        if (hours > 0) {
            return `${hours}h${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
        } else {
            return `${minutes}'${pad(seconds)}".${pad(ms, 3)}`;
        }
    } else {
        let wholeSeconds = Math.floor(totalSeconds);
        const hours = Math.floor(wholeSeconds / 3600);
        const remainder = wholeSeconds % 3600;
        const minutes = Math.floor(remainder / 60);
        const seconds = remainder % 60;

        if (hours > 0) {
            return `${hours}h${pad(minutes)}'${pad(seconds)}"`;
        } else {
            return `${minutes}'${pad(seconds)}"`;
        }
    }
}

function formatGapTime(totalSeconds, milliseconds = false, signed = true) {
    if (totalSeconds === null || totalSeconds === undefined) return '-';
    if (typeof totalSeconds === 'string') {
        if (totalSeconds === '' || totalSeconds === '-') return '-';
        totalSeconds = timeStrToSeconds(totalSeconds);
    }
    totalSeconds = Math.max(0.0, Number(totalSeconds) || 0.0);
    if (totalSeconds <= 0.0001) return '-';

    const pad = (n, len = 2) => String(n).padStart(len, '0');

    let result = '';
    if (milliseconds) {
        let totalMs = Math.round(totalSeconds * 1000);
        let ms = totalMs % 1000;
        let totalSecs = Math.floor(totalMs / 1000);
        let hours = Math.floor(totalSecs / 3600);
        let minutes = Math.floor((totalSecs % 3600) / 60);
        let seconds = totalSecs % 60;

        if (hours > 0) {
            result = `${hours}h${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
        } else {
            result = `${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
        }
    } else {
        let wholeSeconds = Math.round(totalSeconds);
        const hours = Math.floor(wholeSeconds / 3600);
        const remainder = wholeSeconds % 3600;
        const minutes = Math.floor(remainder / 60);
        const seconds = remainder % 60;

        if (hours > 0) {
            result = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
        } else {
            result = `${pad(minutes)}:${pad(seconds)}`;
        }
    }

    if (signed && totalSeconds > 0) {
        result = `+${result}`;
    }
    return result;
}

function secondsToTimeStr(totalSeconds, milliseconds = false) {
    return formatRaceTime(totalSeconds, milliseconds);
}

// --- Clock Helpers ---
function getElapsedSecondsPrecise(state) {
    if (state.running && state.start_timestamp) {
        const startedAt = new Date(state.start_timestamp).getTime();
        const now = TimeService.nowMs();
        if (now < startedAt) {
            return 0.0;
        }
        return (now - startedAt) / 1000.0;
    }
    return Math.max(0.0, state.frozen_elapsed_seconds || 0.0);
}

function getClockState() {
    ensureActiveProject();
    if (!activeProjectName) {
        return {
            running: false,
            paused: false,
            finished: false,
            waiting: false,
            statusText: 'Aktif Yarış Yok',
            elapsed_seconds: 0.0,
            elapsed_time: "00'00\".000",
            start_timestamp: null,
            is_time_trial: false
        };
    }
    const state = loadClockState(activeProjectName);
    const elapsedSeconds = getElapsedSecondsPrecise(state);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = Boolean(cfg.is_time_trial);

    let isWaiting = false;
    let statusText = 'Kronometre Durduruldu';
    let remainingSeconds = 0.0;
    if (state.finished) {
        statusText = 'Yarış Tamamlandı';
    } else if (state.running && state.start_timestamp) {
        const startedAt = new Date(state.start_timestamp).getTime();
        const now = TimeService.nowMs();
        if (now < startedAt) {
            isWaiting = true;
            statusText = 'Start Bekleniyor';
            remainingSeconds = (startedAt - now) / 1000.0;
        } else {
            statusText = 'Kronometre Çalışıyor';
        }
    } else if (state.running) {
        statusText = 'Kronometre Çalışıyor';
    } else if (state.paused || (state.frozen_elapsed_seconds && state.frozen_elapsed_seconds > 0)) {
        statusText = 'Kronometre Duraklatıldı';
    }

    return {
        running: Boolean(state.running),
        paused: Boolean(state.paused || (!state.running && state.frozen_elapsed_seconds > 0)),
        finished: Boolean(state.finished),
        waiting: isWaiting,
        statusText: statusText,
        elapsed_seconds: Number(elapsedSeconds.toFixed(3)),
        elapsed_time: formatRaceTime(elapsedSeconds, true),
        remaining_seconds: Number(remainingSeconds.toFixed(3)),
        start_timestamp: state.start_timestamp,
        is_time_trial: isTT
    };
}

function getApplicationState() {
    ensureActiveProject();
    if (!activeProjectName) {
        return {
            activeRace: null,
            currentRaceName: 'Aktif Yarış Yok',
            stopwatchState: {
                statusText: 'Aktif Yarış Yok',
                running: false,
                paused: false,
                finished: false,
                waiting: false,
                elapsed_seconds: 0.0,
                elapsed_time: "00'00\".000"
            },
            raceRunning: false,
            raceStartTime: null,
            totalAthletes: 0,
            totalCategories: 0,
            timeZone: TimeService.getTimeZone()
        };
    }

    const cfg = loadProjectConfig(activeProjectName) || { name: activeProjectName };
    const clockState = loadClockState(activeProjectName);
    const data = loadProjectData(activeProjectName);

    const elapsedSeconds = getElapsedSecondsPrecise(clockState);
    const isTT = Boolean(cfg.is_time_trial);
    const elapsedTimeStr = formatRaceTime(elapsedSeconds, true);

    let isWaiting = false;
    let statusText = 'Kronometre Durduruldu';
    let remainingSeconds = 0.0;
    if (clockState.finished) {
        statusText = 'Yarış Tamamlandı';
    } else if (clockState.running && clockState.start_timestamp) {
        const startedAt = new Date(clockState.start_timestamp).getTime();
        const now = TimeService.nowMs();
        if (now < startedAt) {
            isWaiting = true;
            statusText = 'Start Bekleniyor';
            remainingSeconds = (startedAt - now) / 1000.0;
        } else {
            statusText = 'Kronometre Çalışıyor';
        }
    } else if (clockState.running) {
        statusText = 'Kronometre Çalışıyor';
    } else if (clockState.paused || (clockState.frozen_elapsed_seconds && clockState.frozen_elapsed_seconds > 0)) {
        statusText = 'Kronometre Duraklatıldı';
    }

    const activeRaceObj = {
        name: activeProjectName,
        race_type: cfg.race_type || '',
        organizer: cfg.organizer || '',
        city: cfg.city || '',
        race_date: cfg.race_date || '',
        description: cfg.description || '',
        is_lap_race: cfg.is_lap_race !== false,
        is_time_trial: Boolean(cfg.is_time_trial),
        lap_distance: cfg.lap_distance || null,
        loop_distance: cfg.loop_distance || null,
        total_distance: cfg.total_distance || null,
        official_left_title: cfg.official_left_title || 'Finiş Hakemi',
        official_left_name: cfg.official_left_name || '',
        official_right_title: (!cfg.official_right_title || cfg.official_right_title === 'Baş Hakem') ? 'Yarış Komiseri' : cfg.official_right_title,
        official_right_name: cfg.official_right_name || ''
    };

    return {
        activeRace: activeRaceObj,
        currentRaceName: activeProjectName,
        stopwatchState: {
            statusText: statusText,
            running: Boolean(clockState.running),
            paused: Boolean(clockState.paused || (!clockState.running && clockState.frozen_elapsed_seconds > 0)),
            finished: Boolean(clockState.finished),
            waiting: isWaiting,
            elapsed_seconds: Number(elapsedSeconds.toFixed(3)),
            elapsed_time: elapsedTimeStr,
            remaining_seconds: Number(remainingSeconds.toFixed(3)),
            start_timestamp: clockState.start_timestamp,
            is_time_trial: isTT
        },
        raceRunning: Boolean(clockState.running),
        raceStartTime: clockState.start_timestamp,
        totalAthletes: data.athletes ? data.athletes.length : 0,
        totalCategories: data.categories ? data.categories.length : 0,
        timeZone: TimeService.getTimeZone(),
        isPublished: Boolean(publicationState.active),
        publicationState: {
            active: Boolean(publicationState.active),
            mode: publicationState.mode,
            interval: publicationState.interval,
            destination: publicationState.destination,
            port: publicationState.port,
            remoteUrl: publicationState.remoteUrl,
            apiKey: publicationState.apiKey,
            lastPublishedAt: publicationState.lastPublishedAt
        }
    };
}

function getCurrentChronometerElapsedMs() {
    ensureActiveProject();
    if (!activeProjectName) return 0;
    const state = loadClockState(activeProjectName);
    return Math.max(0, Math.round(getElapsedSecondsPrecise(state) * 1000));
}

function getCurrentElapsedTimeStr(tz = null) {
    ensureActiveProject();
    if (!activeProjectName) throw new Error('Açık bir yarış yok');
    const state = loadClockState(activeProjectName);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = isTimeTrialRace(cfg);
    return secondsToTimeStr(getElapsedSecondsPrecise(state), isTT);
}

function getAthleteExitSeconds(startStr, clockState, tz = null) {
    if (!startStr || startStr === '-') return null;
    const str = String(startStr).trim();
    if (!str || str === '-') return null;

    const secs = timeStrToSeconds(str);

    if (clockState && clockState.start_timestamp && secs >= 3600) {
        const raceStartDt = new Date(clockState.start_timestamp);
        const timeZone = TimeService.getTimeZone(tz);
        const athleteDt = TimeService.getCustomStartTimestamp(str, raceStartDt, timeZone);
        if (athleteDt) {
            const diffSecs = (athleteDt.getTime() - raceStartDt.getTime()) / 1000.0;
            if (diffSecs >= 0 && diffSecs < 86400) {
                return diffSecs;
            }
        }
    }

    return secs >= 0 ? secs : null;
}

function isAthleteStartedTimeTrial(athleteStartTime, clockState, tz = null) {
    if (!athleteStartTime || !clockState) return false;
    const exitSecs = getAthleteExitSeconds(athleteStartTime, clockState, tz);
    if (exitSecs === null) return false;

    const elapsedSecs = getElapsedSecondsPrecise(clockState);
    if (!clockState.running && elapsedSecs === 0) return false;

    return elapsedSecs >= exitSecs;
}

function getAthleteAuthoritativeStatus(athlete, data, clockState = null) {
    if (!athlete) return { status: 'registered', label: 'Kayıtlı' };

    const rawStatus = String(athlete.status || 'registered').toLowerCase();
    if (rawStatus === 'dq') return { status: 'dq', label: 'DQ' };
    if (rawStatus === 'dnf') return { status: 'dnf', label: 'DNF' };
    if (rawStatus === 'dns') return { status: 'dns', label: 'DNS' };
    if (rawStatus === 'otl') return { status: 'otl', label: 'OTL' };

    const cfg = (data && data.config) ? data.config : (activeProjectName ? loadProjectConfig(activeProjectName) : {});
    const isTT = isTimeTrialRace(cfg);
    const cat = data?.categories?.find(c => c.id === athlete.category_id);
    const isLap = cfg ? (cfg.is_lap_race !== false) : true;
    const requiredLaps = isLap ? (cat ? (cat.number_of_laps || cat.laps || 1) : 1) : 1;

    const athleteLaps = (data?.laps || []).filter(l => l.athlete_id === athlete.id && !l.removed);
    const clk = clockState || (activeProjectName ? loadClockState(activeProjectName) : null);
    const isClockRunning = clk ? Boolean(clk.running) : false;

    if (isTT) {
        if (athleteLaps.length >= 1) {
            return { status: 'finished', label: 'Bitirdi' };
        }
        const startTimeStr = getAthleteStartTime(athlete);
        if (startTimeStr && isAthleteStartedTimeTrial(startTimeStr, clk)) {
            return { status: 'started', label: 'Start Aldı' };
        }
        return { status: 'registered', label: 'Kayıtlı' };
    } else {
        if ((isLap && athleteLaps.length >= requiredLaps && requiredLaps > 0) || (!isLap && athleteLaps.length >= 1)) {
            return { status: 'finished', label: 'Bitirdi' };
        }
        if (athleteLaps.length > 0 || isClockRunning) {
            return { status: 'active', label: 'Yarışta' };
        }
        return { status: 'registered', label: 'Kayıtlı' };
    }
}

// --- Wave Start Correction ---
function getBaselineStartSeconds(data) {
    const times = data.categories
        .filter(c => c.start_time)
        .map(c => clockTimeToSeconds(c.start_time));
    return times.length > 0 ? Math.min(...times) : null;
}

function getRaceType(cfg) {
    if (!cfg) return 'turlu';
    if (cfg.is_time_trial) return 'zamana_karsi';
    const rt = String(cfg.race_type || '').trim().toLowerCase();
    if (rt === 'zamana karşı yarış' || rt === 'zamana karşı' || rt.includes('zamana karşı') || rt.includes('zamana karsi') || rt.includes('time trial')) {
        return 'zamana_karsi';
    }
    if (rt === 'tek geçiş yarış' || rt === 'tek geçiş' || rt.includes('tek geçiş') || rt.includes('tek gecis') || rt.includes('point to point') || cfg.is_lap_race === false) {
        return 'tek_gecis';
    }
    return 'turlu';
}

function isTimeTrialRace(cfg) {
    return getRaceType(cfg) === 'zamana_karsi';
}

function isLapBasedRace(cfg) {
    return getRaceType(cfg) === 'turlu';
}

function getAthleteStartTime(athlete) {
    if (athlete) {
        if (athlete.athlete_start_time && String(athlete.athlete_start_time).trim()) {
            return String(athlete.athlete_start_time).trim();
        }
        if (athlete.start_time && String(athlete.start_time).trim()) {
            return String(athlete.start_time).trim();
        }
    }
    return null;
}

function getCategoryOffsetSeconds(category, data) {
    if (!category) return 0.0;
    let offset = Number(category.start_interval || 0);
    if (offset === 0 && category.start_time && data && data.categories) {
        const baseline = getBaselineStartSeconds(data);
        if (baseline !== null) {
            const catSeconds = clockTimeToSeconds(category.start_time);
            const diff = catSeconds - baseline;
            if (diff > 0 && diff < 3600) {
                offset = diff;
            }
        }
    }
    return Math.max(0.0, offset);
}

function correctTime(rawTime, category, data, athlete = null) {
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = isTimeTrialRace(cfg);

    if (isTT && athlete) {
        const startTime = getAthleteStartTime(athlete);
        if (startTime) {
            const netSecs = TimeService.calculateNetTimeSeconds(rawTime, startTime);
            if (netSecs >= 0) {
                return secondsToTimeStr(netSecs, isTT);
            }
            return '-';
        }
        return '-';
    }

    const offset = getCategoryOffsetSeconds(category, data);
    const rawSeconds = timeStrToSeconds(rawTime);
    const correctedSeconds = Math.max(0.0, rawSeconds - offset);
    return secondsToTimeStr(correctedSeconds, isTT);
}

// --- Require Active Project Middleware ---
function requireActiveProject(req, res, next) {
    if (!ensureActiveProject()) {
        return res.status(400).json({ error: 'Açık bir yarış yok. Önce bir yarış açın veya oluşturun.' });
    }
    next();
}

app.use((req, res, next) => {
    try {
        const appState = getApplicationState();
        res.locals.appState = appState;
        res.locals.activeProject = appState.activeRace;
        res.locals.activeProjectName = appState.currentRaceName;
    } catch (e) {
        res.locals.appState = null;
        res.locals.activeProject = null;
        res.locals.activeProjectName = 'Aktif Yarış Yok';
    }
    next();
});

// ==========================================
// API ROUTES
// ==========================================

app.get('/api/state', (req, res) => {
    res.json(getApplicationState());
});

// --- Project API ---
app.get('/api/project', (req, res) => {
    ensureActiveProject();
    let active = null;
    if (activeProjectName) {
        const cfg = loadProjectConfig(activeProjectName) || { name: activeProjectName };
        active = {
            name: activeProjectName,
            race_type: cfg.race_type || '',
            organizer: cfg.organizer || '',
            city: cfg.city || '',
            race_date: cfg.race_date || '',
            start_time: cfg.start_time || '',
            description: cfg.description || '',
            is_lap_race: cfg.is_lap_race !== false,
            is_time_trial: Boolean(cfg.is_time_trial),
            has_subcategories: Boolean(cfg.has_subcategories),
            official_left_title: cfg.official_left_title || 'Finiş Hakemi',
            official_left_name: cfg.official_left_name || '',
            official_right_title: (!cfg.official_right_title || cfg.official_right_title === 'Baş Hakem') ? 'Yarış Komiseri' : cfg.official_right_title,
            official_right_name: cfg.official_right_name || '',
            logo_left: cfg.logo_left || null,
            logo_right: cfg.logo_right || null,
            active_file_path: cfg.active_file_path || null
        };
    }
    res.json({
        projects: listProjects(),
        recent: getRecentProjects(),
        active: active
    });
});

app.post('/api/project/create', (req, res) => {
    const data = req.body || {};
    let rawName = (data.name || '').trim();
    const val = validateProjectName(rawName);
    if (!val.valid) return res.status(400).json({ error: val.reason });
    const name = val.name;

    if (listProjects().includes(name)) {
        return res.status(400).json({ error: `'${name}' adında bir yarış zaten var` });
    }

    const isTT = Boolean(
        data.is_time_trial ||
        (data.race_type && (
            data.race_type.trim().toLowerCase() === 'zamana karşı yarış' ||
            data.race_type.trim().toLowerCase() === 'zamana karşı' ||
            data.race_type.trim().toLowerCase().includes('zamana karşı') ||
            data.race_type.trim().toLowerCase().includes('time trial')
        ))
    );

    const config = {
        name: name,
        race_type: data.race_type || '',
        organizer: data.organizer || '',
        city: data.city || '',
        race_date: data.race_date || '',
        start_time: data.start_time || '',
        description: data.description || '',
        is_lap_race: isTT ? false : (data.is_lap_race !== false),
        is_time_trial: isTT,
        has_subcategories: Boolean(data.has_subcategories),
        official_left_title: data.official_left_title || 'Finiş Hakemi',
        official_left_name: data.official_left_name || '',
        official_right_title: (!data.official_right_title || data.official_right_title === 'Baş Hakem') ? 'Yarış Komiseri' : data.official_right_title,
        official_right_name: data.official_right_name || '',
        logo_left: data.logo_left || null,
        logo_right: data.logo_right || null,
        active_file_path: data.file_path || null
    };

    saveProjectConfig(name, config);
    saveProjectData(name, {
        nextCategoryId: 1,
        nextSubcategoryId: 1,
        nextAthleteId: 1,
        nextLapId: 1,
        categories: [],
        athletes: [],
        laps: []
    });

    activeProjectName = name;
    addRecentProject(name);

    if (config.active_file_path) {
        try {
            createUmutPackage({
                config,
                data: loadProjectData(name),
                clock: loadClockState(name),
                projectDir: getProjectDir(name)
            }, config.active_file_path);
        } catch (e) {}
    }

    res.status(201).json(config);
});

app.post('/api/project/open', (req, res) => {
    const rawName = (req.body?.name || '').trim();
    const val = validateProjectName(rawName);
    if (!val.valid || !listProjects().includes(val.name)) {
        return res.status(400).json({ error: `'${rawName}' adında bir yarış bulunamadı` });
    }
    const name = val.name;
    activeProjectName = name;
    addRecentProject(name);
    const cfg = loadProjectConfig(name) || { name: name };
    res.json(cfg);
});

app.post('/api/project/open-umut', upload.single('file'), (req, res) => {
    try {
        let filePath = req.body?.file_path;
        let source = null;

        if (req.file && req.file.buffer) {
            source = req.file.buffer;
        } else if (filePath && fs.existsSync(filePath)) {
            source = filePath;
        } else {
            return res.status(400).json({ error: '.umut dosyası bulunamadı veya yüklenmedi.' });
        }

        const tempFolder = path.join(INSTANCE_DIR, `temp_umut_${Date.now()}`);
        const { config, data, clock, manifest } = extractUmutPackage(source, tempFolder);

        const authoritativeRaceName = (config.name || config.race_name || manifest?.race_name || 'Yarış').trim();
        const val = validateProjectName(authoritativeRaceName);
        const targetName = val.valid ? val.name : (filePath ? path.basename(filePath, '.umut') : `Yaris_${Date.now()}`);

        const projectDir = getProjectDir(targetName);
        if (fs.existsSync(projectDir)) {
            fs.rmSync(projectDir, { recursive: true, force: true });
        }

        fs.cpSync(tempFolder, projectDir, { recursive: true });
        fs.rmSync(tempFolder, { recursive: true, force: true });

        const updatedConfig = { ...config, name: authoritativeRaceName || targetName };
        if (filePath) {
            updatedConfig.active_file_path = filePath;
        }

        saveProjectConfig(targetName, updatedConfig);
        if (data) saveProjectData(targetName, data);
        if (clock) saveClockState(targetName, clock);

        activeProjectName = targetName;
        addRecentProject(targetName);

        res.json({ success: true, active: updatedConfig, file_path: updatedConfig.active_file_path || null });
    } catch (e) {
        res.status(400).json({ error: e.message || '.umut dosyası açılırken hata oluştu.' });
    }
});

app.post('/api/project/close', (req, res) => {
    activeProjectName = null;
    res.json({ success: true });
});

app.delete('/api/project/:name', (req, res) => {
    const rawName = req.params.name;
    const val = validateProjectName(rawName);
    if (!val.valid) {
        return res.status(400).json({ error: val.reason });
    }
    if (!listProjects().includes(val.name)) {
        return res.status(404).json({ error: `'${rawName}' adında bir yarış bulunamadı` });
    }
    const name = val.name;
    if (activeProjectName === name) activeProjectName = null;
    deleteDbRace(name);
    const dir = getProjectDir(name);
    if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    res.json({ success: true });
});

app.post('/api/project/:name/duplicate', (req, res) => {
    const sourceNameVal = validateProjectName(req.params.name);
    if (!sourceNameVal.valid) return res.status(400).json({ error: sourceNameVal.reason });
    const sourceName = sourceNameVal.name;

    const newNameVal = validateProjectName(req.body?.new_name);
    if (!newNameVal.valid) return res.status(400).json({ error: newNameVal.reason });
    const newName = newNameVal.name;

    if (listProjects().includes(newName)) {
        return res.status(400).json({ error: `'${newName}' adında bir yarış zaten var` });
    }

    try {
        duplicateDbRace(sourceName, newName);
    } catch (e) {
        return res.status(400).json({ error: e.message || 'Yarış kopyalanamadı' });
    }

    const sourceDir = getProjectDir(sourceName);
    const newDir = getProjectDir(newName);
    if (fs.existsSync(sourceDir)) {
        fs.cpSync(sourceDir, newDir, { recursive: true });
    }

    const cfg = loadProjectConfig(newName) || {};
    cfg.name = newName;
    delete cfg.active_file_path; // clear active file path for duplicated race
    saveProjectConfig(newName, cfg);
    res.status(201).json(cfg);
});

app.post('/api/project/save-umut', requireActiveProject, (req, res) => {
    try {
        const cfg = loadProjectConfig(activeProjectName);
        if (!cfg) return res.status(400).json({ error: 'Açık yarış bulunamadı.' });

        const targetPath = req.body?.file_path || cfg.active_file_path;
        if (!targetPath) {
            return res.json({ success: true, needs_save_as: true, message: 'Lütfen yarışı kaydetmek için bir dosya konumu seçin.' });
        }

        cfg.active_file_path = targetPath;
        saveProjectConfig(activeProjectName, cfg);

        const data = loadProjectData(activeProjectName);
        const clock = loadClockState(activeProjectName);
        const projectDir = getProjectDir(activeProjectName);

        const savedPath = createUmutPackage({ config: cfg, data, clock, projectDir }, targetPath);
        res.json({ success: true, file_path: savedPath, message: `Yarış '${savedPath}' dosyasına kaydedildi.` });
    } catch (e) {
        res.status(500).json({ error: e.message || 'Yarış kaydedilirken hata oluştu.' });
    }
});

app.post('/api/project/save-as', requireActiveProject, (req, res) => {
    try {
        const cfg = loadProjectConfig(activeProjectName) || {};
        let rawPath = (req.body?.file_path || '').trim();
        let newName = (req.body?.new_name || '').trim();

        if (!rawPath && newName) {
            const val = validateProjectName(newName);
            if (!val.valid) return res.status(400).json({ error: val.reason });
            rawPath = path.join(getProjectDir(val.name), `${val.name}.umut`);
        }

        if (!rawPath) {
            return res.status(400).json({ error: 'Kaydedilecek dosya yolu belirtilmedi.' });
        }

        if (!rawPath.toLowerCase().endsWith('.umut')) {
            rawPath += '.umut';
        }

        // The authoritative race name is preserved in cfg.name from Yarış Yönetimi.
        // The filesystem filename must NEVER overwrite the race title.
        cfg.active_file_path = rawPath;

        saveProjectConfig(activeProjectName, cfg);

        const data = loadProjectData(activeProjectName);
        const clock = loadClockState(activeProjectName);
        const projectDir = getProjectDir(activeProjectName);

        const savedPath = createUmutPackage({ config: cfg, data, clock, projectDir }, rawPath);

        res.status(201).json({ success: true, file_path: savedPath, name: cfg.name, active: cfg });
    } catch (e) {
        res.status(500).json({ error: e.message || 'Farklı kaydetme işlemi başarısız.' });
    }
});

app.put('/api/project/:name/settings', (req, res) => {
    const oldNameVal = validateProjectName(req.params.name);
    if (!oldNameVal.valid) return res.status(400).json({ error: oldNameVal.reason });
    const oldName = oldNameVal.name;

    const cfg = loadProjectConfig(oldName);
    if (!cfg) return res.status(400).json({ error: `'${oldName}' adında bir yarış bulunamadı` });

    const data = req.body || {};
    let targetName = oldName;

    // Check if renaming
    if (data.name && data.name.trim() && data.name.trim() !== oldName) {
        const newNameVal = validateProjectName(data.name.trim());
        if (!newNameVal.valid) return res.status(400).json({ error: newNameVal.reason });
        const newName = newNameVal.name;

        if (listProjects().includes(newName)) {
            return res.status(400).json({ error: `'${newName}' adında bir yarış zaten var` });
        }

        renameDbRace(oldName, newName);

        const oldDir = getProjectDir(oldName);
        const newDir = getProjectDir(newName);
        if (fs.existsSync(oldDir)) {
            fs.renameSync(oldDir, newDir);
        }
        targetName = newName;

        if (activeProjectName === oldName) {
            activeProjectName = newName;
        }
        addRecentProject(newName);
    }

    Object.keys(data).forEach(key => {
        cfg[key] = data[key];
    });
    if (data.has_subcategories !== undefined) {
        cfg.has_subcategories = Boolean(data.has_subcategories);
    }
    const isTT = isTimeTrialRace(cfg);
    if (isTT) {
        cfg.is_time_trial = true;
        cfg.is_lap_race = false;
    }
    cfg.name = targetName;
    saveProjectConfig(targetName, cfg);
    res.json(cfg);
});

// --- Dedicated SQLite Database Endpoints ---
app.get('/api/database/status', (req, res) => {
    try {
        const stats = getDatabaseStats();
        const integrity = checkDatabaseIntegrity();
        res.json({
            success: true,
            stats,
            integrity,
            database_path: getDatabasePath()
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/database/backup', (req, res) => {
    try {
        const targetPath = req.body?.destination_path;
        const backupFile = backupSqliteDatabase(targetPath);
        res.json({
            success: true,
            backup_file: path.basename(backupFile),
            backup_path: backupFile,
            message: `SQLite veritabanı yedeği alındı: ${backupFile}`
        });
    } catch (e) {
        res.status(500).json({ error: e.message || 'Veritabanı yedeği alınamadı' });
    }
});

app.post('/api/database/restore', (req, res) => {
    try {
        const sourcePath = req.body?.source_path;
        if (!sourcePath) return res.status(400).json({ error: 'Geri yüklenecek veritabanı dosya yolu belirtilmedi.' });
        restoreSqliteDatabase(sourcePath);
        res.json({
            success: true,
            message: 'SQLite veritabanı başarıyla geri yüklendi.'
        });
    } catch (e) {
        res.status(500).json({ error: e.message || 'Veritabanı geri yüklenemedi' });
    }
});

app.get('/api/database/integrity-check', (req, res) => {
    try {
        const result = checkDatabaseIntegrity();
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.post('/api/project/backup', requireActiveProject, (req, res) => {
    try {
        const cfg = loadProjectConfig(activeProjectName);
        if (!cfg || !cfg.active_file_path) {
            return res.status(400).json({ error: 'Önce yarışı kaydedin.' });
        }

        const activeFilePath = cfg.active_file_path;
        const raceDir = path.dirname(activeFilePath);
        if (!fs.existsSync(raceDir)) {
            return res.status(400).json({ error: 'Önce yarışı kaydedin.' });
        }

        const backupDir = path.join(raceDir, 'backup');
        if (!fs.existsSync(backupDir)) {
            fs.mkdirSync(backupDir, { recursive: true });
        }

        const ext = path.extname(activeFilePath) || '.umut';
        const baseName = path.basename(activeFilePath, ext);
        const dateStr = TimeService.formatISO().replace(/[:.]/g, '-').replace('T', '_');
        const backupFilename = `${baseName}_${dateStr}.umut`;
        const backupFilePath = path.join(backupDir, backupFilename);

        const data = loadProjectData(activeProjectName);
        const clock = loadClockState(activeProjectName);
        const projectDir = getProjectDir(activeProjectName);

        createUmutPackage({ config: cfg, data, clock, projectDir }, backupFilePath);

        res.status(201).json({
            success: true,
            backup_file: backupFilename,
            backup_path: backupFilePath,
            message: `Yedek başarıyla oluşturuldu: ${backupFilePath}`
        });
    } catch (e) {
        res.status(500).json({ error: e.message || 'Yedek oluşturulurken hata oluştu.' });
    }
});

app.get('/api/project/:name/backups', (req, res) => {
    const nameVal = validateProjectName(req.params.name);
    if (!nameVal.valid) return res.status(400).json({ error: nameVal.reason });
    const name = nameVal.name;

    const cfg = loadProjectConfig(name);
    const backups = [];

    if (cfg && cfg.active_file_path) {
        const raceDir = path.dirname(cfg.active_file_path);
        const extBackupDir = path.join(raceDir, 'backup');
        if (fs.existsSync(extBackupDir)) {
            const extFiles = fs.readdirSync(extBackupDir).filter(f => f.toLowerCase().endsWith('.umut') || f.endsWith('.json'));
            backups.push(...extFiles);
        }
    }

    const localBackupsDir = path.join(getProjectDir(name), 'backups');
    if (fs.existsSync(localBackupsDir)) {
        const localFiles = fs.readdirSync(localBackupsDir).filter(f => f.toLowerCase().endsWith('.umut') || f.endsWith('.json'));
        localFiles.forEach(f => {
            if (!backups.includes(f)) backups.push(f);
        });
    }

    res.json({ backups });
});

app.post('/api/project/:name/restore', (req, res) => {
    const nameVal = validateProjectName(req.params.name);
    if (!nameVal.valid) return res.status(400).json({ error: nameVal.reason });
    const name = nameVal.name;

    const backupFilename = req.body?.backup_filename;
    if (!backupFilename) return res.status(400).json({ error: 'Yedek dosya adı belirtilmedi' });

    try {
        const cfg = loadProjectConfig(name);
        let backupPath = null;

        if (cfg && cfg.active_file_path) {
            const extBackupPath = path.join(path.dirname(cfg.active_file_path), 'backup', backupFilename);
            if (fs.existsSync(extBackupPath)) backupPath = extBackupPath;
        }

        if (!backupPath) {
            const localBackupPath = path.join(getProjectDir(name), 'backups', backupFilename);
            if (fs.existsSync(localBackupPath)) backupPath = localBackupPath;
        }

        if (!backupPath || !fs.existsSync(backupPath)) {
            return res.status(400).json({ error: `'${backupFilename}' yedeği bulunamadı` });
        }

        if (backupFilename.toLowerCase().endsWith('.umut')) {
            const targetDir = getProjectDir(name);
            extractUmutPackage(backupPath, targetDir);
        } else {
            const content = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
            if (content.config) saveProjectConfig(name, content.config);
            if (content.data) saveProjectData(name, content.data);
        }

        res.json({ success: true, message: 'Yedek geri yüklendi.' });
    } catch (e) {
        res.status(400).json({ error: e.message || 'Yedek dosyası okunamadı' });
    }
});

app.get('/api/project/download-umut', requireActiveProject, (req, res) => {
    try {
        const config = loadProjectConfig(activeProjectName);
        const data = loadProjectData(activeProjectName);
        const clock = loadClockState(activeProjectName);
        const projectDir = getProjectDir(activeProjectName);

        const umutBuffer = buildUmutBuffer({ config, data, clock, projectDir });
        const safeName = (config.name || 'race').replace(/[^a-zA-Z0-9_-]/g, '_');

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}.umut"`);
        res.send(umutBuffer);
    } catch (e) {
        res.status(500).json({ error: '.umut indirme hatası: ' + e.message });
    }
});

// --- Categories API ---
function normalizeCategory(c, isLap = true) {
    const numLaps = c.number_of_laps !== undefined && c.number_of_laps !== null ? parseInt(c.number_of_laps, 10) : parseInt(c.laps || 1, 10);
    const lapDist = c.lap_distance_km !== undefined && c.lap_distance_km !== null ? parseFloat(c.lap_distance_km) : null;
    const firstDiff = Boolean(c.first_lap_different);
    const firstDist = c.first_lap_distance_km !== undefined && c.first_lap_distance_km !== null ? parseFloat(c.first_lap_distance_km) : null;
    let totDist = c.total_distance_km !== undefined && c.total_distance_km !== null ? parseFloat(c.total_distance_km) : 0;

    if (!totDist || totDist <= 0) {
        if (lapDist && lapDist > 0) {
            totDist = (firstDiff && firstDist && firstDist > 0)
                ? (firstDist + Math.max(0, numLaps - 1) * lapDist)
                : (numLaps * lapDist);
        }
    }

    const subcategories = Array.isArray(c.subcategories)
        ? c.subcategories.map(s => ({
            id: Number(s.id),
            name: String(s.name || '').trim(),
            sort_order: s.sort_order || 0
        })).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
        : [];

    return {
        ...c,
        number_of_laps: isLap ? numLaps : null,
        laps: numLaps,
        lap_distance_km: isLap ? lapDist : null,
        first_lap_different: isLap ? firstDiff : false,
        first_lap_distance_km: (isLap && firstDiff) ? firstDist : null,
        total_distance_km: parseFloat((totDist || 0).toFixed(2)),
        subcategories: subcategories
    };
}

app.get('/api/categories', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const isLap = config ? (config.is_lap_race !== false) : true;
    const sorted = [...data.categories].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    res.json(sorted.map(c => normalizeCategory(c, isLap)));
});

app.post('/api/categories', requireActiveProject, (req, res) => {
    const body = req.body || {};
    const name = (body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Kategori adı zorunludur' });

    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const isLap = config ? (config.is_lap_race !== false) : true;

    if (data.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
        return res.status(400).json({ error: `'${name}' adında bir kategori zaten var` });
    }

    const numLaps = isLap ? Math.max(1, parseInt(body.number_of_laps || body.laps || 1, 10)) : 1;
    const lapDist = isLap ? parseFloat(body.lap_distance_km || 0) : null;
    const firstDiff = isLap ? Boolean(body.first_lap_different) : false;
    const firstDist = (isLap && firstDiff) ? parseFloat(body.first_lap_distance_km || 0) : null;

    let totDist = 0;
    if (isLap) {
        if (!lapDist || lapDist <= 0) return res.status(400).json({ error: 'Tur mesafesi 0\'dan büyük olmalıdır' });
        if (firstDiff && (!firstDist || firstDist <= 0)) return res.status(400).json({ error: 'İlk tur mesafesi 0\'dan büyük olmalıdır' });

        totDist = firstDiff ? (firstDist + Math.max(0, numLaps - 1) * lapDist) : (numLaps * lapDist);
    } else {
        totDist = parseFloat(body.total_distance_km || 0);
        if (!totDist || totDist <= 0) return res.status(400).json({ error: 'Toplam mesafe 0\'dan büyük olmalıdır' });
    }

    totDist = parseFloat(totDist.toFixed(2));

    const assignedColor = (body.color && typeof body.color === 'string' && HEX_COLOR_REGEX.test(body.color.trim()))
        ? body.color.trim()
        : getNextCategoryColor(data.categories);

    const category = {
        id: data.nextCategoryId++,
        name: name,
        sort_order: data.categories.length,
        number_of_laps: isLap ? numLaps : null,
        laps: numLaps,
        start_time: body.start_time || null,
        start_interval: parseInt(body.start_interval || 0, 10),
        color: assignedColor,
        notes: body.notes || '',
        lap_distance_km: lapDist,
        first_lap_different: firstDiff,
        first_lap_distance_km: firstDist,
        total_distance_km: totDist,
        subcategories: []
    };

    data.categories.push(category);
    saveProjectData(activeProjectName, data);
    res.status(201).json(normalizeCategory(category, isLap));
});

app.put('/api/categories/:id', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const isLap = config ? (config.is_lap_race !== false) : true;

    const idx = data.categories.findIndex(c => c.id === catId);
    if (idx === -1) return res.status(404).json({ error: 'Kategori bulunamadı' });

    const body = req.body || {};
    const cat = data.categories[idx];

    if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (!name) return res.status(400).json({ error: 'Kategori adı zorunludur' });
        const existing = data.categories.find(c => c.name.toLowerCase() === name.toLowerCase() && c.id !== catId);
        if (existing) return res.status(400).json({ error: `'${name}' adında bir kategori zaten var` });
        cat.name = name;
    }

    if (body.start_time !== undefined) cat.start_time = body.start_time || null;
    if (body.start_interval !== undefined) cat.start_interval = parseInt(body.start_interval || 0, 10);
    if (body.color !== undefined) {
        if (typeof body.color === 'string' && HEX_COLOR_REGEX.test(body.color.trim())) {
            cat.color = body.color.trim();
        } else {
            cat.color = getNextCategoryColor(data.categories.filter(c => c.id !== catId));
        }
    }
    if (body.notes !== undefined) cat.notes = body.notes;

    if (isLap) {
        const numLaps = body.number_of_laps !== undefined || body.laps !== undefined
            ? Math.max(1, parseInt(body.number_of_laps || body.laps || 1, 10))
            : (cat.number_of_laps || cat.laps || 1);

        const lapDist = body.lap_distance_km !== undefined
            ? parseFloat(body.lap_distance_km || 0)
            : (cat.lap_distance_km || 0);

        const firstDiff = body.first_lap_different !== undefined
            ? Boolean(body.first_lap_different)
            : Boolean(cat.first_lap_different);

        const firstDist = body.first_lap_distance_km !== undefined
            ? parseFloat(body.first_lap_distance_km || 0)
            : (cat.first_lap_distance_km || 0);

        if (!lapDist || lapDist <= 0) return res.status(400).json({ error: 'Tur mesafesi 0\'dan büyük olmalıdır' });
        if (firstDiff && (!firstDist || firstDist <= 0)) return res.status(400).json({ error: 'İlk tur mesafesi 0\'dan büyük olmalıdır' });

        const totDist = firstDiff ? (firstDist + Math.max(0, numLaps - 1) * lapDist) : (numLaps * lapDist);

        cat.number_of_laps = numLaps;
        cat.laps = numLaps;
        cat.lap_distance_km = lapDist;
        cat.first_lap_different = firstDiff;
        cat.first_lap_distance_km = firstDiff ? firstDist : null;
        cat.total_distance_km = parseFloat(totDist.toFixed(2));
    } else {
        const totDist = body.total_distance_km !== undefined
            ? parseFloat(body.total_distance_km || 0)
            : (cat.total_distance_km || 0);

        if (!totDist || totDist <= 0) return res.status(400).json({ error: 'Toplam mesafe 0\'dan büyük olmalıdır' });

        cat.number_of_laps = null;
        cat.laps = 1;
        cat.lap_distance_km = null;
        cat.first_lap_different = false;
        cat.first_lap_distance_km = null;
        cat.total_distance_km = parseFloat(totDist.toFixed(2));
    }

    // Immediately recalculate athlete finish states with new category configuration
    data.athletes.forEach(athlete => {
        recalculateAthleteState(athlete.id, data);
    });

    saveProjectData(activeProjectName, data);
    res.json(normalizeCategory(cat, isLap));
});

// --- Subcategories Endpoints ---
app.post('/api/categories/:id/subcategories', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const cat = data.categories.find(c => c.id === catId);
    if (!cat) return res.status(404).json({ error: 'Ana kategori bulunamadı' });

    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Alt kategori adı zorunludur' });

    if (!Array.isArray(cat.subcategories)) {
        cat.subcategories = [];
    }

    if (cat.subcategories.some(s => (s.name || '').trim().toLowerCase() === name.toLowerCase())) {
        return res.status(400).json({ error: `'${name}' adında bir alt kategori bu kategoride zaten var` });
    }

    if (!data.nextSubcategoryId) data.nextSubcategoryId = 1;
    const subcategory = {
        id: data.nextSubcategoryId++,
        name: name,
        sort_order: cat.subcategories.length
    };

    cat.subcategories.push(subcategory);
    saveProjectData(activeProjectName, data);

    const config = loadProjectConfig(activeProjectName);
    if (config && !config.has_subcategories) {
        config.has_subcategories = true;
        saveProjectConfig(activeProjectName, config);
    }

    res.status(201).json({
        success: true,
        subcategory,
        category: normalizeCategory(cat, true)
    });
});

app.put('/api/categories/:id/subcategories/:subId', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const subId = Number(req.params.subId);
    const newParentId = req.body?.new_parent_id ? Number(req.body.new_parent_id) : catId;
    const data = loadProjectData(activeProjectName);
    const cat = data.categories.find(c => c.id === catId);
    if (!cat) return res.status(404).json({ error: 'Ana kategori bulunamadı' });

    if (!Array.isArray(cat.subcategories)) cat.subcategories = [];
    const subIdx = cat.subcategories.findIndex(s => s.id === subId);
    if (subIdx === -1) return res.status(404).json({ error: 'Alt kategori bulunamadı' });
    const sub = cat.subcategories[subIdx];

    const name = (req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Alt kategori adı zorunludur' });

    const targetCat = (newParentId !== catId) ? data.categories.find(c => c.id === newParentId) : cat;
    if (!targetCat) return res.status(404).json({ error: 'Yeni ana kategori bulunamadı' });
    if (!Array.isArray(targetCat.subcategories)) targetCat.subcategories = [];

    const duplicate = targetCat.subcategories.find(s => s.id !== subId && (s.name || '').trim().toLowerCase() === name.toLowerCase());
    if (duplicate) {
        return res.status(400).json({ error: `'${name}' adında bir alt kategori bu kategoride zaten var` });
    }

    sub.name = name;

    if (newParentId !== catId) {
        cat.subcategories.splice(subIdx, 1);
        sub.sort_order = targetCat.subcategories.length;
        targetCat.subcategories.push(sub);

        // Update athletes previously assigned to this subcategory
        data.athletes.forEach(a => {
            if (a.subcategory_id === subId) {
                a.category_id = newParentId;
            }
        });
    }

    saveProjectData(activeProjectName, data);

    res.json({
        success: true,
        subcategory: sub,
        category: normalizeCategory(targetCat, true)
    });
});

app.delete('/api/categories/:id/subcategories/:subId', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const subId = Number(req.params.subId);
    const data = loadProjectData(activeProjectName);
    const cat = data.categories.find(c => c.id === catId);
    if (!cat) return res.status(404).json({ error: 'Ana kategori bulunamadı' });

    if (!Array.isArray(cat.subcategories)) cat.subcategories = [];
    const subExists = cat.subcategories.some(s => s.id === subId);
    if (!subExists) return res.status(404).json({ error: 'Alt kategori bulunamadı' });

    cat.subcategories = cat.subcategories.filter(s => s.id !== subId);

    // Clear subcategory_id for athletes assigned to this subcategory
    data.athletes.forEach(a => {
        if (a.category_id === catId && a.subcategory_id === subId) {
            a.subcategory_id = null;
        }
    });

    saveProjectData(activeProjectName, data);
    res.json({ success: true, category: normalizeCategory(cat, true) });
});

app.post('/api/categories/:id/note', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const idx = data.categories.findIndex(c => c.id === catId);
    if (idx === -1) return res.status(404).json({ error: 'Kategori bulunamadı' });

    const notes = req.body.notes != null ? String(req.body.notes).trim() : '';
    data.categories[idx].notes = notes;
    saveProjectData(activeProjectName, data);

    res.json({ success: true, notes });
});

app.delete('/api/categories/:id', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const exists = data.categories.some(c => c.id === catId);
    if (!exists) return res.status(404).json({ error: 'Kategori bulunamadı' });

    data.categories = data.categories.filter(c => c.id !== catId);
    sanitizeProjectData(data);
    data.athletes.forEach(athlete => {
        recalculateAthleteState(athlete.id, data);
    });
    saveProjectData(activeProjectName, data);
    res.json({ success: true });
});

app.post('/api/categories/reorder', requireActiveProject, (req, res) => {
    const orderedIds = req.body?.ordered_ids || [];
    const data = loadProjectData(activeProjectName);
    orderedIds.forEach((id, index) => {
        const cat = data.categories.find(c => c.id === id);
        if (cat) cat.sort_order = index;
    });
    saveProjectData(activeProjectName, data);
    res.json({ success: true });
});

// --- Athletes API ---
app.get('/api/athletes', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const search = (req.query.search || '').toLowerCase().trim();
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const subcategoryId = req.query.subcategory_id ? Number(req.query.subcategory_id) : null;
    const teamParam = (req.query.team || '').toLowerCase().trim();

    let list = data.athletes.map(a => {
        const cat = data.categories.find(c => c.id === a.category_id);
        const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === a.subcategory_id) : null;
        const athleteLaps = data.laps.filter(l => l.athlete_id === a.id && !l.removed);
        const hasActivity = athleteLaps.length > 0 || a.status !== 'registered';
        return {
            ...a,
            category: cat ? cat.name : null,
            category_name: cat ? cat.name : null,
            category_id: a.category_id || null,
            subcategory: sub ? sub.name : null,
            subcategory_name: sub ? sub.name : null,
            subcategory_id: a.subcategory_id || null,
            print_start_time: a.print_start_time || a.saat || null,
            saat: a.print_start_time || a.saat || null,
            has_activity: hasActivity,
            is_unknown: Boolean(a.is_unknown || a.first_name === 'Unknown' || (cat && cat.name === 'Unknown'))
        };
    });

    if (categoryId) {
        list = list.filter(a => a.category_id === categoryId);
    }

    if (subcategoryId) {
        list = list.filter(a => a.subcategory_id === subcategoryId);
    }

    if (teamParam) {
        list = list.filter(a => (a.team || '').toLowerCase().trim() === teamParam);
    }

    if (search) {
        list = list.filter(a => {
            const bib = String(a.bib_number || '');
            const fn = (a.first_name || '').toLowerCase();
            const ln = (a.last_name || '').toLowerCase();
            const full = `${fn} ${ln}`;
            const lic = (a.license_number || '').toLowerCase();
            const team = (a.team || '').toLowerCase();
            const catName = (a.category_name || '').toLowerCase();
            const subName = (a.subcategory_name || '').toLowerCase();
            return bib.includes(search) || fn.includes(search) || ln.includes(search) || full.includes(search) || lic.includes(search) || team.includes(search) || catName.includes(search) || subName.includes(search);
        });
    }

    res.json(list);
});

app.get('/api/athlete/:bib_number', requireActiveProject, (req, res) => {
    const bib = Number(req.params.bib_number);
    const data = loadProjectData(activeProjectName);
    const athlete = data.athletes.find(a => a.bib_number === bib);
    if (!athlete) return res.status(404).json({ error: 'Sporcu bulunamadı' });

    const cat = data.categories.find(c => c.id === athlete.category_id);
    const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === athlete.subcategory_id) : null;
    res.json({
        ...athlete,
        category: cat ? cat.name : null,
        category_name: cat ? cat.name : null,
        category_id: athlete.category_id || null,
        subcategory: sub ? sub.name : null,
        subcategory_name: sub ? sub.name : null,
        subcategory_id: athlete.subcategory_id || null,
        print_start_time: athlete.print_start_time || athlete.saat || null,
        saat: athlete.print_start_time || athlete.saat || null
    });
});

app.post('/api/athletes', requireActiveProject, (req, res) => {
    const body = req.body || {};
    const bib = Number(body.bib_number);
    if (isNaN(bib) || bib <= 0) return res.status(400).json({ error: 'Kulüp/Yarış numarası pozitif tam sayı olmalıdır' });

    const fn = (body.first_name || '').trim();
    const ln = (body.last_name || '').trim();
    if (!fn || !ln) return res.status(400).json({ error: 'Ad ve soyad zorunludur' });

    const data = loadProjectData(activeProjectName);
    if (data.athletes.some(a => a.bib_number === bib)) {
        return res.status(400).json({ error: `${bib} numarası zaten kullanılıyor` });
    }

    const normChipNumber = normalizeChipValue(body.chip_number);
    const normChipId = normalizeChipValue(body.chip_id);

    if (normChipId !== '-' && data.athletes.some(a => a.chip_id === normChipId)) {
        return res.status(400).json({ error: `'${normChipId}' çip numarası zaten kullanılıyor` });
    }

    let catId = body.category_id ? Number(body.category_id) : null;
    if (!catId || !data.categories.some(c => c.id === catId)) {
        catId = data.categories.length > 0 ? data.categories[0].id : null;
    }

    const cat = catId ? data.categories.find(c => c.id === catId) : null;
    let subId = body.subcategory_id ? Number(body.subcategory_id) : null;
    if (subId && cat && Array.isArray(cat.subcategories)) {
        if (!cat.subcategories.some(s => s.id === subId)) {
            subId = null;
        }
    } else {
        subId = null;
    }

    const athlete = {
        id: data.nextAthleteId++,
        bib_number: bib,
        first_name: fn,
        last_name: ln,
        gender: parseAthleteGenderField(body.gender),
        license_number: parseAthleteStringField(body.license_number),
        team: parseAthleteStringField(body.team),
        birth_year: (body.birth_year && !isNaN(Number(body.birth_year)) && Number(body.birth_year) > 0) ? Number(body.birth_year) : null,
        chip_number: normChipNumber,
        chip_id: normChipId,
        athlete_start_time: parseAthleteStringField(body.athlete_start_time),
        print_start_time: parseAthleteStringField(body.print_start_time || body.saat),
        category_id: catId,
        subcategory_id: subId,
        status: 'registered',
        notes: body.notes || ''
    };

    data.athletes.push(athlete);
    saveProjectData(activeProjectName, data);

    const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === athlete.subcategory_id) : null;
    res.status(201).json({
        ...athlete,
        category: cat ? cat.name : null,
        category_name: cat ? cat.name : null,
        category_id: catId,
        subcategory: sub ? sub.name : null,
        subcategory_name: sub ? sub.name : null,
        subcategory_id: subId
    });
});

app.put('/api/athletes/:id', requireActiveProject, (req, res) => {
    const athleteId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const idx = data.athletes.findIndex(a => a.id === athleteId);
    if (idx === -1) return res.status(400).json({ error: 'Sporcu bulunamadı' });

    const body = req.body || {};
    if (body.bib_number !== undefined) {
        const bib = Number(body.bib_number);
        if (isNaN(bib) || bib <= 0) return res.status(400).json({ error: 'Numara pozitif tam sayı olmalıdır' });
        if (data.athletes.some(a => a.bib_number === bib && a.id !== athleteId)) {
            return res.status(400).json({ error: `${bib} numarası zaten kullanılıyor` });
        }
        data.athletes[idx].bib_number = bib;
    }
    if (body.first_name !== undefined) {
        const fn = parseAthleteStringField(body.first_name);
        if (!fn) return res.status(400).json({ error: 'Ad zorunludur' });
        data.athletes[idx].first_name = fn;
    }
    if (body.last_name !== undefined) {
        const ln = parseAthleteStringField(body.last_name);
        if (!ln) return res.status(400).json({ error: 'Soyad zorunludur' });
        data.athletes[idx].last_name = ln;
    }
    if (body.gender !== undefined) data.athletes[idx].gender = parseAthleteGenderField(body.gender);
    if (body.license_number !== undefined) data.athletes[idx].license_number = parseAthleteStringField(body.license_number);
    if (body.team !== undefined) data.athletes[idx].team = parseAthleteStringField(body.team);
    if (body.birth_year !== undefined) {
        data.athletes[idx].birth_year = (body.birth_year && !isNaN(Number(body.birth_year)) && Number(body.birth_year) > 0) ? Number(body.birth_year) : null;
    }
    if (body.chip_number !== undefined) {
        data.athletes[idx].chip_number = normalizeChipValue(body.chip_number);
    }
    if (body.chip_id !== undefined) {
        const normChipId = normalizeChipValue(body.chip_id);
        if (normChipId !== '-' && data.athletes.some(a => a.chip_id === normChipId && a.id !== athleteId)) {
            return res.status(400).json({ error: `'${normChipId}' çip numarası zaten kullanılıyor` });
        }
        data.athletes[idx].chip_id = normChipId;
    }
    if (body.athlete_start_time !== undefined) data.athletes[idx].athlete_start_time = parseAthleteStringField(body.athlete_start_time);
    if (body.print_start_time !== undefined || body.saat !== undefined) {
        data.athletes[idx].print_start_time = parseAthleteStringField(body.print_start_time !== undefined ? body.print_start_time : body.saat);
    }
    if (body.category_id !== undefined) {
        let catId = body.category_id ? Number(body.category_id) : null;
        if (!catId || !data.categories.some(c => c.id === catId)) {
            catId = data.categories.length > 0 ? data.categories[0].id : null;
        }
        data.athletes[idx].category_id = catId;
    }
    if (body.subcategory_id !== undefined) {
        let subId = body.subcategory_id ? Number(body.subcategory_id) : null;
        const currentCat = data.categories.find(c => c.id === data.athletes[idx].category_id);
        if (subId && currentCat && Array.isArray(currentCat.subcategories)) {
            if (!currentCat.subcategories.some(s => s.id === subId)) {
                subId = null;
            }
        } else {
            subId = null;
        }
        data.athletes[idx].subcategory_id = subId;
    }
    if (body.notes !== undefined) data.athletes[idx].notes = body.notes;

    recalculateAthleteState(athleteId, data);
    saveProjectData(activeProjectName, data);

    const cat = data.categories.find(c => c.id === data.athletes[idx].category_id);
    const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === data.athletes[idx].subcategory_id) : null;
    res.json({
        ...data.athletes[idx],
        category: cat ? cat.name : null,
        category_name: cat ? cat.name : null,
        category_id: data.athletes[idx].category_id,
        subcategory: sub ? sub.name : null,
        subcategory_name: sub ? sub.name : null,
        subcategory_id: data.athletes[idx].subcategory_id,
        print_start_time: data.athletes[idx].print_start_time || data.athletes[idx].saat || null,
        saat: data.athletes[idx].print_start_time || data.athletes[idx].saat || null
    });
});

app.delete('/api/athletes/all', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const prevCount = (data.athletes || []).length;
    data.athletes = [];
    data.laps = [];
    saveProjectData(activeProjectName, data);
    res.json({ success: true, deletedCount: prevCount });
});

app.delete('/api/athletes', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const prevCount = (data.athletes || []).length;
    data.athletes = [];
    data.laps = [];
    saveProjectData(activeProjectName, data);
    res.json({ success: true, deletedCount: prevCount });
});

app.delete('/api/athletes/:id', requireActiveProject, (req, res) => {
    const athleteId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const exists = data.athletes.some(a => a.id === athleteId);
    if (!exists) return res.status(404).json({ error: 'Sporcu bulunamadı' });

    data.athletes = data.athletes.filter(a => a.id !== athleteId);
    data.laps = data.laps.filter(l => l.athlete_id !== athleteId);
    saveProjectData(activeProjectName, data);
    res.json({ success: true });
});

function parseAthleteStartTimeInput(val) {
    if (val === null || val === undefined) return { valid: true, value: null };

    if (typeof val === 'string') {
        const s = val.trim();
        if (!s || s === '-' || s === '--') return { valid: true, value: null };

        // Check if string matches HH:MM:SS, HH:MM:SS.mmm, HH:MM, HH:MM.mmm
        const timeRegex = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?$/;
        const match = s.match(timeRegex);
        if (match) {
            const h = parseInt(match[1], 10);
            const m = parseInt(match[2], 10);
            const sec = match[3] ? parseInt(match[3], 10) : 0;
            const frac = match[4] ? match[4] : null;
            if (h >= 0 && h < 24 && m >= 0 && m < 60 && sec >= 0 && sec < 60) {
                const hh = String(h).padStart(2, '0');
                const mm = String(m).padStart(2, '0');
                const ss = String(sec).padStart(2, '0');
                if (frac) {
                    const mmm = frac.padEnd(3, '0').substring(0, 3);
                    return { valid: true, value: `${hh}:${mm}:${ss}.${mmm}` };
                }
                return { valid: true, value: `${hh}:${mm}:${ss}` };
            }
        }

        // Check if string is an ISO timestamp or date-time string
        const dt = new Date(s);
        if (!isNaN(dt.getTime()) && (s.includes('T') || s.includes('-') || s.includes('/'))) {
            const hh = String(dt.getHours()).padStart(2, '0');
            const mm = String(dt.getMinutes()).padStart(2, '0');
            const ss = String(dt.getSeconds()).padStart(2, '0');
            const ms = dt.getMilliseconds();
            if (ms > 0) {
                return { valid: true, value: `${hh}:${mm}:${ss}.${String(ms).padStart(3, '0')}` };
            }
            return { valid: true, value: `${hh}:${mm}:${ss}` };
        }

        return { valid: false, raw: s };
    }

    if (typeof val === 'number') {
        // Excel stores time as a day fraction between 0 and 1 (e.g. 0.416666666666667 for 10:00:00)
        if (val >= 0 && val < 1) {
            const totalSecs = val * 86400;
            const totalMs = Math.round(totalSecs * 1000);
            const ms = totalMs % 1000;
            const secCount = Math.floor(totalMs / 1000);
            const s = secCount % 60;
            const m = Math.floor(secCount / 60) % 60;
            const h = Math.floor(secCount / 3600) % 24;

            const hh = String(h).padStart(2, '0');
            const mm = String(m).padStart(2, '0');
            const ss = String(s).padStart(2, '0');
            if (ms > 0) {
                return { valid: true, value: `${hh}:${mm}:${ss}.${String(ms).padStart(3, '0')}` };
            }
            return { valid: true, value: `${hh}:${mm}:${ss}` };
        }
        return { valid: false, raw: String(val) };
    }

    if (val instanceof Date) {
        const hh = String(val.getHours()).padStart(2, '0');
        const mm = String(val.getMinutes()).padStart(2, '0');
        const ss = String(val.getSeconds()).padStart(2, '0');
        const ms = val.getMilliseconds();
        if (ms > 0) {
            return { valid: true, value: `${hh}:${mm}:${ss}.${String(ms).padStart(3, '0')}` };
        }
        return { valid: true, value: `${hh}:${mm}:${ss}` };
    }

    return { valid: false, raw: String(val) };
}

function normalizeHeaderKey(h) {
    const raw = String(h || '')
        .trim()
        .toLowerCase()
        .replace(/ç/g, 'c')
        .replace(/ğ/g, 'g')
        .replace(/ı/g, 'i')
        .replace(/ö/g, 'o')
        .replace(/ş/g, 's')
        .replace(/ü/g, 'u')
        .replace(/[^a-z0-9]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');

    const labelToKey = {
        sira: 'order_num', sno: 'order_num', s_no: 'order_num', order: 'order_num', no: 'bib_number',
        numara: 'bib_number', bib: 'bib_number', bib_number: 'bib_number', gogus_no: 'bib_number', gogus_numarasi: 'bib_number', sirt_no: 'bib_number', sirt_numarasi: 'bib_number',
        ad: 'first_name', isim: 'first_name', first_name: 'first_name', name: 'first_name', firstname: 'first_name', adi: 'first_name',
        soyad: 'last_name', soyisim: 'last_name', last_name: 'last_name', surname: 'last_name', lastname: 'last_name', soyadi: 'last_name',
        cinsiyet: 'gender', cinsiyeti: 'gender', gender: 'gender', sex: 'gender', cins: 'gender', e_k: 'gender',
        lisans_no: 'license_number', lisans: 'license_number', license_number: 'license_number', license: 'license_number', uci_id: 'license_number', lisans_numarasi: 'license_number',
        takim: 'team', kulup: 'team', team: 'team', club: 'team', takimi: 'team', kulubu: 'team',
        dogum_yili: 'birth_year', birth_year: 'birth_year', year: 'birth_year', yil: 'birth_year', d_yili: 'birth_year', dogum: 'birth_year',
        kategori: 'category', category: 'category', kategori_adi: 'category', category_name: 'category', ana_kategori: 'category', main_category: 'category', ana_kategori_adi: 'category',
        alt_kategori: 'subcategory', subcategory: 'subcategory', altkategori: 'subcategory', sub_kategori: 'subcategory', alt_kategori_adi: 'subcategory', sub_category: 'subcategory', subcat: 'subcategory', alt_kat: 'subcategory', altkat: 'subcategory', alt_kategorisi: 'subcategory', sub_categories: 'subcategory', subcategories: 'subcategory',
        cip_no: 'chip_number', chip_number: 'chip_number', chip_no: 'chip_number', cip: 'chip_number', chip: 'chip_number', cip_numarasi: 'chip_number',
        cip_id: 'chip_id', chip_id: 'chip_id', transponder: 'chip_id', transponder_id: 'chip_id', tag_id: 'chip_id', tag: 'chip_id',
        cikis_saati: 'athlete_start_time', cikis: 'athlete_start_time', cikis_zamani: 'athlete_start_time', cikis_saat: 'athlete_start_time',
        start_time: 'athlete_start_time', baslangic_saati: 'athlete_start_time', baslangic: 'athlete_start_time',
        athlete_start_time: 'athlete_start_time', start_saati: 'athlete_start_time',
        saat: 'print_start_time', print_saat: 'print_start_time', start_saat: 'print_start_time', gorunum_saati: 'print_start_time', print_start_time: 'print_start_time', liste_saati: 'print_start_time'
    };

    return labelToKey[raw] || raw;
}

function cleanCategoryValue(val) {
    if (val === null || val === undefined) return '';
    const s = String(val).trim();
    if (!s || s === '-' || s === '--' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'yok' || s.toLowerCase() === 'none') {
        return '';
    }
    return s;
}

// --------------------------------------------------------------------------
// Excel Import Mapping Profiles API
// --------------------------------------------------------------------------
app.get('/api/excel-mappings', (req, res) => {
    try {
        const profiles = listMappingProfiles();
        res.json(profiles);
    } catch (e) {
        res.status(500).json({ error: 'Eşleştirme profilleri yüklenemedi: ' + e.message });
    }
});

app.post('/api/excel-mappings', (req, res) => {
    try {
        const { name, mapping } = req.body || {};
        if (!name || typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ error: 'Profil adı zorunludur' });
        }
        if (!mapping || typeof mapping !== 'object') {
            return res.status(400).json({ error: 'Geçersiz eşleştirme verisi' });
        }
        const saved = saveMappingProfile(name.trim(), mapping);
        res.json({ success: true, profile: saved });
    } catch (e) {
        res.status(500).json({ error: 'Eşleştirme profili kaydedilemedi: ' + e.message });
    }
});

app.delete('/api/excel-mappings/:name', (req, res) => {
    try {
        const name = req.params.name;
        if (!name) return res.status(400).json({ error: 'Profil adı belirtilmedi' });
        deleteMappingProfile(name);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Eşleştirme profili silinemedi: ' + e.message });
    }
});

// --------------------------------------------------------------------------
// Parse Excel File Endpoint (Preview & Header extraction without DB write)
// --------------------------------------------------------------------------
app.post('/api/athletes/parse-excel', requireActiveProject, upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Dosya seçilmedi veya yüklenemedi' });

    const originalName = (req.file.originalname || '').toLowerCase();
    if (!originalName.endsWith('.xlsx') && !originalName.endsWith('.xls')) {
        return res.status(400).json({ error: 'Yalnızca Excel (.xlsx, .xls) dosyaları desteklenir' });
    }

    try {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            return res.status(400).json({ error: 'Excel dosyası herhangi bir sayfa içermiyor' });
        }
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
        if (!rows || rows.length === 0) {
            return res.status(400).json({ error: 'Excel sayfası tamamen boş' });
        }

        const rawHeaders = rows[0] || [];
        const headers = rawHeaders.map((h, i) => {
            const str = String(h != null ? h : '').trim();
            return str || `Kolon_${i + 1}`;
        });

        const dataRows = [];
        for (let i = 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r) continue;
            const hasData = r.some(cell => cell !== '' && cell !== null && cell !== undefined);
            if (!hasData) continue;
            const rowData = [];
            for (let c = 0; c < headers.length; c++) {
                let cellVal = r[c];
                if (cellVal instanceof Date) {
                    const hh = String(cellVal.getHours()).padStart(2, '0');
                    const mm = String(cellVal.getMinutes()).padStart(2, '0');
                    const ss = String(cellVal.getSeconds()).padStart(2, '0');
                    cellVal = `${hh}:${mm}:${ss}`;
                } else if (cellVal !== null && cellVal !== undefined) {
                    cellVal = String(cellVal).trim();
                } else {
                    cellVal = '';
                }
                rowData.push(cellVal);
            }
            dataRows.push(rowData);
        }

        res.json({
            success: true,
            fileName: req.file.originalname,
            sheetNames: workbook.SheetNames,
            activeSheet: sheetName,
            headers,
            rows: dataRows,
            totalRows: dataRows.length
        });
    } catch (e) {
        console.error('[Excel Parse Error]', e);
        res.status(400).json({ error: 'Excel dosyası okunamadı veya bozuk: ' + (e.message || 'Bilinmeyen hata') });
    }
});

// Helper dictionary to normalize application field keys from Turkish labels or English codes
const APP_FIELD_NORM_MAP = {
    'numara': 'bib_number', 'bib_number': 'bib_number', 'bib': 'bib_number', 'no': 'bib_number',
    'adı': 'first_name', 'adi': 'first_name', 'ad': 'first_name', 'first_name': 'first_name', 'isim': 'first_name',
    'soyadı': 'last_name', 'soyadi': 'last_name', 'soyad': 'last_name', 'last_name': 'last_name', 'soyisim': 'last_name',
    'cinsiyet': 'gender', 'gender': 'gender',
    'lisans no': 'license_number', 'lisans_no': 'license_number', 'license_number': 'license_number', 'lisans': 'license_number',
    'takım': 'team', 'takim': 'team', 'team': 'team', 'kulüp': 'team', 'kulup': 'team',
    'doğum yılı': 'birth_year', 'dogum_yili': 'birth_year', 'birth_year': 'birth_year', 'yil': 'birth_year', 'yıl': 'birth_year',
    'chip no': 'chip_number', 'chip_no': 'chip_number', 'chip_number': 'chip_number', 'çip no': 'chip_number', 'cip no': 'chip_number',
    'chip id': 'chip_id', 'chip_id': 'chip_id', 'çip id': 'chip_id', 'cip id': 'chip_id', 'transponder': 'chip_id',
    'kategori': 'category', 'category': 'category',
    'alt kategori': 'subcategory', 'alt_kategori': 'subcategory', 'subcategory': 'subcategory',
    'çıkış saati': 'athlete_start_time', 'cikis_saati': 'athlete_start_time', 'athlete_start_time': 'athlete_start_time',
    'saat': 'print_start_time', 'print_start_time': 'print_start_time',
    'sıra': 'order_index', 'sira': 'order_index', 'order_index': 'order_index'
};

function normalizeAppFieldKey(rawKey) {
    if (!rawKey) return '';
    const clean = String(rawKey).trim().toLowerCase();
    return APP_FIELD_NORM_MAP[clean] || clean;
}

app.post('/api/athletes/import-xlsx', requireActiveProject, upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Dosya yüklenmedi' });

    const originalName = (req.file.originalname || '').toLowerCase();
    if (!originalName.endsWith('.xlsx') && !originalName.endsWith('.xls')) {
        return res.status(400).json({ error: 'Yalnızca Excel (.xlsx, .xls) dosyaları yüklenebilir' });
    }

    const createMissing = req.body?.create_missing_categories === 'true' ||
                          req.body?.create_missing_categories === true ||
                          req.body?.createMissingCategories === 'true' ||
                          req.body?.createMissingCategories === true ||
                          req.query?.create_missing_categories === 'true' ||
                          req.query?.createMissingCategories === 'true';

    // Parse custom mapping if provided
    let userMapping = null;
    if (req.body?.mapping) {
        try {
            userMapping = typeof req.body.mapping === 'string' ? JSON.parse(req.body.mapping) : req.body.mapping;
        } catch (e) {
            console.warn('[import-xlsx] Failed to parse custom mapping json:', e);
        }
    }

    try {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: true });
        const sheetName = workbook.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1 });
        if (!rows || rows.length === 0) return res.status(400).json({ error: 'Excel dosyası boş görünüyor' });

        if (rows.length > 5001) {
            return res.status(400).json({ error: 'Excel dosyası en fazla 5000 satır içerebilir' });
        }

        const data = loadProjectData(activeProjectName);
        const config = loadProjectConfig(activeProjectName);
        const isLap = config ? (config.is_lap_race !== false) : true;

        const rawHeaders = (rows[0] || []).map(h => String(h != null ? h : '').trim());
        const defaultHeaders = rawHeaders.map(h => normalizeHeaderKey(h));

        // Build column index map for custom mapping if provided
        // userMapping could be { "bib_number": "Göğüs No", "first_name": "Ad", ... } or { "Numara": "Göğüs No", ... }
        // or { "Göğüs No": "bib_number" }
        const fieldToColIdx = {};
        if (userMapping && typeof userMapping === 'object' && Object.keys(userMapping).length > 0) {
            Object.entries(userMapping).forEach(([k, v]) => {
                if (!k || !v) return;
                const normKey = normalizeAppFieldKey(k);
                const normVal = normalizeAppFieldKey(v);

                // Check if k is app field and v is Excel header
                let excelHeaderTarget = null;
                let appFieldKey = null;

                if (APP_FIELD_NORM_MAP[normKey]) {
                    appFieldKey = APP_FIELD_NORM_MAP[normKey];
                    excelHeaderTarget = String(v).trim();
                } else if (APP_FIELD_NORM_MAP[normVal]) {
                    appFieldKey = APP_FIELD_NORM_MAP[normVal];
                    excelHeaderTarget = String(k).trim();
                }

                if (appFieldKey && excelHeaderTarget) {
                    const colIdx = rawHeaders.findIndex(h => h.toLowerCase() === excelHeaderTarget.toLowerCase());
                    if (colIdx !== -1) {
                        fieldToColIdx[appFieldKey] = colIdx;
                    }
                }
            });
        }

        function extractRecordFromRow(row) {
            const record = {};
            if (Object.keys(fieldToColIdx).length > 0) {
                // Use custom mapping
                Object.entries(fieldToColIdx).forEach(([fieldKey, colIdx]) => {
                    let val = row[colIdx];
                    if (val instanceof Date) {
                        const hh = String(val.getHours()).padStart(2, '0');
                        const mm = String(val.getMinutes()).padStart(2, '0');
                        const ss = String(val.getSeconds()).padStart(2, '0');
                        val = `${hh}:${mm}:${ss}`;
                    }
                    record[fieldKey] = val;
                });
            } else {
                // Fallback to auto-detected default headers
                defaultHeaders.forEach((h, colIdx) => {
                    let val = row[colIdx];
                    if (val instanceof Date) {
                        const hh = String(val.getHours()).padStart(2, '0');
                        const mm = String(val.getMinutes()).padStart(2, '0');
                        const ss = String(val.getSeconds()).padStart(2, '0');
                        val = `${hh}:${mm}:${ss}`;
                    }
                    record[h] = val;
                });
            }
            return record;
        }

        // Step 1: Scan for missing categories and missing subcategories
        const missingCategoryNames = [];
        const missingCategorySet = new Set();
        const missingSubcategories = [];
        const missingSubcategorySet = new Set();

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length === 0) continue;
            const record = extractRecordFromRow(row);

            const bib = Number(record.bib_number);
            const fn = String(record.first_name || '').trim();
            if (!bib && !fn) continue;

            const rawCat = cleanCategoryValue(record.category);
            const rawSub = cleanCategoryValue(record.subcategory);

            if (rawCat) {
                const existingCat = data.categories.find(c => (c.name || '').trim().toLowerCase() === rawCat.toLowerCase());
                if (!existingCat) {
                    const norm = rawCat.toLowerCase();
                    if (!missingCategorySet.has(norm)) {
                        missingCategorySet.add(norm);
                        missingCategoryNames.push(rawCat);
                    }
                }
            }

            if (rawSub) {
                const parentCatName = rawCat || (data.categories[0] ? data.categories[0].name : 'Genel');
                const existingCat = data.categories.find(c => (c.name || '').trim().toLowerCase() === parentCatName.toLowerCase());
                const subExistsInCat = existingCat && Array.isArray(existingCat.subcategories) &&
                    existingCat.subcategories.some(s => (s.name || '').trim().toLowerCase() === rawSub.toLowerCase());

                if (!subExistsInCat) {
                    const subKey = `${parentCatName.toLowerCase()}|||${rawSub.toLowerCase()}`;
                    if (!missingSubcategorySet.has(subKey)) {
                        missingSubcategorySet.add(subKey);
                        missingSubcategories.push({
                            category: parentCatName,
                            subcategory: rawSub
                        });
                    }
                }
            }
        }

        // If there are missing categories or subcategories and the user has not confirmed creation, prompt the user
        if ((missingCategoryNames.length > 0 || missingSubcategories.length > 0) && !createMissing) {
            return res.json({
                requiresCategoryCreation: true,
                missingCategories: missingCategoryNames,
                missingSubcategories: missingSubcategories,
                totalRows: rows.length - 1
            });
        }

        // Step 2: If confirmed, create the missing categories & subcategories under the active race
        const createdCategories = [];
        const createdSubcategories = [];
        
        let maxExistingCatId = 0;
        data.categories.forEach(c => {
            if (c.id > maxExistingCatId) maxExistingCatId = c.id;
            if (Array.isArray(c.subcategories)) {
                c.subcategories.forEach(s => {
                    if (s.id > maxExistingCatId) maxExistingCatId = s.id;
                });
            }
        });
        if (!data.nextCategoryId || data.nextCategoryId <= maxExistingCatId) {
            data.nextCategoryId = maxExistingCatId + 1;
        }
        if (!data.nextSubcategoryId || data.nextSubcategoryId <= maxExistingCatId) {
            data.nextSubcategoryId = maxExistingCatId + 1;
        }

        if (createMissing) {
            for (const catName of missingCategoryNames) {
                if (data.categories.some(c => (c.name || '').trim().toLowerCase() === catName.toLowerCase())) {
                    continue;
                }
                const assignedColor = getNextCategoryColor(data.categories);
                const newCatId = Math.max(data.nextCategoryId++, data.nextSubcategoryId++);
                const newCat = {
                    id: newCatId,
                    name: catName,
                    sort_order: data.categories.length,
                    number_of_laps: isLap ? 1 : null,
                    laps: 1,
                    start_time: null,
                    start_interval: 0,
                    color: assignedColor,
                    notes: '',
                    lap_distance_km: isLap ? 1.0 : null,
                    first_lap_different: false,
                    first_lap_distance_km: null,
                    total_distance_km: 1.0,
                    subcategories: []
                };
                data.categories.push(newCat);
                createdCategories.push(catName);
            }

            for (const subItem of missingSubcategories) {
                let parentCat = data.categories.find(c => (c.name || '').trim().toLowerCase() === subItem.category.toLowerCase());
                if (!parentCat) {
                    const assignedColor = getNextCategoryColor(data.categories);
                    const newParentId = Math.max(data.nextCategoryId++, data.nextSubcategoryId++);
                    parentCat = {
                        id: newParentId,
                        name: subItem.category,
                        sort_order: data.categories.length,
                        number_of_laps: isLap ? 1 : null,
                        laps: 1,
                        start_time: null,
                        start_interval: 0,
                        color: assignedColor,
                        notes: '',
                        lap_distance_km: isLap ? 1.0 : null,
                        first_lap_different: false,
                        first_lap_distance_km: null,
                        total_distance_km: 1.0,
                        subcategories: []
                    };
                    data.categories.push(parentCat);
                    createdCategories.push(subItem.category);
                }

                if (!Array.isArray(parentCat.subcategories)) {
                    parentCat.subcategories = [];
                }

                if (!parentCat.subcategories.some(s => (s.name || '').trim().toLowerCase() === subItem.subcategory.toLowerCase())) {
                    const newSubId = Math.max(data.nextCategoryId++, data.nextSubcategoryId++);
                    const newSub = {
                        id: newSubId,
                        name: subItem.subcategory,
                        sort_order: parentCat.subcategories.length
                    };
                    parentCat.subcategories.push(newSub);
                    createdSubcategories.push(`${subItem.category} → ${subItem.subcategory}`);
                }
            }

            if (createdSubcategories.length > 0 || missingSubcategories.length > 0) {
                config.has_subcategories = true;
                saveProjectConfig(activeProjectName, config);
            }
        }

        // Step 3: Import or update athletes
        let imported = 0;
        let updated = 0;
        const errors = [];
        const seenBibs = new Map();
        let hasAnySubcategoryAssigned = false;

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length === 0) continue;
            const record = extractRecordFromRow(row);

            const bib = Number(record.bib_number);
            const fn = String(record.first_name || '').trim();
            const ln = String(record.last_name || '').trim();
            const rawCat = cleanCategoryValue(record.category);
            const rawSub = cleanCategoryValue(record.subcategory);

            if (!bib && !fn) continue;

            if (isNaN(bib) || bib <= 0 || !Number.isInteger(bib)) {
                errors.push(`Satır ${i + 1}: Numara pozitif bir tam sayı olmalıdır (${record.bib_number})`);
                continue;
            }

            // Duplicate bib check in imported file
            if (seenBibs.has(bib)) {
                errors.push(`Satır ${i + 1}: Numara #${bib} dosya içerisinde birden fazla satırda (${seenBibs.get(bib)}. ve ${i + 1}. satır) mevcut.`);
            } else {
                seenBibs.set(bib, i + 1);
            }

            let categoryId = null;
            let parentCatObj = null;
            if (rawCat) {
                parentCatObj = data.categories.find(c => (c.name || '').trim().toLowerCase() === rawCat.toLowerCase());
                if (!parentCatObj) {
                    errors.push(`Satır ${i + 1}: '${rawCat}' kategorisi bulunamadı`);
                    continue;
                }
                categoryId = parentCatObj.id;
            } else {
                parentCatObj = data.categories.length > 0 ? data.categories[0] : null;
                categoryId = parentCatObj ? parentCatObj.id : null;
            }

            let subcategoryId = null;
            if (rawSub && parentCatObj && Array.isArray(parentCatObj.subcategories)) {
                const subObj = parentCatObj.subcategories.find(s => (s.name || '').trim().toLowerCase() === rawSub.toLowerCase());
                if (subObj) {
                    subcategoryId = subObj.id;
                    hasAnySubcategoryAssigned = true;
                }
            }

            // Parse Çıkış Saati (athlete_start_time)
            let startTimeParsed = null;
            if (record.athlete_start_time !== undefined && record.athlete_start_time !== '' && record.athlete_start_time !== null) {
                const parsed = parseAthleteStartTimeInput(record.athlete_start_time);
                if (!parsed.valid) {
                    errors.push(`Satır ${i + 1} (#${bib}): Geçersiz Çıkış Saati ('${parsed.raw}'). Saat formatı SS:DD:SS (örn: 10:01:30) olmalıdır.`);
                } else {
                    startTimeParsed = parsed.value;
                }
            }

            // Parse Saat (print_start_time)
            let printStartTimeParsed = null;
            if (record.print_start_time !== undefined && record.print_start_time !== '' && record.print_start_time !== null) {
                printStartTimeParsed = parseAthleteStringField(record.print_start_time);
            }

            // Parse Birth Year
            let birthYearParsed = null;
            if (record.birth_year !== undefined && record.birth_year !== '' && record.birth_year !== null) {
                const y = Number(record.birth_year);
                if (!isNaN(y) && y >= 1900 && y <= 2100) {
                    birthYearParsed = y;
                } else {
                    errors.push(`Satır ${i + 1} (#${bib}): Geçersiz Doğum Yılı ('${record.birth_year}'). 1900-2100 arası olmalıdır.`);
                }
            }

            const existingAthlete = data.athletes.find(a => a.bib_number === bib);
            if (existingAthlete) {
                if (fn) existingAthlete.first_name = fn;
                if (ln) existingAthlete.last_name = ln;
                if (record.gender !== undefined) existingAthlete.gender = parseAthleteGenderField(record.gender);
                if (record.license_number !== undefined) existingAthlete.license_number = parseAthleteStringField(record.license_number);
                if (record.team !== undefined) existingAthlete.team = parseAthleteStringField(record.team);
                if (birthYearParsed !== null) existingAthlete.birth_year = birthYearParsed;
                if (record.chip_number !== undefined) existingAthlete.chip_number = normalizeChipValue(record.chip_number);
                if (record.chip_id !== undefined) existingAthlete.chip_id = normalizeChipValue(record.chip_id);
                if (categoryId) existingAthlete.category_id = categoryId;
                if (subcategoryId !== null || rawSub === '' || record.subcategory !== undefined) existingAthlete.subcategory_id = subcategoryId;
                if (startTimeParsed !== null || record.athlete_start_time !== undefined) {
                    existingAthlete.athlete_start_time = startTimeParsed;
                }
                if (printStartTimeParsed !== null || record.print_start_time !== undefined) {
                    existingAthlete.print_start_time = printStartTimeParsed;
                    existingAthlete.saat = printStartTimeParsed;
                }

                recalculateAthleteState(existingAthlete.id, data);
                updated++;
            } else {
                const athlete = {
                    id: data.nextAthleteId++,
                    bib_number: bib,
                    first_name: fn,
                    last_name: ln,
                    gender: parseAthleteGenderField(record.gender),
                    license_number: parseAthleteStringField(record.license_number),
                    team: parseAthleteStringField(record.team),
                    birth_year: birthYearParsed,
                    athlete_start_time: startTimeParsed,
                    print_start_time: printStartTimeParsed,
                    saat: printStartTimeParsed,
                    chip_number: normalizeChipValue(record.chip_number),
                    chip_id: normalizeChipValue(record.chip_id),
                    category_id: categoryId,
                    subcategory_id: subcategoryId,
                    status: 'registered',
                    notes: ''
                };

                data.athletes.push(athlete);
                imported++;
            }
        }

        if (hasAnySubcategoryAssigned && !config.has_subcategories) {
            config.has_subcategories = true;
            saveProjectConfig(activeProjectName, config);
        }

        saveProjectData(activeProjectName, data);
        res.json({
            success: true,
            imported,
            updated,
            errors,
            createdCategories,
            createdSubcategories
        });
    } catch (e) {
        console.error('[Import Error]', e);
        res.status(400).json({ error: 'İçe aktarma sırasında hata oluştu: ' + (e.message || 'Geçerli bir Excel dosyası mı?') });
    }
});

app.get('/api/athletes/import-template', requireActiveProject, (req, res) => {
    const config = loadProjectConfig(activeProjectName);
    const isTT = isTimeTrialRace(config);
    const hasSubcats = Boolean(config?.has_subcategories);

    let headers = [];
    let sampleRows = [];
    let colWidths = [];

    if (hasSubcats && isTT) {
        // CASE 1: Subcategory ON + Time Trial
        headers = ['Sıra', 'Numara', 'Adı', 'Soyadı', 'Cinsiyet', 'Lisans No', 'Takım', 'Doğum Yılı', 'Chip No', 'Chip Id', 'Kategori', 'Alt Kategori', 'Çıkış Saati', 'Saat'];
        sampleRows = [
            [1, 101, 'Ahmet', 'Yılmaz', 'Erkek', 'LIC-1001', 'Örnek Takım', 1995, 'CN-101', 'CHIP-1001', 'Elite Erkek', 'U23', '10:00:00', '10:00'],
            [2, 102, 'Ayşe', 'Demir', 'Kadın', 'LIC-1002', 'Örnek Takım', 1992, 'CN-102', 'CHIP-1002', 'Elite Kadın', 'Elite', '10:01:30', '10:01'],
            [3, 103, 'Ali', 'Kaya', 'Erkek', 'LIC-1003', 'Örnek Takım', 1988, 'CN-103', 'CHIP-1003', 'Master Erkek', '35-39', '10:03:00', '10:03']
        ];
        colWidths = [
            { wch: 8 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 14 },
            { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 },
            { wch: 16 }, { wch: 14 }, { wch: 10 }
        ];
    } else if (hasSubcats && !isTT) {
        // CASE 2: Subcategory ON + Normal Race
        headers = ['Sıra', 'Numara', 'Adı', 'Soyadı', 'Cinsiyet', 'Lisans No', 'Takım', 'Doğum Yılı', 'Chip No', 'Chip Id', 'Kategori', 'Alt Kategori'];
        sampleRows = [
            [1, 101, 'Ahmet', 'Yılmaz', 'Erkek', 'LIC-1001', 'Örnek Takım', 1995, 'CN-101', 'CHIP-1001', 'Elite Erkek', 'U23'],
            [2, 102, 'Ayşe', 'Demir', 'Kadın', 'LIC-1002', 'Örnek Takım', 1992, 'CN-102', 'CHIP-1002', 'Elite Kadın', 'Elite'],
            [3, 103, 'Ali', 'Kaya', 'Erkek', 'LIC-1003', 'Örnek Takım', 1988, 'CN-103', 'CHIP-1003', 'Master Erkek', '35-39']
        ];
        colWidths = [
            { wch: 8 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 14 },
            { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 },
            { wch: 16 }
        ];
    } else if (!hasSubcats && isTT) {
        // CASE 3: Subcategory OFF + Time Trial
        headers = ['Sıra', 'Numara', 'Adı', 'Soyadı', 'Cinsiyet', 'Lisans No', 'Takım', 'Doğum Yılı', 'Chip No', 'Chip Id', 'Kategori', 'Çıkış Saati', 'Saat'];
        sampleRows = [
            [1, 101, 'Ahmet', 'Yılmaz', 'Erkek', 'LIC-1001', 'Örnek Takım', 1995, 'CN-101', 'CHIP-1001', 'Elite Erkek', '10:00:00', '10:00'],
            [2, 102, 'Ayşe', 'Demir', 'Kadın', 'LIC-1002', 'Örnek Takım', 1992, 'CN-102', 'CHIP-1002', 'Elite Kadın', '10:01:30', '10:01'],
            [3, 103, 'Ali', 'Kaya', 'Erkek', 'LIC-1003', 'Örnek Takım', 1988, 'CN-103', 'CHIP-1003', 'Master Erkek', '10:03:00', '10:03']
        ];
        colWidths = [
            { wch: 8 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 14 },
            { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 },
            { wch: 14 }, { wch: 10 }
        ];
    } else {
        // CASE 4: Subcategory OFF + Normal Race
        headers = ['Sıra', 'Numara', 'Adı', 'Soyadı', 'Cinsiyet', 'Lisans No', 'Takım', 'Doğum Yılı', 'Chip No', 'Chip Id', 'Kategori'];
        sampleRows = [
            [1, 101, 'Ahmet', 'Yılmaz', 'Erkek', 'LIC-1001', 'Örnek Takım', 1995, 'CN-101', 'CHIP-1001', 'Elite Erkek'],
            [2, 102, 'Ayşe', 'Demir', 'Kadın', 'LIC-1002', 'Örnek Takım', 1992, 'CN-102', 'CHIP-1002', 'Elite Kadın'],
            [3, 103, 'Ali', 'Kaya', 'Erkek', 'LIC-1003', 'Örnek Takım', 1988, 'CN-103', 'CHIP-1003', 'Master Erkek']
        ];
        colWidths = [
            { wch: 8 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 14 },
            { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }
        ];
    }

    const dataMatrix = [headers, ...sampleRows];
    const ws = XLSX.utils.aoa_to_sheet(dataMatrix);
    ws['!cols'] = colWidths;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sporcular');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sporcu_sablonu.xlsx"');
    res.send(buf);
});

app.all('/api/athletes/export', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const teamParam = (req.query.team || '').trim();
    const format = (req.query.format || req.body?.format || 'xlsx').toLowerCase();
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;

    const category = categoryId ? data.categories.find(c => c.id === categoryId) : null;
    const categoryName = category ? category.name : (req.body?.category_name || req.query?.category || '');
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('StartList', categoryName, format, clientTimestamp, req.timeZone);

    // POST payload with dynamic layout and rows from client
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && Array.isArray(req.body.rows)) {
        const { columns, rows, subtitle } = req.body;
        const isLapRace = config?.is_lap_race !== false;

        const getDistanceText = (cat, allCats) => {
            if (cat && cat.total_distance_km) {
                return `${parseFloat(cat.total_distance_km).toFixed(2)} km`;
            }
            if (!cat && allCats && allCats.length > 0) {
                const dists = allCats.map(c => parseFloat(c.total_distance_km || 0)).filter(d => d > 0);
                if (dists.length > 0) {
                    const min = Math.min(...dists);
                    const max = Math.max(...dists);
                    return min === max ? `${min.toFixed(2)} km` : `${min.toFixed(2)} - ${max.toFixed(2)} km`;
                }
            }
            return '-';
        };

        const distStr = getDistanceText(category, data.categories);
        let lapsVal = category ? (category.number_of_laps || category.laps) : null;
        if (!lapsVal && data.categories && data.categories.length > 0) {
            const lapsArr = data.categories.map(c => parseInt(c.number_of_laps || c.laps, 10)).filter(n => n > 0);
            if (lapsArr.length > 0) {
                const minL = Math.min(...lapsArr);
                const maxL = Math.max(...lapsArr);
                lapsVal = minL === maxL ? String(minL) : `${minL} - ${maxL}`;
            }
        }

        const metadata = {
            date: TimeService.formatDisplayDate(config?.race_date, req.timeZone),
            time: category?.start_time || '--:--:--',
            distance: distStr,
            is_lap_race: isLapRace,
            laps: lapsVal,
            show_avg_speed: false
        };

        const reportTitle = 'Start Listesi';
        const raceName = config?.name || 'Yarış';
        const subTitleStr = subtitle || (category ? category.name : 'Tüm Kategoriler');

        if (format === 'pdf') {
            return generateDynamicPDF(res, {
                reportTitle,
                raceName,
                subtitle: subTitleStr,
                metadata,
                config,
                columns,
                rows,
                filename: exportFilename,
                timeZone: req.timeZone,
                printTime: clientPrintTime
            });
        } else {
            return generateDynamicExcel(res, {
                reportTitle,
                raceName,
                subtitle: subTitleStr,
                metadata,
                config,
                columns,
                rows,
                filename: exportFilename,
                timeZone: req.timeZone
            });
        }
    }

    if (format === 'pdf') {
        return generateStartListPDF(res, data, config, categoryId, teamParam, req.timeZone, clientPrintTime, exportFilename);
    }

    let athletes = data.athletes;
    if (categoryId && category) {
        athletes = athletes.filter(a => a.category_id === categoryId);
    }
    if (teamParam) {
        athletes = athletes.filter(a => (a.team || '').trim().toLowerCase() === teamParam.toLowerCase());
    }

    const isLapRace = config?.is_lap_race !== false;

    const getDistanceText = (cat, allCats) => {
        if (cat && cat.total_distance_km) {
            return `${parseFloat(cat.total_distance_km).toFixed(2)} km`;
        }
        if (!cat && allCats && allCats.length > 0) {
            const dists = allCats.map(c => parseFloat(c.total_distance_km || 0)).filter(d => d > 0);
            if (dists.length > 0) {
                const min = Math.min(...dists);
                const max = Math.max(...dists);
                return min === max ? `${min.toFixed(2)} km` : `${min.toFixed(2)} - ${max.toFixed(2)} km`;
            }
        }
        return '-';
    };

    const distStr = getDistanceText(category, data.categories);

    const titleRow1 = [config?.name || 'Yarış'];
    const titleRow2 = [`${category ? category.name : 'Tüm Kategoriler'} – ${config?.race_type || 'Yol Yarışı'}`];
    const titleRow3 = ['Start Listesi'];
    const infoRow = ['Tarih:', TimeService.formatDisplayDate(config?.race_date, req.timeZone), 'Saat:', category?.start_time || '--:--:--', 'Mesafe:', distStr];
    if (isLapRace) {
        let lapsVal = category ? (category.number_of_laps || category.laps) : null;
        if (!lapsVal && data.categories && data.categories.length > 0) {
            const lapsArr = data.categories.map(c => parseInt(c.number_of_laps || c.laps, 10)).filter(n => n > 0);
            if (lapsArr.length > 0) {
                const minL = Math.min(...lapsArr);
                const maxL = Math.max(...lapsArr);
                lapsVal = minL === maxL ? String(minL) : `${minL} - ${maxL}`;
            }
        }
        if (lapsVal) {
            infoRow.push('Tur:', String(lapsVal));
        }
    }

    const hasSubcats = Boolean(config?.has_subcategories);
    const isTT = isTimeTrialRace(config);

    const tableHeaders = ['Sırt No', 'Ad', 'Soyad', 'Lisans No', 'Takım', 'Doğum Yılı', 'Kategori'];
    if (hasSubcats) tableHeaders.push('Alt Kategori');
    tableHeaders.push('Çip ID');
    if (isTT) {
        tableHeaders.push('Çıkış Saati');
        tableHeaders.push('Saat');
    }

    const rows = [
        titleRow1,
        titleRow2,
        titleRow3,
        infoRow,
        [],
        tableHeaders
    ];

    athletes.forEach(a => {
        const cat = data.categories.find(c => c.id === a.category_id);
        const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === a.subcategory_id) : null;
        const rowVals = [
            displayExportValue(a.bib_number),
            displayExportValue(a.first_name),
            displayExportValue(a.last_name),
            displayExportValue(a.license_number),
            displayExportValue(a.team),
            displayExportValue(a.birth_year),
            cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel')
        ];
        if (hasSubcats) {
            rowVals.push(sub ? sub.name : '-');
        }
        rowVals.push(displayExportValue(a.chip_id));
        if (isTT) {
            rowVals.push(displayExportValue(a.athlete_start_time));
            rowVals.push(displayExportValue(a.print_start_time || a.saat));
        }
        rows.push(rowVals);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = tableHeaders.map((header, colIdx) => {
        let maxLen = header.length;
        for (let r = 5; r < rows.length; r++) {
            const v = String(rows[r][colIdx] || '');
            if (v.length > maxLen) maxLen = v.length;
        }
        return { wch: Math.max(12, maxLen + 3) };
    });
    ws['!pageSetup'] = { orientation: 'portrait' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sporcular');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setAttachmentHeader(res, exportFilename);
    res.send(buf);
});

// --- Timing API ---
app.get('/api/timing/clock', requireActiveProject, (req, res) => {
    res.json(getClockState());
});

app.post('/api/timing/clock/start', requireActiveProject, (req, res) => {
    const customStartTime = req.body?.custom_start_time;
    const customStartDate = req.body?.custom_start_date;
    const clientTimestamp = req.body?.client_timestamp;
    const startMode = req.body?.start_mode;
    const cfg = loadProjectConfig(activeProjectName) || {};
    const tz = req.timeZone || TimeService.getTimeZone();
    let startDt;

    if (startMode === 'custom' || customStartTime) {
        if (customStartDate) {
            const dateValidation = TimeService.parseDateParts(customStartDate);
            if (!dateValidation) {
                return res.status(400).json({ error: 'Geçersiz tarih formatı veya takvimde bulunmayan tarih. Lütfen GG.AA.YYYY veya YYYY-MM-DD formatında geçerli bir tarih girin.' });
            }
        }
        if (customStartTime) {
            const timeValidation = TimeService.parseTimeParts(customStartTime);
            if (!timeValidation) {
                return res.status(400).json({ error: 'Geçersiz saat formatı. Lütfen SS:DD:SS formatında geçerli bir saat girin (Örn: 14:26:35).' });
            }
        }

        startDt = TimeService.getCustomStartTimestamp(customStartTime, customStartDate || cfg.race_date || null, tz);
    } else if (clientTimestamp) {
        const clientDt = new Date(clientTimestamp);
        if (!isNaN(clientDt.getTime())) {
            startDt = clientDt;
        } else {
            startDt = TimeService.now();
        }
    } else {
        startDt = TimeService.now();
    }

    const startIso = TimeService.formatISO(startDt, tz);
    const startMs = startDt.getTime();
    const nowMs = TimeService.nowMs();
    const diffSecs = (nowMs - startMs) / 1000;
    const isWaiting = nowMs < startMs;
    const initialElapsed = isWaiting ? 0.0 : Math.max(0.0, diffSecs);

    console.log(`[Diagnostic - Stopwatch Start Flow]`);
    console.log(`  - Start Mode         : ${startMode || (customStartTime ? 'custom' : 'now')}`);
    console.log(`  - Real Start Date    : ${customStartDate || cfg.race_date || 'Today'}`);
    console.log(`  - Real Start Time    : ${customStartTime || 'NOW'}`);
    console.log(`  - Effective Timezone : ${tz}`);
    console.log(`  - Real Start Timestamp: ${startIso} (${startMs} ms)`);
    console.log(`  - Current Server Time : ${TimeService.formatISO(new Date(nowMs), tz)} (${nowMs} ms)`);
    console.log(`  - Difference (Now - Start): ${diffSecs >= 0 ? '+' : ''}${diffSecs.toFixed(3)}s`);
    console.log(`  - Initial State      : ${isWaiting ? 'WAITING_FOR_START' : 'RUNNING'}`);
    console.log(`  - Initial Elapsed    : ${initialElapsed.toFixed(3)}s (${formatRaceTime(initialElapsed, true)})`);

    saveClockState(activeProjectName, {
        running: true,
        paused: false,
        finished: false,
        start_timestamp: startIso,
        frozen_elapsed_seconds: 0.0
    });

    const clockState = getClockState();
    res.json(clockState);
});

app.post('/api/timing/clock/stop', requireActiveProject, (req, res) => {
    const state = loadClockState(activeProjectName);
    if (state.running) {
        const frozenSeconds = getElapsedSecondsPrecise(state);
        saveClockState(activeProjectName, {
            running: false,
            paused: true,
            finished: false,
            start_timestamp: null,
            frozen_elapsed_seconds: frozenSeconds
        });
    } else {
        saveClockState(activeProjectName, {
            running: false,
            paused: true,
            finished: Boolean(state.finished),
            start_timestamp: null,
            frozen_elapsed_seconds: Number(state.frozen_elapsed_seconds || 0.0)
        });
    }
    res.json(getClockState());
});

function processLapRecord(bibNumber, suppliedRawTime, source = 'manual', penaltySeconds = 0, manualEntry = false, customTimestamp = null, timeZone = null) {
    const data = loadProjectData(activeProjectName);
    let athlete = data.athletes.find(a => a.bib_number === bibNumber);

    if (!athlete) {
        // Automatically create Unknown category if missing
        let unknownCat = data.categories.find(c => c.name.toLowerCase() === 'unknown' || c.name.toLowerCase() === 'bilinmeyen');
        if (!unknownCat) {
            const nextCatId = data.nextCategoryId ? data.nextCategoryId++ : (data.categories.length > 0 ? Math.max(...data.categories.map(c => c.id)) + 1 : 1);
            if (!data.nextCategoryId) data.nextCategoryId = nextCatId + 1;
            const defaultLaps = data.categories.length > 0 ? (data.categories[0].laps || 1) : 1;
            unknownCat = {
                id: nextCatId,
                name: 'Unknown',
                sort_order: 9999,
                laps: defaultLaps,
                start_time: null,
                start_interval: 0,
                color: '#F46B52',
                notes: 'Otomatik oluşturulan kategori / Auto-created',
                lap_distance_km: 0,
                loop_distance_km: 0,
                total_distance_km: 0,
                is_unknown: true
            };
            data.categories.push(unknownCat);
        }

        const nextAthId = data.athletes.length > 0 ? Math.max(...data.athletes.map(a => a.id)) + 1 : 1;
        athlete = {
            id: nextAthId,
            bib_number: bibNumber,
            first_name: 'Unknown',
            last_name: 'Unknown',
            gender: null,
            category_id: unknownCat.id,
            license_number: '',
            team: '',
            birth_year: null,
            chip_number: '',
            chip_id: '',
            notes: 'Geçici Sporcu / Unknown Athlete',
            status: 'registered',
            is_unknown: true
        };
        data.athletes.push(athlete);
    }

    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = isTimeTrialRace(cfg);
    const cat = data.categories.find(c => c.id === athlete.category_id);
    const rawTime = suppliedRawTime || getCurrentElapsedTimeStr();
    const validLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

    if (isTT) {
        if (athlete.status === 'finished' || validLaps.length >= 1) {
            const nextLap = data.laps.filter(l => l.athlete_id === athlete.id).length + 1;
            const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp, timeZone) : TimeService.formatLogTimestamp(null, timeZone);
            const correctedTime = correctTime(rawTime, cat, data, athlete);

            const voidedLap = {
                id: data.nextLapId++,
                athlete_id: athlete.id,
                lap_number: nextLap,
                timestamp: timestamp,
                raw_time: rawTime,
                corrected_time: correctedTime,
                source: 'rejected',
                penalty_seconds: 0,
                manual_entry: false,
                removed: true
            };
            data.laps.push(voidedLap);
            saveProjectData(activeProjectName, data);

            return {
                rejected: true,
                bib_number: athlete.bib_number,
                first_name: athlete.first_name,
                last_name: athlete.last_name,
                message: `${athlete.first_name} ${athlete.last_name} zaten finiş yaptı.`
            };
        }

        const startTime = getAthleteStartTime(athlete);
        if (!startTime) {
            return {
                invalidTime: true,
                message: `#${athlete.bib_number} ${athlete.first_name} ${athlete.last_name} için Sporcular sayfasında Çıkış Saati tanımlanmamış.`
            };
        }

        const netSecs = TimeService.calculateNetTimeSeconds(rawTime, startTime);
        if (netSecs < 0) {
            return {
                invalidTime: true,
                message: `Çıkış saatinden (${startTime}) önce kronometre (${rawTime}) kaydedilemez.`
            };
        }

        const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp, timeZone) : TimeService.formatLogTimestamp(null, timeZone);
        const correctedTime = secondsToTimeStr(netSecs, true);

        const lapObj = {
            id: data.nextLapId++,
            athlete_id: athlete.id,
            lap_number: 1,
            timestamp: timestamp,
            raw_time: rawTime,
            corrected_time: correctedTime,
            source: source,
            penalty_seconds: Number(penaltySeconds || 0),
            manual_entry: Boolean(manualEntry),
            removed: false
        };
        data.laps.push(lapObj);

        if (athlete.status !== 'dnf' && athlete.status !== 'dq' && athlete.status !== 'dns' && athlete.status !== 'otl') {
            athlete.status = 'finished';
        }
        saveProjectData(activeProjectName, data);

        return {
            success: true,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            category: cat ? cat.name : null,
            lap: 1,
            raw_time: rawTime,
            corrected_time: correctedTime,
            timestamp: timestamp,
            source: source,
            started: false,
            finished: true,
            is_unknown: Boolean(athlete.is_unknown)
        };
    }

    if (athlete.status === 'finished' || (!cfg.is_lap_race && validLaps.length >= 1)) {
        // Record rejected duplicate entry
        const nextLap = data.laps.filter(l => l.athlete_id === athlete.id).length + 1;
        const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp, timeZone) : TimeService.formatLogTimestamp(null, timeZone);
        const correctedTime = correctTime(rawTime, cat, data, athlete);

        const voidedLap = {
            id: data.nextLapId++,
            athlete_id: athlete.id,
            lap_number: nextLap,
            timestamp: timestamp,
            raw_time: rawTime,
            corrected_time: correctedTime,
            source: 'rejected',
            penalty_seconds: 0,
            manual_entry: false,
            removed: true
        };
        data.laps.push(voidedLap);
        saveProjectData(activeProjectName, data);

        return {
            rejected: true,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            message: `${athlete.first_name} ${athlete.last_name} zaten finiş yaptı.`
        };
    }

    const nextLap = validLaps.length + 1;
    const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp, timeZone) : TimeService.formatLogTimestamp(null, timeZone);
    const correctedTime = correctTime(rawTime, cat, data, athlete);

    const lapObj = {
        id: data.nextLapId++,
        athlete_id: athlete.id,
        lap_number: nextLap,
        timestamp: timestamp,
        raw_time: rawTime,
        corrected_time: correctedTime,
        source: source,
        penalty_seconds: Number(penaltySeconds || 0),
        manual_entry: Boolean(manualEntry),
        removed: false
    };

    data.laps.push(lapObj);

    let finished = false;
    const requiredLaps = cfg.is_lap_race ? (cat ? cat.laps : 1) : 1;
    if (nextLap >= requiredLaps && athlete.status !== 'dnf' && athlete.status !== 'dq') {
        athlete.status = 'finished';
        finished = true;
    }

    saveProjectData(activeProjectName, data);

    return {
        success: true,
        bib_number: athlete.bib_number,
        first_name: athlete.first_name,
        last_name: athlete.last_name,
        category: cat ? cat.name : null,
        lap: nextLap,
        raw_time: rawTime,
        corrected_time: correctedTime,
        timestamp: timestamp,
        source: source,
        finished: finished,
        is_unknown: Boolean(athlete.is_unknown)
    };
}

app.post('/api/record-lap', requireActiveProject, (req, res) => {
    const bib = Number(req.body?.bib_number);
    if (isNaN(bib)) return res.status(400).json({ error: 'Numara tam sayı olmalıdır' });

    const source = req.body?.source || 'manual';
    const manualEntry = Boolean(req.body?.manual_entry);
    const customTimestamp = req.body?.timestamp || null;

    const result = processLapRecord(bib, req.body?.elapsed_time, source, 0, manualEntry, customTimestamp, req.timeZone);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.invalidTime) return res.status(400).json({ error: result.message, invalidTime: true });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.post('/api/record-rfid', requireActiveProject, (req, res) => {
    const chipId = (req.body?.chip_id || '').trim();
    const data = loadProjectData(activeProjectName);
    let athlete = data.athletes.find(a => a.chip_id === chipId || String(a.bib_number) === chipId);

    if (!athlete && !isNaN(Number(chipId)) && chipId !== '') {
        const result = processLapRecord(Number(chipId), req.body?.elapsed_time, 'rfid', 0, false, null, req.timeZone);
        if (result.invalidTime) return res.status(400).json({ error: result.message, invalidTime: true });
        if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
        return res.json(result);
    }
    if (!athlete) return res.status(404).json({ error: `'${chipId}' çipi veya sırt numarası bulunamadı` });

    const result = processLapRecord(athlete.bib_number, req.body?.elapsed_time, 'rfid', 0, false, null, req.timeZone);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.invalidTime) return res.status(400).json({ error: result.message, invalidTime: true });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.post('/api/timing/manual-lap', requireActiveProject, (req, res) => {
    const bib = Number(req.body?.bib_number);
    const rawTime = req.body?.raw_time;
    if (isNaN(bib)) return res.status(400).json({ error: 'Numara tam sayı olmalıdır' });
    if (!rawTime) return res.status(400).json({ error: 'Tur zamanı gereklidir' });

    const result = processLapRecord(bib, rawTime, 'manual', 0, true, null, req.timeZone);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.invalidTime) return res.status(400).json({ error: result.message, invalidTime: true });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

function recalculateAthleteState(athleteId, data) {
    const athlete = data.athletes.find(a => a.id === athleteId);
    if (!athlete) return;

    const cat = data.categories.find(c => c.id === athlete.category_id);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : {};
    const isTT = isTimeTrialRace(cfg);

    const activeLaps = data.laps.filter(l => l.athlete_id === athleteId && !l.removed);
    activeLaps.sort((a, b) => {
        const timeA = timeStrToSeconds(a.raw_time || a.corrected_time || 0);
        const timeB = timeStrToSeconds(b.raw_time || b.corrected_time || 0);
        if (timeA !== timeB) return timeA - timeB;
        return a.id - b.id;
    });

    activeLaps.forEach((lap, idx) => {
        lap.lap_number = idx + 1;
        if (isTT) {
            const startTime = getAthleteStartTime(athlete);
            if (startTime && lap.raw_time) {
                const netSecs = TimeService.calculateNetTimeSeconds(lap.raw_time, startTime);
                lap.corrected_time = netSecs >= 0 ? secondsToTimeStr(netSecs, true) : '-';
            } else {
                lap.corrected_time = '-';
            }
        }
    });

    const authStatus = getAthleteAuthoritativeStatus(athlete, data);
    athlete.status = authStatus.status;
}

function clearAllTimingAndLaps(projectName) {
    if (!projectName) throw new Error('Açık bir yarış projesi bulunamadı');
    const data = loadProjectData(projectName);
    const cfg = loadProjectConfig(projectName) || {};
    const isTT = isTimeTrialRace(cfg);
    const clk = loadClockState(projectName);

    // 1. Remove all timing and lap records
    data.laps = [];
    data.nextLapId = 1;

    // 2. Recalculate each athlete's status
    // Master data (id, bib, names, licenses, team, category_id, birth_year, Çıkış Saati) remains completely untouched
    // Special statuses (DQ, DNF, DNS, OTL) are preserved
    data.athletes.forEach(athlete => {
        const rawStatus = String(athlete.status || 'registered').toLowerCase();
        if (['dq', 'dnf', 'dns', 'otl'].includes(rawStatus)) {
            if (rawStatus === 'otl' && athlete.original_data) {
                athlete.original_data.laps_completed = 0;
                athlete.original_data.raw_time = '-';
                athlete.original_data.corrected_time = '-';
                athlete.original_data.last_lap_time = '-';
                athlete.original_data.adjusted_seconds = null;
                athlete.original_data.adjusted_time = '-';
                athlete.original_data.gap = '-';
            }
            return;
        }

        if (isTT) {
            const startTimeStr = getAthleteStartTime(athlete);
            if (startTimeStr && isAthleteStartedTimeTrial(startTimeStr, clk)) {
                athlete.status = 'started';
            } else {
                athlete.status = 'registered';
            }
        } else {
            if (clk && clk.running) {
                athlete.status = 'active';
            } else {
                athlete.status = 'registered';
            }
        }
    });

    saveProjectData(projectName, data);
    return data;
}

function clearAllAthleteStatuses(projectName) {
    if (!projectName) throw new Error('Açık bir yarış projesi bulunamadı');
    const data = loadProjectData(projectName);
    const cfg = loadProjectConfig(projectName) || {};
    const clk = loadClockState(projectName);

    // Remove DNS, DNF, DQ, OTL from all athletes in the current race
    // Timing data, lap records, exit times, and athlete registrations are preserved
    data.athletes.forEach(athlete => {
        const rawStatus = String(athlete.status || 'registered').toLowerCase();
        if (['dq', 'dnf', 'dns', 'otl'].includes(rawStatus) || athlete.original_status || athlete.original_data || athlete.otl_timestamp) {
            delete athlete.original_status;
            delete athlete.original_data;
            delete athlete.otl_timestamp;
            athlete.status = 'registered';
        }
        recalculateAthleteState(athlete.id, data);
        const authStatus = getAthleteAuthoritativeStatus(athlete, data, clk);
        athlete.status = authStatus.status;
    });

    saveProjectData(projectName, data);
    return data;
}

app.post('/api/timing/clear-all', requireActiveProject, (req, res) => {
    try {
        clearAllTimingAndLaps(activeProjectName);
        res.json({ success: true, message: 'Tüm zaman ve tur kayıtları silindi' });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Zaman ve tur kayıtları silinemedi' });
    }
});

app.post('/api/athletes/clear-statuses', requireActiveProject, (req, res) => {
    try {
        clearAllAthleteStatuses(activeProjectName);
        res.json({ success: true, message: 'Tüm sporcuların DNS, DNF, DQ ve OTL durumları silindi' });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Durumlar silinemedi' });
    }
});

app.post('/api/athlete/status/clear-all', requireActiveProject, (req, res) => {
    try {
        clearAllAthleteStatuses(activeProjectName);
        res.json({ success: true, message: 'Tüm sporcuların DNS, DNF, DQ ve OTL durumları silindi' });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Durumlar silinemedi' });
    }
});

app.delete('/api/laps/all', requireActiveProject, (req, res) => {
    try {
        clearAllTimingAndLaps(activeProjectName);
        res.json({ success: true, message: 'Tüm zaman ve tur kayıtları silindi' });
    } catch (err) {
        res.status(500).json({ error: err.message || 'Zaman ve tur kayıtları silinemedi' });
    }
});

app.delete('/api/laps/:lap_id', requireActiveProject, (req, res) => {
    if (req.params.lap_id === 'all') {
        try {
            clearAllTimingAndLaps(activeProjectName);
            return res.json({ success: true, message: 'Tüm zaman ve tur kayıtları silindi' });
        } catch (err) {
            return res.status(500).json({ error: err.message || 'Zaman ve tur kayıtları silinemedi' });
        }
    }
    const lapId = Number(req.params.lap_id);
    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (!lap) {
        return res.status(404).json({ error: 'Tur kaydı bulunamadı' });
    }
    lap.removed = true;
    recalculateAthleteState(lap.athlete_id, data);
    saveProjectData(activeProjectName, data);
    res.json({ success: true });
});

app.post('/api/laps/:lap_id/restore', requireActiveProject, (req, res) => {
    const lapId = Number(req.params.lap_id);
    if (isNaN(lapId) || lapId <= 0) {
        return res.status(400).json({ error: 'Geçersiz tur ID' });
    }

    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (!lap) {
        return res.status(404).json({ error: 'Tur kaydı bulunamadı' });
    }
    if (!lap.removed) {
        return res.status(400).json({ error: 'Tur kaydı zaten aktif' });
    }

    lap.removed = false;
    recalculateAthleteState(lap.athlete_id, data);
    saveProjectData(activeProjectName, data);

    const athlete = data.athletes.find(a => a.id === lap.athlete_id);

    res.json({
        success: true,
        message: 'Tur kaydı başarıyla geri yüklendi',
        lap: lap,
        athlete_status: athlete ? athlete.status : null
    });
});

app.put('/api/laps/:lap_id/penalty', requireActiveProject, (req, res) => {
    const lapId = Number(req.params.lap_id);
    const penaltySeconds = Number(req.body?.penalty_seconds || 0);
    if (penaltySeconds < 0) return res.status(400).json({ error: 'Ceza süresi negatif olamaz' });

    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (lap) {
        lap.penalty_seconds = penaltySeconds;
        saveProjectData(activeProjectName, data);
    }
    res.json({ success: true });
});

app.put('/api/athlete/:bib_number/status', requireActiveProject, (req, res) => {
    const bib = Number(req.params.bib_number);
    const status = req.body?.status;
    const validStatuses = ['registered', 'dns', 'dnf', 'dq', 'finished', 'otl'];
    if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Bilinmeyen durum '${status}'` });
    }

    const data = loadProjectData(activeProjectName);
    const athlete = data.athletes.find(a => a.bib_number === bib);
    if (!athlete) return res.status(404).json({ error: `${bib} numaralı sporcu bulunamadı` });

    if (status === 'otl') {
        if (athlete.status !== 'otl') {
            const currentEntries = computeAthleteCurrentState(data);
            const currentEntry = currentEntries.find(e => e.athlete_id === athlete.id);
            if (currentEntry) {
                athlete.original_data = {
                    status: athlete.status || 'registered',
                    laps_completed: currentEntry.laps_completed,
                    raw_time: currentEntry.raw_time,
                    corrected_time: currentEntry.corrected_time,
                    last_lap_time: currentEntry.last_lap_time,
                    adjusted_seconds: currentEntry.adjusted_seconds,
                    adjusted_time: currentEntry.adjusted_time,
                    gap: currentEntry.gap
                };
            }
            athlete.original_status = athlete.status || 'registered';
            athlete.otl_timestamp = Date.now();
            athlete.status = 'otl';
        }
    } else if (status === 'registered') {
        delete athlete.original_status;
        delete athlete.original_data;
        delete athlete.otl_timestamp;
        athlete.status = 'registered';
        recalculateAthleteState(athlete.id, data);
        const authStatus = getAthleteAuthoritativeStatus(athlete, data);
        athlete.status = authStatus.status;
    } else {
        athlete.status = status;
    }

    saveProjectData(activeProjectName, data);
    res.json({ success: true, status: athlete.status });
});

app.post('/api/results/apply-time-cutoff', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const categoryName = req.body?.category_name;
    const percentage = parseFloat(req.body?.percentage);
    const affectedBibs = Array.isArray(req.body?.affected_bibs) ? req.body.affected_bibs.map(Number) : null;

    if (!categoryName) {
        return res.status(400).json({ error: 'Kategori adı gereklidir.' });
    }
    if (isNaN(percentage) || percentage < 1 || percentage > 100) {
        return res.status(400).json({ error: 'Yüzde değeri 1 ile 100 arasında olmalıdır.' });
    }

    const cat = data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
    if (!cat) {
        return res.status(404).json({ error: 'Kategori bulunamadı.' });
    }

    const entries = computeAthleteCurrentState(data);
    const catEntries = entries.filter(e => e.category_name.toLowerCase() === categoryName.toLowerCase());

    const validEntries = catEntries.filter(e => {
        const s = (e.status || '').toLowerCase();
        return s !== 'dnf' && s !== 'dns' && s !== 'dq' && s !== 'otl' && e.adjusted_seconds > 0;
    });

    if (validEntries.length === 0) {
        return res.status(400).json({ error: 'Bu kategoride geçerli zamanı olan lider sporcu bulunmuyor.' });
    }

    validEntries.sort((a, b) => {
        if (b.laps_completed !== a.laps_completed) {
            return b.laps_completed - a.laps_completed;
        }
        return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
    });

    const leader = validEntries[0];
    const leaderTimeSecs = leader.adjusted_seconds;
    const cutoffSecs = leaderTimeSecs * (1 + percentage / 100);
    const effectiveCutoffSecs = Math.ceil(cutoffSecs);

    let count = 0;
    const now = Date.now();
    let seq = 0;
    data.athletes.forEach(athlete => {
        if (athlete.category_id === cat.id) {
            const entry = catEntries.find(e => e.athlete_id === athlete.id || e.bib_number === athlete.bib_number);
            if (entry) {
                const s = (entry.status || '').toLowerCase();
                if (s !== 'dnf' && s !== 'dns' && s !== 'dq' && s !== 'otl') {
                    const isAffected = affectedBibs
                        ? affectedBibs.includes(Number(athlete.bib_number))
                        : (entry.adjusted_seconds && entry.adjusted_seconds >= (effectiveCutoffSecs - 0.0001));

                    if (isAffected) {
                        if (athlete.status !== 'otl') {
                            athlete.original_data = {
                                status: athlete.status || 'registered',
                                laps_completed: entry.laps_completed,
                                raw_time: entry.raw_time,
                                corrected_time: entry.corrected_time,
                                last_lap_time: entry.last_lap_time,
                                adjusted_seconds: entry.adjusted_seconds,
                                adjusted_time: entry.adjusted_time,
                                gap: entry.gap
                            };
                            athlete.original_status = athlete.status || 'registered';
                            athlete.otl_timestamp = now + seq;
                            seq++;
                            athlete.status = 'otl';
                            count++;
                        }
                    }
                }
            }
        }
    });

    saveProjectData(activeProjectName, data);

    res.json({
        success: true,
        affectedCount: count,
        categoryName: cat.name
    });
});

// Helper for results computation
function computeAthleteCurrentState(data) {
    const cfg = (data && data.config) ? data.config : (activeProjectName ? loadProjectConfig(activeProjectName) : null);
    const isTT = isTimeTrialRace(cfg);
    const isLapRace = cfg ? (cfg.is_lap_race !== false) : true;

    const entries = data.athletes.map(athlete => {
        const cat = data.categories.find(c => c.id === athlete.category_id);
        const categoryName = cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel');
        const sub = (cat && Array.isArray(cat.subcategories)) ? cat.subcategories.find(s => s.id === athlete.subcategory_id) : null;
        const subcategoryName = sub ? sub.name : null;
        const athleteStartTime = getAthleteStartTime(athlete);
        const printStartTime = athlete.print_start_time || athlete.saat || '-';

        let categoryTotalDistance = 0;
        if (sub && sub.total_distance_km !== undefined && sub.total_distance_km !== null && parseFloat(sub.total_distance_km) > 0) {
            categoryTotalDistance = parseFloat(sub.total_distance_km);
        } else if (sub && sub.distance_km !== undefined && sub.distance_km !== null && parseFloat(sub.distance_km) > 0) {
            categoryTotalDistance = parseFloat(sub.distance_km);
        } else if (cat && cat.total_distance_km !== undefined && cat.total_distance_km !== null && parseFloat(cat.total_distance_km) > 0) {
            categoryTotalDistance = parseFloat(cat.total_distance_km);
        } else if (cat && cat.distance_km !== undefined && cat.distance_km !== null && parseFloat(cat.distance_km) > 0) {
            categoryTotalDistance = parseFloat(cat.distance_km);
        } else if (cfg?.total_distance_km !== undefined && cfg?.total_distance_km !== null && parseFloat(cfg.total_distance_km) > 0) {
            categoryTotalDistance = parseFloat(cfg.total_distance_km);
        } else if (cfg?.race_distance_km !== undefined && cfg?.race_distance_km !== null && parseFloat(cfg.race_distance_km) > 0) {
            categoryTotalDistance = parseFloat(cfg.race_distance_km);
        }

        let categoryLapDistance = cat ? (parseFloat(cat.lap_distance_km || 0)) : 0;
        let categoryFirstLapDiff = cat ? Boolean(cat.first_lap_different) : false;
        let categoryFirstLapDist = cat ? (parseFloat(cat.first_lap_distance_km || 0)) : 0;
        let categoryNumLaps = cat ? (parseInt(cat.number_of_laps || cat.laps, 10) || 1) : 1;

        const athleteLaps = data.laps
            .filter(l => l.athlete_id === athlete.id && !l.removed)
            .sort((a, b) => a.id - b.id);

        const penaltySeconds = athleteLaps.reduce((sum, l) => sum + (l.penalty_seconds || 0), 0);

        let lapsCompleted = 0;
        let rawTime = null;
        let correctedTime = null;
        let adjustedSeconds = null;
        let adjustedTime = null;
        let lastLapTime = null;
        let latestLapId = null;

        if (isTT) {
            if (athleteLaps.length >= 1) {
                const finishLap = athleteLaps[athleteLaps.length - 1];
                lapsCompleted = 1;
                rawTime = finishLap ? finishLap.raw_time : null;
                latestLapId = finishLap ? finishLap.id : null;
                if (rawTime && athleteStartTime) {
                    const netSecs = TimeService.calculateNetTimeSeconds(rawTime, athleteStartTime);
                    if (netSecs >= 0) {
                        adjustedSeconds = netSecs + penaltySeconds;
                        adjustedTime = formatRaceTime(adjustedSeconds, true);
                        correctedTime = adjustedTime;
                        lastLapTime = adjustedTime;
                    }
                }
            } else {
                rawTime = '-';
                adjustedSeconds = null;
                adjustedTime = '-';
                correctedTime = '-';
                lastLapTime = '-';
                lapsCompleted = 0;
                latestLapId = null;
            }
        } else {
            if (athleteLaps.length > 0) {
                const latest = athleteLaps[athleteLaps.length - 1];
                lapsCompleted = latest.lap_number;
                rawTime = latest.raw_time;
                correctedTime = correctTime(rawTime, cat, data, athlete);
                const correctedSeconds = timeStrToSeconds(correctedTime);
                adjustedSeconds = correctedSeconds + penaltySeconds;
                adjustedTime = formatRaceTime(adjustedSeconds, isTT);
                latestLapId = latest.id;

                if (athleteLaps.length >= 2) {
                    const prevRaw = athleteLaps[athleteLaps.length - 2].raw_time;
                    const prevCorrected = correctTime(prevRaw, cat, data, athlete);
                    const prevSeconds = timeStrToSeconds(prevCorrected);
                    const lastLapSecs = Math.max(0.0, correctedSeconds - prevSeconds);
                    lastLapTime = formatRaceTime(lastLapSecs, isTT);
                } else {
                    lastLapTime = formatRaceTime(correctedSeconds, isTT);
                }
            } else {
                rawTime = '-';
                adjustedSeconds = null;
                adjustedTime = '-';
                correctedTime = '-';
                lastLapTime = '-';
                lapsCompleted = 0;
                latestLapId = null;
            }
        }

        const authStatus = getAthleteAuthoritativeStatus(athlete, data);
        athlete.status = authStatus.status;

        const completedDistance = TimeService.calculateAthleteCompletedDistanceKm(cat, sub, lapsCompleted, isLapRace, cfg);

        let avgSpeedKmh = null;
        let avgSpeedStr = '-';
        let avgSpeedVal = '';

        const isNonFinisherStatus = ['dnf', 'dns', 'dq', 'otl', 'not_started'].includes(String(athlete.status || '').toLowerCase());

        if (!isNonFinisherStatus && typeof adjustedSeconds === 'number' && adjustedSeconds > 0 && completedDistance > 0) {
            avgSpeedKmh = TimeService.calculateAverageSpeedKmh(completedDistance, adjustedSeconds);
            if (avgSpeedKmh !== null) {
                avgSpeedStr = `${avgSpeedKmh.toFixed(2)} km/h`;
                avgSpeedVal = `${avgSpeedKmh.toFixed(2)} km/h`;
            }
        }

        return {
            athlete_id: athlete.id,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            full_name: `${athlete.first_name} ${athlete.last_name}`.trim(),
            gender: athlete.gender || null,
            license_number: athlete.license_number,
            team: athlete.team,
            birth_year: athlete.birth_year,
            athlete_start_time: athleteStartTime || '-',
            print_start_time: printStartTime,
            saat: printStartTime,
            category_id: athlete.category_id,
            category_name: categoryName,
            subcategory_id: athlete.subcategory_id || null,
            subcategory_name: subcategoryName,
            category_total_distance_km: categoryTotalDistance ? parseFloat(categoryTotalDistance.toFixed(2)) : null,
            completed_distance_km: completedDistance ? parseFloat(completedDistance.toFixed(2)) : 0,
            avg_speed_kmh: avgSpeedKmh,
            avg_speed_str: avgSpeedStr,
            avg_speed: avgSpeedVal,
            status: athlete.status,
            otl_timestamp: athlete.otl_timestamp || null,
            laps_completed: lapsCompleted,
            raw_time: rawTime,
            corrected_time: correctedTime,
            last_lap_time: lastLapTime,
            penalty_seconds: penaltySeconds,
            adjusted_seconds: adjustedSeconds,
            adjusted_time: adjustedTime,
            latest_lap_id: latestLapId,
            is_unknown: Boolean(athlete.is_unknown || athlete.first_name === 'Unknown' || categoryName === 'Unknown')
        };
    });

    return attachCategoryRanks(data, entries);
}

function attachCategoryRanks(data, entries) {
    const cfg = (data && data.config) ? data.config : (activeProjectName ? loadProjectConfig(activeProjectName) : null);
    const raceType = getRaceType(cfg);
    const isTT = isTimeTrialRace(cfg);
    const tierPosLabel = { 1: '-', 2: 'OTL', 3: 'DNF', 4: 'DNS', 5: 'DQ' };
    const byCategory = {};

    entries.forEach(e => {
        const catName = e.category_name || (data.categories[0] ? data.categories[0].name : 'Genel');
        if (!byCategory[catName]) byCategory[catName] = [];
        byCategory[catName].push(e);
    });

    Object.keys(byCategory).forEach(catName => {
        const catGroup = byCategory[catName];

        const sorted = [...catGroup].sort((a, b) => {
            const tierA = tierOf(a, raceType);
            const tierB = tierOf(b, raceType);
            if (tierA !== tierB) return tierA - tierB;
            if (tierA === 0) {
                if (isTT) {
                    const aFinished = a.status === 'finished' && a.adjusted_seconds != null;
                    const bFinished = b.status === 'finished' && b.adjusted_seconds != null;
                    if (aFinished && !bFinished) return -1;
                    if (!aFinished && bFinished) return 1;
                    if (aFinished && bFinished) {
                        return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
                    }
                    return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
                }
                if (b.laps_completed !== a.laps_completed) {
                    return b.laps_completed - a.laps_completed;
                }
                return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
            }
            if (tierA === 2) { // OTL: latest OTL first
                const tsA = a.otl_timestamp || 0;
                const tsB = b.otl_timestamp || 0;
                if (tsA !== tsB) return tsB - tsA;
                return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
            }
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        });

        let classifiedCounter = 0;
        sorted.forEach(entry => {
            const t = tierOf(entry, raceType);
            if (t === 0) {
                if (isTT) {
                    if (entry.status === 'finished' && entry.adjusted_seconds != null) {
                        classifiedCounter++;
                        entry.category_position = classifiedCounter;
                    } else {
                        entry.category_position = '-';
                    }
                } else {
                    classifiedCounter++;
                    entry.category_position = classifiedCounter;
                }
            } else {
                entry.category_position = tierPosLabel[t] || '-';
            }
        });
    });

    return entries;
}

function tierOf(entry, raceType = 'turlu') {
    if (!entry) return 1;
    const s = String(entry.status || '').toLowerCase();
    if (s === 'otl') return 2;
    if (s === 'dnf') return 3;
    if (s === 'dns') return 4;
    if (s === 'dq') return 5;

    if (raceType === 'zamana_karsi') {
        if (s === 'finished' && typeof entry.adjusted_seconds === 'number' && entry.adjusted_seconds > 0) {
            return 0;
        }
        return 1;
    } else if (raceType === 'tek_gecis') {
        if ((s === 'finished' || (entry.laps_completed && entry.laps_completed >= 1)) && typeof entry.adjusted_seconds === 'number' && entry.adjusted_seconds > 0) {
            return 0;
        }
        return 1;
    } else {
        // Turlu Yarış: active athletes are those who have finished OR completed at least 1 lap
        if (s === 'finished' || (typeof entry.laps_completed === 'number' && entry.laps_completed > 0)) {
            return 0;
        }
        return 1;
    }
}

function rankGroup(entries, cfg = null) {
    if (!cfg && activeProjectName) {
        cfg = loadProjectConfig(activeProjectName);
    }
    const raceType = getRaceType(cfg);
    const isTT = raceType === 'zamana_karsi';
    const isTekGecis = raceType === 'tek_gecis';
    const tierPosLabel = { 1: '-', 2: 'OTL', 3: 'DNF', 4: 'DNS', 5: 'DQ' };

    const ordered = [...entries].sort((a, b) => {
        const tierA = tierOf(a, raceType);
        const tierB = tierOf(b, raceType);
        if (tierA !== tierB) return tierA - tierB;

        if (tierA === 0) {
            if (isTT) {
                // 1. Zamana Karşı: sorted by Net Time (adjusted_seconds) ASC
                const aFinished = a.status === 'finished' && typeof a.adjusted_seconds === 'number' && a.adjusted_seconds > 0;
                const bFinished = b.status === 'finished' && typeof b.adjusted_seconds === 'number' && b.adjusted_seconds > 0;
                if (aFinished && !bFinished) return -1;
                if (!aFinished && bFinished) return 1;
                if (aFinished && bFinished) {
                    return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
                }
                return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
            } else if (isTekGecis) {
                // 2. Tek Geçiş: sorted by finish time (adjusted_seconds) ASC
                const aFinished = (a.status === 'finished' || (a.laps_completed && a.laps_completed >= 1)) && typeof a.adjusted_seconds === 'number' && a.adjusted_seconds > 0;
                const bFinished = (b.status === 'finished' || (b.laps_completed && b.laps_completed >= 1)) && typeof b.adjusted_seconds === 'number' && b.adjusted_seconds > 0;
                if (aFinished && !bFinished) return -1;
                if (!aFinished && bFinished) return 1;
                if (aFinished && bFinished) {
                    return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
                }
                return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
            } else {
                // 3. Turlu Yarış:
                // Rule 1: Highest completed laps first (laps_completed DESC)
                const lapsA = Number(a.laps_completed) || 0;
                const lapsB = Number(b.laps_completed) || 0;
                if (lapsB !== lapsA) {
                    return lapsB - lapsA;
                }
                // Rule 2: Among athletes with equal laps, shortest elapsed time first
                const timeA = (typeof a.adjusted_seconds === 'number' && a.adjusted_seconds > 0) ? a.adjusted_seconds : 99999999;
                const timeB = (typeof b.adjusted_seconds === 'number' && b.adjusted_seconds > 0) ? b.adjusted_seconds : 99999999;
                if (timeA !== timeB) {
                    return timeA - timeB;
                }
                return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
            }
        }

        if (tierA === 2) { // OTL: latest OTL first
            const tsA = a.otl_timestamp || 0;
            const tsB = b.otl_timestamp || 0;
            if (tsA !== tsB) return tsB - tsA;
            return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
        }

        return (Number(a.bib_number) || 0) - (Number(b.bib_number) || 0);
    });

    let counter = 0;
    ordered.forEach(entry => {
        const t = tierOf(entry, raceType);
        if (t === 0) {
            if (isTT) {
                if (entry.status === 'finished' && typeof entry.adjusted_seconds === 'number' && entry.adjusted_seconds > 0) {
                    counter++;
                    entry.position = counter;
                } else {
                    entry.position = '-';
                }
            } else {
                counter++;
                entry.position = counter;
            }
        } else {
            entry.position = tierPosLabel[t] || '-';
        }
    });

    return ordered;
}

function calculateCategoryGap(entry, leader, raceType = 'turlu', cfg = null) {
    if (!entry) return '-';
    const t = tierOf(entry, raceType);
    if (t >= 3 || t === 1) return '-'; // Non-finishers (DNF, DNS, DQ) and Not Started get '-'
    if (t === 2) return '-'; // OTL gets '-'
    if (!leader || typeof entry.adjusted_seconds !== 'number' || entry.adjusted_seconds <= 0) return '-';

    const isTT = raceType === 'zamana_karsi';

    if (raceType === 'turlu') {
        const leaderLaps = Number(leader.laps_completed) || 0;
        const entryLaps = Number(entry.laps_completed) || 0;
        const lapDeficit = leaderLaps - entryLaps;

        if (lapDeficit > 0) {
            return lapDeficit === 1 ? '-1 Lap' : `-${lapDeficit} Laps`;
        } else {
            const gapSecs = entry.adjusted_seconds - leader.adjusted_seconds;
            return gapSecs <= 0.0001 ? '-' : formatGapTime(gapSecs, false);
        }
    } else if (raceType === 'tek_gecis') {
        const gapSecs = entry.adjusted_seconds - leader.adjusted_seconds;
        return gapSecs <= 0.0001 ? '-' : formatGapTime(gapSecs, false);
    } else {
        // Zamana Karşı (Time Trial)
        const gapSecs = entry.adjusted_seconds - leader.adjusted_seconds;
        return gapSecs <= 0.0001 ? '-' : formatGapTime(gapSecs, true);
    }
}

function findCategoryLeader(ordered, cfg = null) {
    if (!Array.isArray(ordered) || ordered.length === 0) return null;
    if (!cfg && activeProjectName) {
        cfg = loadProjectConfig(activeProjectName);
    }
    const raceType = getRaceType(cfg);

    if (raceType === 'zamana_karsi') {
        // Time Trial: Category Leader must strictly be the fastest FINISHED athlete with valid Net Time
        return ordered.find(e => e.status === 'finished' && typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || null;
    } else if (raceType === 'tek_gecis') {
        // Tek Geçiş: Category Leader is the fastest finished athlete in this category
        return ordered.find(e => tierOf(e, raceType) === 0 && typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || null;
    } else {
        // Turlu Yarış: Category Leader is the valid athlete with the highest laps_completed and shortest elapsed time
        return ordered.find(e => tierOf(e, raceType) === 0 && typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0 && (Number(e.laps_completed) || 0) > 0) || null;
    }
}

function applyResultsDisplayRules(ordered, cfg = null) {
    if (!Array.isArray(ordered)) return [];
    if (!cfg && activeProjectName) {
        cfg = loadProjectConfig(activeProjectName);
    }
    const raceType = getRaceType(cfg);
    const leader = findCategoryLeader(ordered, cfg);

    ordered.forEach(entry => {
        const t = tierOf(entry, raceType);
        if (t === 0) {
            entry.gap = calculateCategoryGap(entry, leader, raceType, cfg);
            if (raceType === 'turlu' && leader) {
                const leaderLaps = Number(leader.laps_completed) || 0;
                const entryLaps = Number(entry.laps_completed) || 0;
                if (leaderLaps > entryLaps && entryLaps > 0) {
                    entry.adjusted_time = '-';
                }
            }
        } else if (t === 2) { // OTL
            entry.position = 'OTL';
            entry.category_position = 'OTL';
            entry.gap = '-';
            entry.avg_speed_kmh = null;
            entry.avg_speed_str = '-';
            entry.avg_speed = '';
        } else {
            entry.gap = '-';
            entry.avg_speed_kmh = null;
            entry.avg_speed_str = '-';
            entry.avg_speed = '';
        }

        if (t >= 3) { // DNF, DNS, DQ
            entry.laps_completed = null;
            entry.adjusted_time = null;
            entry.gap = '-';
            entry.avg_speed_kmh = null;
            entry.avg_speed_str = '-';
            entry.avg_speed = '';
        }
    });

    return ordered;
}

app.get('/api/timing/board', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const raceType = getRaceType(cfg);
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const catOrderMap = {};
    data.categories.forEach((cat, idx) => { catOrderMap[cat.name] = idx; });

    const categoryNames = Object.keys(byCategory).sort((a, b) => {
        const isAUnknown = a.toLowerCase() === 'unknown' || a.toLowerCase() === 'bilinmeyen';
        const isBUnknown = b.toLowerCase() === 'unknown' || b.toLowerCase() === 'bilinmeyen';
        if (isAUnknown && !isBUnknown) return 1;
        if (!isAUnknown && isBUnknown) return -1;
        const orderA = catOrderMap[a] !== undefined ? catOrderMap[a] : 999;
        const orderB = catOrderMap[b] !== undefined ? catOrderMap[b] : 999;
        return orderA - orderB;
    });

    const board = {};
    categoryNames.forEach(catName => {
        const ranked = applyResultsDisplayRules(rankGroup(byCategory[catName], cfg), cfg);
        board[catName] = { active: [], not_started: [], otl: [], dnf: [], dns: [], dq: [] };

        ranked.forEach(entry => {
            const t = tierOf(entry, raceType);
            const bucketMap = { 0: 'active', 1: 'not_started', 2: 'otl', 3: 'dnf', 4: 'dns', 5: 'dq' };
            const bucket = bucketMap[t] || 'not_started';

            board[catName][bucket].push({
                athlete_id: entry.athlete_id,
                bib_number: entry.bib_number,
                first_name: entry.first_name,
                last_name: entry.last_name,
                gender: entry.gender || null,
                license_number: entry.license_number,
                team: entry.team,
                status: entry.status,
                category_id: entry.category_id,
                category_name: entry.category_name || catName,
                subcategory_id: entry.subcategory_id || null,
                subcategory_name: entry.subcategory_name || null,
                athlete_start_time: entry.athlete_start_time || '-',
                raw_time: entry.raw_time || '-',
                lap_count: entry.laps_completed != null ? entry.laps_completed : '-',
                laps_completed: entry.laps_completed != null ? entry.laps_completed : 0,
                elapsed_time: entry.adjusted_time || '-',
                adjusted_seconds: entry.adjusted_seconds != null ? entry.adjusted_seconds : null,
                gap: entry.gap || '-',
                last_lap_time: entry.last_lap_time || '-',
                category_position: entry.position,
                latest_lap_id: entry.latest_lap_id,
                is_unknown: Boolean(entry.is_unknown),
                otl_timestamp: entry.otl_timestamp || null
            });
        });
    });

    res.json(board);
});

// --- Results API ---
app.get('/api/results/overall', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const entries = computeAthleteCurrentState(data);
    res.json(applyResultsDisplayRules(rankGroup(entries, cfg), cfg));
});

app.get('/api/results/by-category', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const result = {};
    Object.keys(byCategory).forEach(catName => {
        result[catName] = applyResultsDisplayRules(rankGroup(byCategory[catName], cfg), cfg);
    });

    res.json(result);
});

app.get('/api/results/category-counts', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isLap = cfg ? cfg.is_lap_race !== false : true;
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const counts = {};
    Object.keys(byCategory).forEach(catName => {
        const catGroup = applyResultsDisplayRules(rankGroup(byCategory[catName], cfg), cfg);
        counts[catName] = {
            starters: catGroup.filter(e => e.status !== 'dns' && e.status !== 'not_started').length,
            finishers: catGroup.filter(e => {
                const s = String(e.status || '').toLowerCase();
                if (s === 'dns' || s === 'not_started' || s === 'dnf' || s === 'dq' || s === 'otl') return false;
                const hasValidRank = (typeof e.position === 'number' && e.position > 0) || (!isNaN(parseInt(e.position, 10)) && parseInt(e.position, 10) > 0);
                const hasValidFinishTime = (typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || (e.adjusted_time && e.adjusted_time !== '-' && e.adjusted_time !== '');
                const isIncomplete = (e.gap && typeof e.gap === 'string' && /-\s*\d+\s*Lap/i.test(e.gap)) || (typeof e.laps_completed === 'number' && e.laps_completed > 0 && isLap);
                return hasValidRank && (hasValidFinishTime || isIncomplete);
            }).length,
            dnf: catGroup.filter(e => e.status === 'dnf').length,
            dns: catGroup.filter(e => e.status === 'dns' || e.status === 'not_started').length,
            dq: catGroup.filter(e => e.status === 'dq').length,
            otl: catGroup.filter(e => e.status === 'otl').length
        };
    });

    res.json(counts);
});

app.get('/api/results/by-team', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const entries = computeAthleteCurrentState(data);

    const byTeam = {};
    entries.forEach(e => {
        const team = e.team || 'Unattached';
        if (!byTeam[team]) byTeam[team] = [];
        byTeam[team].push(e);
    });

    const summary = Object.keys(byTeam).map(team => {
        const members = byTeam[team];
        const finishers = members.filter(m => m.status === 'finished');
        return {
            team: team,
            athlete_count: members.length,
            finisher_count: finishers.length
        };
    });

    summary.sort((a, b) => b.finisher_count - a.finisher_count);
    res.json(summary);
});

app.get('/api/results/fastest-laps', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;
    const byAthlete = {};

    data.laps.filter(l => !l.removed).forEach(lap => {
        if (!byAthlete[lap.athlete_id]) byAthlete[lap.athlete_id] = [];
        byAthlete[lap.athlete_id].push(lap);
    });

    const splits = [];
    Object.keys(byAthlete).forEach(athleteId => {
        const athlete = data.athletes.find(a => a.id === Number(athleteId));
        if (!athlete) return;
        const cat = data.categories.find(c => c.id === athlete.category_id);
        const laps = byAthlete[athleteId].sort((a, b) => a.lap_number - b.lap_number);

        let prevSecs = 0.0;
        laps.forEach(lap => {
            const currSecs = timeStrToSeconds(lap.corrected_time);
            const splitSecs = Math.max(0.0, currSecs - prevSecs);
            splits.push({
                bib_number: athlete.bib_number,
                full_name: `${athlete.first_name} ${athlete.last_name}`.trim(),
                category_name: cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel'),
                lap_number: lap.lap_number,
                split_seconds: Number(splitSecs.toFixed(2)),
                split_time: formatRaceTime(splitSecs, isTT)
            });
            prevSecs = currSecs;
        });
    });

    splits.sort((a, b) => a.split_seconds - b.split_seconds);
    res.json(splits.slice(0, 10));
});

function handlePodiumExport(req, res) {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Aktif bir yarış projesi bulunamadı.' });
    }
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryName = req.query.category || req.body?.category || '';
    const subcategoryName = req.query.subcategory || req.body?.subcategory || '';
    const subcategoryId = req.query.subcategory_id ? Number(req.query.subcategory_id) : (req.body?.subcategory_id ? Number(req.body.subcategory_id) : null);
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('Podium', subcategoryName ? `${categoryName}_${subcategoryName}` : categoryName, 'pdf', clientTimestamp, req.timeZone);
    const raceName = (req.body?.race_name || config?.name || 'Yarış').trim();

    // Client sent explicit categoriesData
    if (req.method === 'POST' && req.body && Array.isArray(req.body.categoriesData)) {
        return generatePodiumPDF(res, {
            raceName,
            subtitle: req.body.subtitle || (categoryName ? (subcategoryName ? `${categoryName} - ${subcategoryName}` : categoryName) : 'Tüm Kategoriler'),
            config,
            categoriesData: req.body.categoriesData,
            filename: exportFilename,
            timeZone: req.timeZone,
            printTime: clientPrintTime
        });
    }

    // Build from server data
    const entries = computeAthleteCurrentState(data);
    const definedCats = data.categories || [];
    let catsToExport = [];
    if (categoryName && categoryName !== '__all__' && categoryName !== 'Tüm Kategoriler' && categoryName !== 'Tum Kategoriler') {
        catsToExport = [categoryName];
    } else {
        catsToExport = definedCats.map(c => c.name);
        const presentCats = Array.from(new Set(entries.map(e => e.category_name).filter(Boolean)));
        presentCats.forEach(c => {
            if (!catsToExport.includes(c)) catsToExport.push(c);
        });
    }

    const categoriesData = [];
    catsToExport.forEach(catName => {
        const catObj = definedCats.find(c => c.name.toLowerCase() === catName.toLowerCase());
        let catEntries = entries.filter(e => (e.category_name || '').toLowerCase() === catName.toLowerCase());
        
        if (subcategoryId || subcategoryName) {
            catEntries = catEntries.filter(e => {
                if (subcategoryId && e.subcategory_id != null) return Number(e.subcategory_id) === subcategoryId;
                if (subcategoryName && e.subcategory_name) return e.subcategory_name.trim().toLowerCase() === subcategoryName.trim().toLowerCase();
                return false;
            });
        }

        let ranked = applyResultsDisplayRules(rankGroup(catEntries, config), config);
        
        // Filter only valid top 3 (exclude OTL, DNF, DNS, DQ)
        const valid = ranked.filter(r => {
            const s = (r.status || '').toLowerCase();
            if (['otl', 'dnf', 'dns', 'dq', 'not_started'].includes(s)) return false;
            const posNum = Number(r.position);
            return !isNaN(posNum) && posNum > 0;
        }).slice(0, 3);

        const subName = subcategoryName || (subcategoryId && catObj && Array.isArray(catObj.subcategories) ? (catObj.subcategories.find(s => s.id === subcategoryId)?.name) : null);

        categoriesData.push({
            categoryName: catName,
            mainCategoryName: catName,
            subcategoryName: subName || null,
            subcategoryId: subcategoryId || null,
            color: catObj?.color || '#3b82f6',
            athletes: valid
        });
    });

    return generatePodiumPDF(res, {
        raceName,
        subtitle: categoryName ? categoryName : 'Tüm Kategoriler',
        config,
        categoriesData,
        filename: exportFilename,
        timeZone: req.timeZone,
        printTime: clientPrintTime
    });
}

function handleResultsExport(req, res) {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Aktif bir yarış projesi bulunamadı.' });
    }
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryName = req.query.category || req.body?.category || '';
    const subcategoryParam = (req.query.subcategory || req.body?.subcategory || '').trim();
    const subcategoryId = req.query.subcategory_id ? Number(req.query.subcategory_id) : (req.body?.subcategory_id ? Number(req.body.subcategory_id) : null);
    const teamParam = (req.query.team || req.body?.team || '').trim();
    const format = (req.query.format || req.body?.format || 'xlsx').toLowerCase();
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('Results', subcategoryParam ? `${categoryName}_${subcategoryParam}` : categoryName, format, clientTimestamp, req.timeZone);

    const isLapRace = config?.is_lap_race !== false && (config?.race_type === 'turlu' || config?.race_type === 'Yol Yarışı' || config?.is_lap_race === true);
    const isOverall = (!categoryName || categoryName === '__all__' || categoryName === 'Tüm Kategoriler' || categoryName === 'Tum Kategoriler') && !subcategoryParam && !subcategoryId;

    let category = null;
    if (!isOverall && categoryName) {
        category = data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
    }

    const entries = computeAthleteCurrentState(data);
    let filtered = entries;
    if (categoryName && !isOverall) {
        filtered = filtered.filter(e => (e.category_name || '').toLowerCase() === categoryName.toLowerCase());
    }
    if (subcategoryId) {
        filtered = filtered.filter(e => e.subcategory_id != null && Number(e.subcategory_id) === subcategoryId);
    } else if (subcategoryParam) {
        filtered = filtered.filter(e => (e.subcategory_name || '').toLowerCase() === subcategoryParam.toLowerCase());
    }
    if (teamParam) {
        filtered = filtered.filter(e => (e.team || '').trim().toLowerCase() === teamParam.toLowerCase());
    }
    const ranked = applyResultsDisplayRules(rankGroup(filtered, config), config);

    // Summary counts
    let finishedCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;
    let otlCount = 0;

    ranked.forEach(e => {
        const s = String(e.status || '').toLowerCase();
        if (s === 'dns' || s === 'not_started') {
            dnsCount++;
        } else if (s === 'dnf') {
            dnfCount++;
        } else if (s === 'dq') {
            dqCount++;
        } else if (s === 'otl') {
            otlCount++;
        } else {
            const hasValidRank = (typeof e.position === 'number' && e.position > 0) || (typeof e.position === 'string' && !isNaN(parseInt(e.position, 10)) && parseInt(e.position, 10) > 0);
            const hasValidFinishTime = (typeof e.adjusted_seconds === 'number' && e.adjusted_seconds > 0) || (e.adjusted_time && e.adjusted_time !== '-' && e.adjusted_time !== '');
            const isIncompleteLap = (e.gap && typeof e.gap === 'string' && /-\s*\d+\s*Lap/i.test(e.gap)) || (typeof e.laps_completed === 'number' && e.laps_completed > 0 && isLapRace);

            if (hasValidRank && (hasValidFinishTime || isIncompleteLap)) {
                finishedCount++;
            }
        }
    });

    const totalCount = ranked.length;
    let summaryStr = `Toplam: ${totalCount}    Bitiren: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`;
    if (otlCount > 0) summaryStr += `    OTL: ${otlCount}`;

    const formatDistanceKm = (distKm) => {
        if (distKm == null || isNaN(distKm) || distKm <= 0) return '-';
        const num = Number(distKm);
        if (Number.isInteger(num)) return `${num} km`;
        const fixed = num.toFixed(2);
        return `${fixed.replace(/\.?0+$/, '')} km`;
    };

    const leader = findCategoryLeader(ranked, config);
    const leaderInfo = TimeService.getLeaderSpeedAndDistance(leader, category, config, isLapRace);

    const metadata = {
        date: TimeService.formatDisplayDate(config?.race_date, req.timeZone),
        time: category?.start_time || config?.start_time || '--:--:--',
        distance: leaderInfo.distanceStr,
        avg_speed: leaderInfo.avgSpeedStr || '-',
        is_lap_race: isLapRace
    };

    const finalCategoryNote = (req.body?.categoryNote != null ? String(req.body.categoryNote).trim() : (category?.notes || '').trim());
    const reportTitle = 'Sonuçlar';
    const raceName = config?.name || 'Yarış';
    const subTitleStr = req.body?.subtitle || (categoryName || 'Genel Klasman');

    // Handle special views (Takım Sıralaması, En Hızlı Turlar) from POST if present
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && Array.isArray(req.body.rows) && (req.body.subtitle === 'Takım Sıralaması' || req.body.subtitle === 'En Hızlı Turlar')) {
        const { columns, rows, summary } = req.body;
        if (format === 'pdf') {
            return generateDynamicPDF(res, {
                reportTitle,
                raceName,
                subtitle: subTitleStr,
                metadata,
                config,
                columns,
                rows,
                summary: summary || summaryStr,
                categoryNote: finalCategoryNote,
                filename: exportFilename,
                timeZone: req.timeZone,
                printTime: clientPrintTime
            });
        } else {
            return generateDynamicExcel(res, {
                reportTitle,
                raceName,
                subtitle: subTitleStr,
                metadata,
                config,
                columns,
                rows,
                summary: summary || summaryStr,
                categoryNote: finalCategoryNote,
                filename: exportFilename,
                timeZone: req.timeZone
            });
        }
    }

    // Determine Columns
    let columns = null;
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && req.body.columns.length > 0) {
        columns = req.body.columns;
    } else {
        columns = [
            { key: 'position', label: 'Sıra', minWidth: 26, align: 'center' },
            { key: 'bib_number', label: 'Sırt No', minWidth: 34, align: 'center' },
            { key: 'first_name', label: 'Ad', minWidth: isOverall ? 45 : 55, align: 'left' },
            { key: 'last_name', label: 'Soyad', minWidth: isOverall ? 45 : 55, align: 'left' },
            { key: 'license_number', label: 'Lisans No', minWidth: isOverall ? 45 : 55, align: 'left' },
            { key: 'team', label: 'Takım', minWidth: isOverall ? 55 : 70, align: 'left' },
            { key: 'birth_year', label: 'D.Yılı', minWidth: 28, align: 'center' }
        ];
        if (isOverall) {
            columns.push({ key: 'category_name', label: 'Kategori', minWidth: 48, align: 'left' });
        }
        if (isLapRace) {
            columns.push({ key: 'laps_completed', label: 'Tur', minWidth: 28, align: 'center' });
        }
        columns.push(
            { key: 'adjusted_time', label: 'Zaman', minWidth: 50, align: 'center' },
            { key: 'gap', label: 'Fark', minWidth: 45, align: 'center' },
            { key: 'avg_speed', label: 'Ort. Hız', minWidth: 42, align: 'center' }
        );
    }

    // Always compute standardized result rows from authoritative underlying state
    const formattedRows = ranked.map(e => formatResultForExport(e, config, category, data.categories, isOverall));

    if (format === 'pdf') {
        return generateDynamicPDF(res, {
            reportTitle,
            raceName,
            subtitle: subTitleStr,
            metadata,
            config,
            columns,
            rows: formattedRows,
            summary: summaryStr,
            categoryNote: finalCategoryNote,
            filename: exportFilename,
            timeZone: req.timeZone,
            printTime: clientPrintTime
        });
    } else {
        return generateDynamicExcel(res, {
            reportTitle,
            raceName,
            subtitle: subTitleStr,
            metadata,
            config,
            columns,
            rows: formattedRows,
            summary: summaryStr,
            categoryNote: finalCategoryNote,
            filename: exportFilename,
            timeZone: req.timeZone
        });
    }
}

app.all(['/api/podium/export', '/api/results/podium/export'], requireActiveProject, handlePodiumExport);

app.all('/api/results/export', requireActiveProject, handleResultsExport);
publicationApp.all('/api/results/export', handleResultsExport);

function handleLogsExport(req, res) {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Aktif bir yarış projesi bulunamadı.' });
    }
    const data = loadProjectData(activeProjectName);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = isTimeTrialRace(cfg);
    const isLapRace = cfg?.is_lap_race !== false && (cfg?.race_type === 'turlu' || cfg?.race_type === 'Yol Yarışı' || cfg?.is_lap_race === true);

    const athleteId = req.query.athlete_id ? Number(req.query.athlete_id) : (req.body?.athlete_id ? Number(req.body.athlete_id) : null);
    const categoryId = req.query.category_id ? Number(req.query.category_id) : (req.body?.category_id ? Number(req.body.category_id) : null);
    const lapNumber = req.query.lap_number ? Number(req.query.lap_number) : (req.body?.lap_number ? Number(req.body.lap_number) : null);
    const search = (req.query.search || req.body?.search || '').toLowerCase().trim();
    const format = (req.query.format || req.body?.format || 'xlsx').toLowerCase();
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;

    const formatDistanceKm = (distKm) => {
        if (distKm == null || isNaN(distKm) || distKm <= 0) return '-';
        const num = Number(distKm);
        if (Number.isInteger(num)) return `${num} km`;
        const fixed = num.toFixed(2);
        return `${fixed.replace(/\.?0+$/, '')} km`;
    };

    let distStr = '-';
    if (cfg && (cfg.total_distance_km || cfg.race_distance_km)) {
        distStr = formatDistanceKm(parseFloat(cfg.total_distance_km || cfg.race_distance_km));
    }

    const metadata = {
        date: TimeService.formatDisplayDate(cfg?.race_date, req.timeZone),
        time: cfg?.start_time || '--:--:--',
        distance: distStr,
        avg_speed: '-',
        is_lap_race: isLapRace
    };

    const reportTitle = 'Kayıt Defteri';
    const raceName = cfg?.name || 'Yarış';

    let subtitleStr = 'Tüm Sporcular';
    let columns = [];
    let rows = [];

    if (athleteId) {
        const athlete = data.athletes.find(a => a.id === athleteId);
        if (!athlete) {
            return res.status(404).json({ error: 'Sporcu bulunamadı' });
        }
        const cat = athlete ? data.categories.find(c => c.id === athlete.category_id) : null;
        subtitleStr = `#${athlete.bib_number} - ${athlete.first_name} ${athlete.last_name}`.trim();
        if (cat && cat.name) subtitleStr += ` (${cat.name})`;

        const laps = data.laps
            .filter(l => l.athlete_id === athleteId)
            .sort((a, b) => (a.lap_number || 0) - (b.lap_number || 0));

        let baselineSeconds = 0.0;
        rows = laps.map(l => {
            let passageTime = '';
            let formattedTimestamp = l.timestamp || '';
            if (l.timestamp) {
                formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
                passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
            }

            let lapTimeStr = '--';
            let totalTimeStr = l.corrected_time || '-';
            let statusLabel = 'Kayıtlı';
            if (l.removed) statusLabel = 'Silindi';
            else if (l.edited) statusLabel = 'Düzenlendi';
            else if (l.manual_entry) statusLabel = 'Manuel';

            if (isTT) {
                const lapNumDisplay = l.lap_number === 1 ? 'Start (1)' : (l.lap_number === 2 ? 'Finiş (2)' : l.lap_number);
                lapTimeStr = l.lap_number >= 2 ? (l.corrected_time || '--') : '--';
                totalTimeStr = l.lap_number >= 2 ? (l.corrected_time || '--') : '--';

                return {
                    log_no: l.id,
                    bib_number: athlete.bib_number,
                    first_name: athlete.first_name,
                    last_name: athlete.last_name,
                    license_number: athlete.license_number || '-',
                    team: athlete.team || '-',
                    category_name: cat ? cat.name : 'Genel',
                    athlete_start_time: getAthleteStartTime(athlete) || '-',
                    lap_number: lapNumDisplay,
                    passage_time: passageTime,
                    timestamp: formattedTimestamp,
                    raw_time: l.raw_time,
                    lap_time: lapTimeStr,
                    total_time: totalTimeStr,
                    status_label: statusLabel,
                    source: l.source || '-'
                };
            }

            const totalSeconds = timeStrToSeconds(l.corrected_time);
            const lapSeconds = Math.max(0.0, totalSeconds - baselineSeconds);
            baselineSeconds = totalSeconds;
            lapTimeStr = formatRaceTime(lapSeconds, isTT);

            return {
                log_no: l.id,
                bib_number: athlete.bib_number,
                first_name: athlete.first_name,
                last_name: athlete.last_name,
                license_number: athlete.license_number || '-',
                team: athlete.team || '-',
                category_name: cat ? cat.name : 'Genel',
                lap_number: l.lap_number,
                passage_time: passageTime,
                timestamp: formattedTimestamp,
                raw_time: l.raw_time,
                lap_time: lapTimeStr,
                total_time: l.corrected_time || '-',
                status_label: statusLabel,
                source: l.source || '-'
            };
        });

        columns = [
            { key: 'log_no', label: 'Kayıt No', minWidth: 24, align: 'center' },
            { key: 'bib_number', label: 'Numara', minWidth: 30, align: 'center' },
            { key: 'first_name', label: 'Ad', minWidth: 44, align: 'left' },
            { key: 'last_name', label: 'Soyad', minWidth: 44, align: 'left' },
            { key: 'license_number', label: 'Lisans', minWidth: 44, align: 'left' },
            { key: 'team', label: 'Takım', minWidth: 50, align: 'left' },
            { key: 'category_name', label: 'Kategori', minWidth: 44, align: 'left' }
        ];

        if (isTT) {
            columns.push({ key: 'athlete_start_time', label: 'Çıkış Saati', minWidth: 44, align: 'center' });
        }

        columns.push(
            { key: 'lap_number', label: 'Tur', minWidth: 24, align: 'center' },
            { key: 'passage_time', label: 'Geçiş Saati', minWidth: 46, align: 'center' },
            { key: 'lap_time', label: 'Tur Zamanı', minWidth: 46, align: 'center' },
            { key: 'total_time', label: isTT ? 'Net Zaman' : 'Toplam Süre', minWidth: 48, align: 'center' },
            { key: 'status_label', label: 'Durum', minWidth: 36, align: 'center' },
            { key: 'source', label: 'Kaynak', minWidth: 38, align: 'center' }
        );
    } else {
        if (categoryId) {
            const cat = data.categories.find(c => c.id === categoryId);
            if (cat) subtitleStr = cat.name;
        }

        let laps = [...data.laps];
        laps = laps.map(l => {
            if (l.pending || !l.athlete_id) {
                let passageTime = '';
                let formattedTimestamp = l.timestamp || '';
                if (l.timestamp) {
                    formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
                    passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
                }
                return {
                    log_no: l.id,
                    id: l.id,
                    athlete_id: null,
                    bib_number: l.bib_number || '',
                    first_name: 'Bilinmeyen',
                    last_name: 'Bilinmeyen',
                    license_number: '-',
                    team: '-',
                    category_name: 'Bilinmeyen',
                    category_id: null,
                    athlete_start_time: '-',
                    lap_number: l.lap_number || '-',
                    passage_time: passageTime,
                    timestamp: formattedTimestamp,
                    raw_time: l.raw_time,
                    corrected_time: l.corrected_time || l.raw_time,
                    net_time: '--',
                    status_label: 'Bekliyor',
                    source: l.source || 'Manual (Bekliyor)',
                    pending: true,
                    removed: Boolean(l.removed)
                };
            }

            const athlete = data.athletes.find(a => a.id === l.athlete_id);
            const cat = athlete ? data.categories.find(c => c.id === athlete.category_id) : null;
            const athleteStartTime = athlete ? getAthleteStartTime(athlete) : null;

            let passageTime = '';
            let formattedTimestamp = l.timestamp || '';
            if (l.timestamp) {
                formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
                passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
            }

            let netTime = l.corrected_time || '-';
            let statusLabel = 'Kayıtlı';
            if (l.removed) statusLabel = 'Silindi';
            else if (l.edited) statusLabel = 'Düzenlendi';
            else if (l.manual_entry) statusLabel = 'Manuel';
            else if (athlete) {
                const authStatus = getAthleteAuthoritativeStatus(athlete, data);
                if (authStatus && authStatus.label) statusLabel = authStatus.label;
            }

            if (isTT) {
                netTime = (l.lap_number >= 2 || (athlete && athlete.status === 'finished' && l.corrected_time && l.corrected_time !== '-')) ? l.corrected_time : '--';
            }

            return {
                log_no: l.id,
                id: l.id,
                athlete_id: l.athlete_id,
                bib_number: athlete ? athlete.bib_number : '-',
                first_name: athlete ? athlete.first_name : '',
                last_name: athlete ? athlete.last_name : '',
                license_number: athlete ? (athlete.license_number || '-') : '-',
                team: athlete ? (athlete.team || '-') : '-',
                category_name: cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel'),
                category_id: athlete ? athlete.category_id : null,
                athlete_start_time: athleteStartTime || '-',
                lap_number: l.lap_number || '-',
                passage_time: passageTime,
                timestamp: formattedTimestamp,
                raw_time: l.raw_time,
                corrected_time: l.corrected_time || '-',
                net_time: netTime,
                status_label: statusLabel,
                source: l.source || '-',
                pending: false,
                removed: Boolean(l.removed)
            };
        });

        if (categoryId) laps = laps.filter(l => l.category_id === categoryId);
        if (lapNumber) laps = laps.filter(l => Number(l.lap_number) === lapNumber);
        if (search) {
            laps = laps.filter(l => {
                const bib = String(l.bib_number || '');
                const fn = (l.first_name || '').toLowerCase();
                const ln = (l.last_name || '').toLowerCase();
                const full = `${fn} ${ln}`;
                return bib.includes(search) || fn.includes(search) || ln.includes(search) || full.includes(search);
            });
        }

        laps.sort((a, b) => b.id - a.id);
        rows = laps;

        columns = [
            { key: 'log_no', label: 'Sıra No', minWidth: 24, align: 'center' },
            { key: 'bib_number', label: 'Numara', minWidth: 30, align: 'center' },
            { key: 'first_name', label: 'Ad', minWidth: 44, align: 'left' },
            { key: 'last_name', label: 'Soyad', minWidth: 44, align: 'left' },
            { key: 'license_number', label: 'Lisans', minWidth: 44, align: 'left' },
            { key: 'team', label: 'Takım', minWidth: 50, align: 'left' },
            { key: 'category_name', label: 'Kategori', minWidth: 44, align: 'left' }
        ];

        if (isTT) {
            columns.push({ key: 'athlete_start_time', label: 'Çıkış Saati', minWidth: 44, align: 'center' });
        }

        columns.push(
            { key: 'lap_number', label: 'Tur', minWidth: 24, align: 'center' },
            { key: 'passage_time', label: 'Geçiş Zamanı', minWidth: 46, align: 'center' },
            { key: 'raw_time', label: 'Kronometre', minWidth: 46, align: 'center' },
            { key: 'corrected_time', label: isTT ? 'Net Zaman' : 'Düzeltilmiş Zaman', minWidth: 48, align: 'center' },
            { key: 'status_label', label: 'Durum', minWidth: 36, align: 'center' },
            { key: 'source', label: 'Kaynak', minWidth: 38, align: 'center' }
        );
    }

    // Allow override columns if provided in POST body
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && req.body.columns.length > 0) {
        columns = req.body.columns;
    }
    if (req.method === 'POST' && req.body && Array.isArray(req.body.rows)) {
        rows = req.body.rows;
    }

    const summaryStr = `Toplam Kayıt: ${rows.length}`;
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('Kayit_Defteri', subtitleStr, format, clientTimestamp, req.timeZone);

    if (format === 'pdf') {
        return generateDynamicPDF(res, {
            reportTitle,
            raceName,
            subtitle: subtitleStr,
            metadata,
            config: cfg,
            columns,
            rows,
            summary: summaryStr,
            filename: exportFilename,
            timeZone: req.timeZone,
            printTime: clientPrintTime
        });
    } else {
        return generateDynamicExcel(res, {
            reportTitle,
            raceName,
            subtitle: subtitleStr,
            metadata,
            config: cfg,
            columns,
            rows,
            summary: summaryStr,
            filename: exportFilename,
            timeZone: req.timeZone
        });
    }
}

app.all('/api/logs/export', requireActiveProject, handleLogsExport);
publicationApp.all('/api/logs/export', handleLogsExport);

// --- Logs API ---
app.get('/api/logs', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = isTimeTrialRace(cfg);
    const athleteId = req.query.athlete_id ? Number(req.query.athlete_id) : null;
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const lapNumber = req.query.lap_number ? Number(req.query.lap_number) : null;
    const search = (req.query.search || '').toLowerCase().trim();

    let laps = [...data.laps];

    laps = laps.map(l => {
        if (l.pending || !l.athlete_id) {
            let passageTime = '';
            let formattedTimestamp = l.timestamp || '';
            if (l.timestamp) {
                formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
                passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
            }
            return {
                log_no: l.id,
                id: l.id,
                athlete_id: null,
                bib_number: l.bib_number || '',
                athlete_name: 'Bilinmeyen',
                first_name: 'Bilinmeyen',
                last_name: 'Bilinmeyen',
                category_name: 'Bilinmeyen',
                category_id: null,
                athlete_start_time: '-',
                lap_number: l.lap_number || '-',
                passage_time: passageTime,
                timestamp: formattedTimestamp,
                raw_time: l.raw_time,
                corrected_time: l.corrected_time || l.raw_time,
                net_time: '--',
                status_label: 'Bekliyor',
                source: l.source || 'Manual (Bekliyor)',
                penalty_seconds: 0,
                manual_entry: true,
                pending: true,
                removed: Boolean(l.removed),
                is_unknown: true
            };
        }

        const athlete = data.athletes.find(a => a.id === l.athlete_id);
        const cat = athlete ? data.categories.find(c => c.id === athlete.category_id) : null;
        const athleteStartTime = athlete ? getAthleteStartTime(athlete) : null;

        let passageTime = '';
        let formattedTimestamp = l.timestamp || '';
        if (l.timestamp) {
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
            passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
        }

        let netTime = l.corrected_time || '-';
        let statusLabel = 'Kayıtlı';

        if (athlete) {
            const authStatus = getAthleteAuthoritativeStatus(athlete, data);
            statusLabel = authStatus.label;
        }

        if (isTT) {
            netTime = (l.lap_number >= 2 || (athlete && athlete.status === 'finished' && l.corrected_time && l.corrected_time !== '-')) ? l.corrected_time : '--';
        }

        return {
            log_no: l.id,
            id: l.id,
            athlete_id: l.athlete_id,
            bib_number: athlete ? athlete.bib_number : '-',
            athlete_name: athlete ? `${athlete.first_name} ${athlete.last_name}`.trim() : 'Bilinmeyen',
            first_name: athlete ? athlete.first_name : '',
            last_name: athlete ? athlete.last_name : '',
            category_name: cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel'),
            category_id: athlete ? athlete.category_id : null,
            athlete_start_time: athleteStartTime || '-',
            lap_number: l.lap_number || '-',
            passage_time: passageTime,
            timestamp: formattedTimestamp,
            raw_time: l.raw_time,
            corrected_time: l.corrected_time,
            net_time: netTime,
            status_label: statusLabel,
            source: l.source,
            penalty_seconds: l.penalty_seconds,
            manual_entry: Boolean(l.manual_entry),
            pending: false,
            removed: Boolean(l.removed),
            edited: Boolean(l.edited),
            original_raw_time: l.original_raw_time,
            original_corrected_time: l.original_corrected_time,
            is_unknown: athlete ? Boolean(athlete.is_unknown || athlete.first_name === 'Unknown' || (cat && cat.name === 'Unknown')) : false
        };
    });

    if (athleteId) laps = laps.filter(l => l.athlete_id === athleteId);
    if (categoryId) laps = laps.filter(l => l.category_id === categoryId);
    if (lapNumber) laps = laps.filter(l => l.lap_number === lapNumber);

    if (search) {
        laps = laps.filter(l => {
            const bib = String(l.bib_number || '');
            const fn = (l.first_name || '').toLowerCase();
            const ln = (l.last_name || '').toLowerCase();
            const full = `${fn} ${ln}`;
            return bib.includes(search) || fn.includes(search) || ln.includes(search) || full.includes(search);
        });
    }

    laps.sort((a, b) => b.id - a.id);
    res.json(laps);
});

app.post('/api/logs/pending', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    if (!data.nextLapId) data.nextLapId = (data.laps.length > 0 ? Math.max(...data.laps.map(l => l.id)) + 1 : 1);

    const customTimestamp = req.body.timestamp || null;
    const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp, req.timeZone) : TimeService.formatLogTimestamp(null, req.timeZone);
    const rawTime = req.body.raw_time || getCurrentElapsedTimeStr();
    const bibNumber = (req.body.bib_number && !isNaN(Number(req.body.bib_number))) ? Number(req.body.bib_number) : null;

    const pendingLap = {
        id: data.nextLapId++,
        athlete_id: null,
        bib_number: bibNumber,
        lap_number: null,
        timestamp: timestamp,
        raw_time: rawTime,
        corrected_time: rawTime,
        source: req.body.source || 'Manual (Bekliyor)',
        penalty_seconds: 0,
        manual_entry: true,
        pending: true,
        removed: false
    };

    data.laps.push(pendingLap);
    saveProjectData(activeProjectName, data);

    res.json({ success: true, log: pendingLap });
});

app.post('/api/logs/:id/assign', requireActiveProject, (req, res) => {
    const logId = Number(req.params.id);
    const bibNumber = Number(req.body.bib_number);
    if (isNaN(bibNumber)) return res.status(400).json({ error: 'Sırt numarası sayısal olmalıdır' });

    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === logId && l.pending);
    if (!lap) return res.status(404).json({ error: 'Atanacak bekleyen kayıt bulunamadı' });

    const athlete = data.athletes.find(a => a.bib_number === bibNumber);
    if (!athlete) return res.status(404).json({ error: `Numara #${bibNumber} ile eşleşen sporcu bulunamadı.` });

    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = isTimeTrialRace(cfg);
    const cat = data.categories.find(c => c.id === athlete.category_id);
    const validLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

    if (isTT) {
        if (athlete.status === 'finished' || validLaps.length >= 1) {
            const nextLap = data.laps.filter(l => l.athlete_id === athlete.id).length + 1;
            const correctedTime = correctTime(lap.raw_time, cat, data, athlete);

            lap.athlete_id = athlete.id;
            lap.bib_number = athlete.bib_number;
            lap.lap_number = nextLap;
            lap.corrected_time = correctedTime;
            lap.source = 'rejected';
            lap.pending = false;
            lap.removed = true;

            saveProjectData(activeProjectName, data);

            return res.status(409).json({
                rejected: true,
                bib_number: athlete.bib_number,
                first_name: athlete.first_name,
                last_name: athlete.last_name,
                error: `${athlete.first_name} ${athlete.last_name} zaten finiş yaptı.`
            });
        }

        const startTime = getAthleteStartTime(athlete);
        if (!startTime) {
            return res.status(400).json({
                error: `#${athlete.bib_number} ${athlete.first_name} ${athlete.last_name} için Sporcular sayfasında Çıkış Saati tanımlanmamış.`,
                invalidTime: true
            });
        }

        const netSecs = TimeService.calculateNetTimeSeconds(lap.raw_time, startTime);
        if (netSecs < 0) {
            return res.status(400).json({
                error: `Çıkış saatinden (${startTime}) önce kronometre (${lap.raw_time}) kaydedilemez.`,
                invalidTime: true
            });
        }

        const correctedTime = secondsToTimeStr(netSecs, true);

        lap.athlete_id = athlete.id;
        lap.bib_number = athlete.bib_number;
        lap.lap_number = 1;
        lap.corrected_time = correctedTime;
        lap.source = 'Manual';
        lap.pending = false;
        lap.removed = false;
        lap.manual_entry = true;

        if (athlete.status !== 'dnf' && athlete.status !== 'dq' && athlete.status !== 'dns' && athlete.status !== 'otl') {
            athlete.status = 'finished';
        }

        saveProjectData(activeProjectName, data);

        return res.json({
            success: true,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            category: cat ? cat.name : null,
            lap: 1,
            raw_time: lap.raw_time,
            corrected_time: correctedTime,
            started: false,
            finished: true
        });
    }

    if (athlete.status === 'finished' || (!cfg.is_lap_race && validLaps.length >= 1)) {
        const nextLap = data.laps.filter(l => l.athlete_id === athlete.id).length + 1;
        const correctedTime = correctTime(lap.raw_time, cat, data, athlete);

        lap.athlete_id = athlete.id;
        lap.bib_number = athlete.bib_number;
        lap.lap_number = nextLap;
        lap.corrected_time = correctedTime;
        lap.source = 'rejected';
        lap.pending = false;
        lap.removed = true;

        saveProjectData(activeProjectName, data);

        return res.status(409).json({
            rejected: true,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            error: `${athlete.first_name} ${athlete.last_name} zaten finiş yaptı.`
        });
    }

    const nextLap = validLaps.length + 1;
    const correctedTime = correctTime(lap.raw_time, cat, data, athlete);

    lap.athlete_id = athlete.id;
    lap.bib_number = athlete.bib_number;
    lap.lap_number = nextLap;
    lap.corrected_time = correctedTime;
    lap.source = 'Manual';
    lap.pending = false;
    lap.removed = false;
    lap.manual_entry = true;

    let finished = false;
    const requiredLaps = cfg.is_lap_race ? (cat ? cat.laps : 1) : 1;
    if (nextLap >= requiredLaps && athlete.status !== 'dnf' && athlete.status !== 'dq') {
        athlete.status = 'finished';
        finished = true;
    }

    saveProjectData(activeProjectName, data);

    res.json({
        success: true,
        bib_number: athlete.bib_number,
        first_name: athlete.first_name,
        last_name: athlete.last_name,
        category: cat ? cat.name : null,
        lap: nextLap,
        raw_time: lap.raw_time,
        corrected_time: correctedTime,
        finished: finished
    });
});

app.get('/api/logs/athlete/:athlete_id', requireActiveProject, (req, res) => {
    const athleteId = Number(req.params.athlete_id);
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = isTimeTrialRace(cfg);

    const athlete = data.athletes.find(a => a.id === athleteId);
    if (!athlete) return res.status(404).json({ error: 'Sporcu bulunamadı' });

    const cat = data.categories.find(c => c.id === athlete.category_id);
    const laps = data.laps
        .filter(l => l.athlete_id === athleteId)
        .sort((a, b) => a.lap_number - b.lap_number);

    let baselineSeconds = 0.0;
    const entries = laps.map(l => {
        let passageTime = '';
        let formattedTimestamp = l.timestamp || '';
        if (l.timestamp) {
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
            passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
        }

        if (isTT) {
            return {
                log_no: l.id,
                lap_number: l.lap_number === 1 ? 'Start (1)' : (l.lap_number === 2 ? 'Finiş (2)' : l.lap_number),
                passage_time: passageTime,
                timestamp: formattedTimestamp,
                raw_time: l.raw_time,
                lap_time: l.lap_number >= 2 ? l.corrected_time : '--',
                total_time: l.lap_number >= 2 ? l.corrected_time : '--',
                source: l.source,
                penalty_seconds: l.penalty_seconds,
                manual_entry: Boolean(l.manual_entry),
                removed: Boolean(l.removed)
            };
        }

        const totalSeconds = timeStrToSeconds(l.corrected_time);
        const lapSeconds = Math.max(0.0, totalSeconds - baselineSeconds);
        baselineSeconds = totalSeconds;

        return {
            log_no: l.id,
            lap_number: l.lap_number,
            passage_time: passageTime,
            timestamp: formattedTimestamp,
            raw_time: l.raw_time,
            lap_time: formatRaceTime(lapSeconds, isTT),
            total_time: l.corrected_time,
            source: l.source,
            penalty_seconds: l.penalty_seconds,
            manual_entry: Boolean(l.manual_entry),
            removed: Boolean(l.removed)
        };
    });

    res.json({
        athlete_id: athlete.id,
        bib_number: athlete.bib_number,
        name: `${athlete.first_name} ${athlete.last_name}`.trim(),
        category: cat ? cat.name : null,
        athlete_start_time: getAthleteStartTime(athlete) || '-',
        is_time_trial: isTT,
        laps: entries
    });
});

// ==========================================
// WEB PUBLICATION API
// ==========================================
app.get('/api/publish/status', (req, res) => {
    const lanIp = getLocalIpAddress();
    const port = publicationState.port || DEFAULT_PUBLISH_PORT;
    const isListening = Boolean(publicationHttpServer && publicationHttpServer.listening);
    res.json({
        isPublished: Boolean(publicationState.active),
        publicationState: publicationState,
        port: port,
        listeningPort: publicationState.listeningPort,
        serverRunning: isListening,
        lanIp: lanIp,
        localUrl: `http://localhost:${port}/public-results`,
        lanUrl: `http://${lanIp}:${port}/public-results`,
        activeProject: activeProjectName,
        lastError: publicationState.lastError
    });
});

app.post('/api/publish/config', async (req, res) => {
    const { mode, interval, destination, port, remoteUrl, apiKey } = req.body || {};

    if (mode && !['automatic', 'manual'].includes(mode)) {
        return res.status(400).json({ error: 'Geçersiz yayınlama modu.' });
    }

    if (interval !== undefined) {
        const parsedInt = parseInt(interval, 10);
        if (isNaN(parsedInt) || parsedInt <= 0) {
            return res.status(400).json({ error: 'Yayın aralığı en az 1 saniye olmalıdır.' });
        }
        publicationState.interval = parsedInt;
    }

    if (destination && !['localhost', 'remote'].includes(destination)) {
        return res.status(400).json({ error: 'Geçersiz yayın lokasyonu.' });
    }

    let portChanged = false;
    let oldPort = publicationState.port;

    if (port !== undefined) {
        const parsedPort = parseInt(port, 10);
        if (isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
            return res.status(400).json({ error: 'Geçersiz port numarası. 1 ile 65535 arasında bir port girin.' });
        }
        if (parsedPort !== publicationState.port) {
            portChanged = true;
        }
        publicationState.port = parsedPort;
    }

    if (mode) publicationState.mode = mode;
    if (destination) publicationState.destination = destination;
    if (remoteUrl !== undefined) publicationState.remoteUrl = (remoteUrl || '').trim();
    if (apiKey !== undefined) publicationState.apiKey = (apiKey || '').trim();

    // Persist globally
    saveGlobalPublishSettings(publicationState);

    // Persist to active project config if open
    if (activeProjectName) {
        const cfg = loadProjectConfig(activeProjectName) || { name: activeProjectName };
        cfg.publishingSettings = {
            mode: publicationState.mode,
            interval: publicationState.interval,
            destination: publicationState.destination,
            port: publicationState.port,
            remoteUrl: publicationState.remoteUrl,
            apiKey: publicationState.apiKey
        };
        saveProjectConfig(activeProjectName, cfg);
    }

    // If server is currently active and port changed, restart on the new port
    if (publicationState.active && (portChanged || !publicationHttpServer)) {
        try {
            await startPublicationServer(publicationState.port);
        } catch (err) {
            return res.status(400).json({
                error: err.message || `Port ${publicationState.port} başlatılamadı.`,
                port: publicationState.port,
                publicationState: publicationState
            });
        }
    } else if (publicationState.active) {
        startPublicationTimer();
    }

    const lanIp = getLocalIpAddress();
    res.json({
        success: true,
        publicationState: publicationState,
        port: publicationState.port,
        listeningPort: publicationState.listeningPort,
        serverRunning: Boolean(publicationHttpServer && publicationHttpServer.listening),
        lanIp: lanIp,
        localUrl: `http://localhost:${publicationState.port}/public-results`,
        lanUrl: `http://${lanIp}:${publicationState.port}/public-results`,
        message: 'Yayın ayarları kaydedildi.'
    });
});

app.post('/api/publish/toggle', async (req, res) => {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Yayın başlatmak için önce bir yarış açmalısınız.' });
    }

    const requestedState = req.body && req.body.active !== undefined 
        ? Boolean(req.body.active) 
        : !publicationState.active;

    const targetPort = publicationState.port || DEFAULT_PUBLISH_PORT;

    if (requestedState) {
        if (targetPort < 1 || targetPort > 65535) {
            return res.status(400).json({ error: 'Geçersiz port numarası. 1 ile 65535 arasında bir port girin.' });
        }

        try {
            await startPublicationServer(targetPort);
        } catch (err) {
            return res.status(400).json({
                error: err.message || `Port ${targetPort} başlatılamadı.`,
                port: targetPort,
                publicationState: publicationState
            });
        }

        const lanIp = getLocalIpAddress();
        return res.json({
            success: true,
            isPublished: true,
            publicationState: publicationState,
            port: publicationState.port,
            listeningPort: publicationState.listeningPort,
            lanIp: lanIp,
            localUrl: `http://localhost:${publicationState.port}/public-results`,
            lanUrl: `http://${lanIp}:${publicationState.port}/public-results`,
            message: `Yayın başlatıldı. Sonuçlar port ${publicationState.port} üzerinden yayında.`
        });
    } else {
        await stopPublicationServer();

        return res.json({
            success: true,
            isPublished: false,
            publicationState: publicationState,
            port: publicationState.port,
            listeningPort: null,
            message: 'Yayın durduruldu.'
        });
    }
});

app.post('/api/publish/trigger', (req, res) => {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Aktif bir yarış bulunamadı.' });
    }
    if (!publicationState.active) {
        return res.status(400).json({ error: 'Canlı yayın aktif değil. Önce yayını başlatın.' });
    }

    executePublishPush();

    return res.json({
        success: true,
        message: 'Sonuçlar yayına gönderildi.',
        lastPublishedAt: publicationState.lastPublishedAt
    });
});

app.get('/api/public/results-data', (req, res) => {
    if (!publicationState.active) {
        return res.json({ isPublished: false });
    }
    if (!publicationState.publishedPayload) {
        publicationState.publishedPayload = getPublishedResultsPayload();
    }
    res.json({
        isPublished: true,
        lastPublishedAt: publicationState.lastPublishedAt,
        data: publicationState.publishedPayload
    });
});

app.post('/api/results/publish', (req, res) => {
    const payload = req.body || {};
    res.json({
        success: true,
        message: 'Yayın verileri başarıyla alındı.',
        received_at: new Date().toISOString(),
        race_name: payload.race ? payload.race.name : null
    });
});

// ==========================================
// WEB PAGES
// ==========================================
app.get('/', (req, res) => {
    if (activeProjectName) return res.redirect('/dashboard');
    res.redirect('/race-manager');
});

app.get('/panel', (req, res) => res.render('dashboard'));
app.get('/dashboard', (req, res) => res.render('dashboard'));
app.get('/kayit', (req, res) => res.render('kayit'));
app.get('/sonuclar', (req, res) => res.render('sonuclar'));
app.get('/public-results', (req, res) => {
    const activeConfig = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    if (activeConfig) {
        syncPublishingConfigFromProject(activeConfig);
    }
    res.render('public_results', {
        isPublished: Boolean(publicationState.active),
        activeConfig: activeConfig,
        activeProjectName: activeProjectName,
        publicationState: publicationState
    });
});
app.get('/race-manager', (req, res) => res.render('race_manager'));
app.get('/log', (req, res) => res.render('log'));

// --- Swap Athlete Identity ---
app.post('/api/athletes/swap-identity', requireActiveProject, (req, res) => {
    const { source_bib, target_bib } = req.body || {};
    const sourceBibNum = Number(source_bib);
    const targetBibNum = Number(target_bib);

    if (isNaN(sourceBibNum) || isNaN(targetBibNum)) {
        return res.status(400).json({ error: 'Geçerli iki sırt numarası girilmelidir' });
    }
    if (sourceBibNum === targetBibNum) {
        return res.status(400).json({ error: 'Kaynak ve hedef sırt numaraları aynı olamaz' });
    }

    const data = loadProjectData(activeProjectName);
    const a1 = data.athletes.find(a => a.bib_number === sourceBibNum);
    const a2 = data.athletes.find(a => a.bib_number === targetBibNum);

    if (!a1 || !a2) {
        return res.status(404).json({ error: 'Sporculardan biri veya ikisi bulunamadı' });
    }

    // Swap profile info ONLY (keep timing/laps/status/category unchanged)
    const tempFields = ['bib_number', 'first_name', 'last_name', 'gender', 'license_number', 'team', 'birth_year', 'chip_number', 'chip_id', 'notes'];
    tempFields.forEach(field => {
        const val = a1[field];
        a1[field] = a2[field];
        a2[field] = val;
    });

    saveProjectData(activeProjectName, data);
    res.json({ success: true, message: `#${sourceBibNum} ve #${targetBibNum} sporcularının kimlik bilgileri başarıyla takas edildi.` });
});

// --- Manual Lap Editing ---
app.put('/api/laps/:lap_id', requireActiveProject, (req, res) => {
    const lapId = Number(req.params.lap_id);
    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (!lap) return res.status(404).json({ error: 'Tur kaydı bulunamadı' });

    const newRawTime = req.body?.raw_time;
    if (!newRawTime) return res.status(400).json({ error: 'Yeni zaman gereklidir' });

    // Store original time on first edit if not preserved yet
    if (lap.original_raw_time === undefined) {
        lap.original_raw_time = lap.raw_time;
        lap.original_corrected_time = lap.corrected_time;
    }

    const athlete = data.athletes.find(a => a.id === lap.athlete_id);
    const cat = athlete ? data.categories.find(c => c.id === athlete.category_id) : null;
    lap.raw_time = newRawTime;
    lap.corrected_time = correctTime(newRawTime, cat, data);
    lap.edited = true;

    saveProjectData(activeProjectName, data);
    res.json({ success: true, lap });
});

// --- Internal PDF Unicode Test Endpoint ---
app.get('/api/test/pdf-unicode', (req, res) => {
    try {
        generateUnicodeTestPDF(res);
    } catch (e) {
        res.status(500).json({ error: 'PDF Unicode test failed: ' + e.message });
    }
});

// --- Project ZIP Export ---
app.get('/api/export-zip', (req, res) => {
    try {
        const zip = new AdmZip();
        const rootDir = __dirname;
        const filesToInclude = [
            'server.js', 'package.json', 'README.md', 'metadata.json', 'pdfExport.js',
            'timeService.js', 'umutService.js',
            'fonts', 'views', 'static', 'projects', 'instance'
        ];

        filesToInclude.forEach(item => {
            const fullPath = path.join(rootDir, item);
            if (fs.existsSync(fullPath)) {
                const stat = fs.statSync(fullPath);
                if (stat.isDirectory()) {
                    zip.addLocalFolder(fullPath, item);
                } else {
                    zip.addLocalFile(fullPath);
                }
            }
        });

        const zipBuffer = zip.toBuffer();
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="yaris_projesi_full_export.zip"');
        res.send(zipBuffer);
    } catch (e) {
        res.status(500).json({ error: 'ZIP dosyası oluşturulurken hata oluştu: ' + e.message });
    }
});

const mainServer = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
});

process.on('SIGINT', async () => {
    await stopPublicationServer();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await stopPublicationServer();
    process.exit(0);
});
