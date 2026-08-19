import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import multer from 'multer';
import * as XLSX from 'xlsx';
import AdmZip from 'adm-zip';
import { generateStartListPDF, generateResultsPDF, generateDynamicPDF, generateDynamicExcel, generatePodiumPDF, setAttachmentHeader } from './pdfExport.js';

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const upload = multer({ storage: multer.memoryStorage() });

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use('/static', express.static(path.join(__dirname, 'static')));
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
const PROJECTS_DIR = path.join(__dirname, 'projects');
const INSTANCE_DIR = path.join(__dirname, 'instance');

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

// Centralized Publication Architecture & State
let publicationState = {
    active: false,
    mode: 'automatic',       // 'automatic' | 'manual'
    interval: 5,             // seconds
    destination: 'localhost', // 'localhost' | 'remote'
    port: 4880,              // default port 4880
    remoteUrl: '',
    apiKey: '',
    lastPublishedAt: null,
    publishedPayload: null
};
let publicationTimer = null;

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
    Object.keys(byCategory).forEach(catName => {
        const catGroup = rankGroup(byCategory[catName]);
        categoryResults[catName] = applyResultsDisplayRules(catGroup);
        categoryCounts[catName] = {
            starters: catGroup.filter(e => e.status !== 'dns').length,
            finishers: catGroup.filter(e => e.status === 'finished').length,
            dnf: catGroup.filter(e => e.status === 'dnf').length,
            dns: catGroup.filter(e => e.status === 'dns').length,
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
    if (cfg && cfg.publishingSettings) {
        publicationState.mode = cfg.publishingSettings.mode || 'automatic';
        publicationState.interval = parseInt(cfg.publishingSettings.interval, 10) || 5;
        publicationState.destination = cfg.publishingSettings.destination || 'localhost';
        publicationState.port = parseInt(cfg.publishingSettings.port, 10) || 4880;
        publicationState.remoteUrl = cfg.publishingSettings.remoteUrl || '';
        publicationState.apiKey = cfg.publishingSettings.apiKey || '';
        publicationState.lastPublishedAt = cfg.publishingSettings.lastPublishedAt || null;
    }
}
const RECENT_PROJECTS_FILE = path.join(INSTANCE_DIR, 'recent_projects.json');

function getRecentProjects() {
    if (!fs.existsSync(RECENT_PROJECTS_FILE)) return [];
    try {
        return JSON.parse(fs.readFileSync(RECENT_PROJECTS_FILE, 'utf-8'));
    } catch (e) {
        return [];
    }
}

function addRecentProject(name) {
    let recent = getRecentProjects();
    recent = recent.filter(n => n !== name);
    recent.unshift(name);
    if (recent.length > 10) recent = recent.slice(0, 10);
    atomicWriteJsonSync(RECENT_PROJECTS_FILE, recent);
}

function listProjects() {
    if (!fs.existsSync(PROJECTS_DIR)) return [];
    return fs.readdirSync(PROJECTS_DIR).filter(item => {
        try {
            const fullPath = path.join(PROJECTS_DIR, item);
            return fs.statSync(fullPath).isDirectory() && validateProjectName(item).valid;
        } catch (e) {
            return false;
        }
    });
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
    const file = getConfigFile(name);
    if (!fs.existsSync(file)) return null;
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch (e) {
        return null;
    }
}

function syncActiveUmutFile(name) {
    if (!name) return;
    try {
        const file = getConfigFile(name);
        if (!fs.existsSync(file)) return;
        const cfg = JSON.parse(fs.readFileSync(file, 'utf-8'));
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
    atomicWriteJsonSync(getConfigFile(name), config);
    syncActiveUmutFile(name);
}

function loadClockState(name) {
    const file = getClockFile(name);
    if (!fs.existsSync(file)) {
        return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };
    }
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch (e) {
        return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };
    }
}

function saveClockState(name, state) {
    atomicWriteJsonSync(getClockFile(name), state);
    syncActiveUmutFile(name);
}

function sanitizeProjectData(data) {
    if (!data) return { data, dataModified: false };
    let dataModified = false;

    if (!Array.isArray(data.categories)) {
        data.categories = [];
        dataModified = true;
    }

    if (!Array.isArray(data.athletes)) {
        data.athletes = [];
        dataModified = true;
    }

    const validCategoryIds = new Set(data.categories.map(c => c.id));

    data.athletes.forEach(athlete => {
        if (athlete.category_id !== null && athlete.category_id !== undefined && !validCategoryIds.has(Number(athlete.category_id))) {
            athlete.category_id = null;
            dataModified = true;
        } else if (athlete.category_id !== null && athlete.category_id !== undefined) {
            athlete.category_id = Number(athlete.category_id);
        }
    });

    return { data, dataModified };
}

function loadProjectData(name) {
    const file = getDataFile(name);
    let data;
    if (!fs.existsSync(file)) {
        data = {
            nextCategoryId: 1,
            nextAthleteId: 1,
            nextLapId: 1,
            categories: [],
            athletes: [],
            laps: []
        };
    } else {
        try {
            data = JSON.parse(fs.readFileSync(file, 'utf-8'));
        } catch (e) {
            data = {
                nextCategoryId: 1,
                nextAthleteId: 1,
                nextLapId: 1,
                categories: [],
                athletes: [],
                laps: []
            };
        }
    }

    const { data: sanitized, dataModified } = sanitizeProjectData(data);
    if (dataModified && name && fs.existsSync(file)) {
        try {
            atomicWriteJsonSync(file, sanitized);
            syncActiveUmutFile(name);
        } catch (e) {
            console.error('[Sanitize] Failed to auto-save sanitized data:', e);
        }
    }
    return sanitized;
}

function saveProjectData(name, data) {
    if (data) {
        sanitizeProjectData(data);
    }
    atomicWriteJsonSync(getDataFile(name), data);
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
    totalSeconds = Math.max(0.0, totalSeconds);
    if (totalSeconds === 0) return '-';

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
            result = `${minutes}'${pad(seconds)}".${pad(ms, 3)}`;
        }
    } else {
        let wholeSeconds = Math.floor(totalSeconds);
        const hours = Math.floor(wholeSeconds / 3600);
        const remainder = wholeSeconds % 3600;
        const minutes = Math.floor(remainder / 60);
        const seconds = remainder % 60;

        if (hours > 0) {
            result = `${hours}h${pad(minutes)}'${pad(seconds)}"`;
        } else {
            result = `${minutes}'${pad(seconds)}"`;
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
    if (state.finished) {
        statusText = 'Yarış Tamamlandı';
    } else if (state.running && state.start_timestamp) {
        const startedAt = new Date(state.start_timestamp).getTime();
        const now = TimeService.nowMs();
        if (now < startedAt) {
            isWaiting = true;
            statusText = 'Start Bekleniyor';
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
    if (clockState.finished) {
        statusText = 'Yarış Tamamlandı';
    } else if (clockState.running && clockState.start_timestamp) {
        const startedAt = new Date(clockState.start_timestamp).getTime();
        const now = TimeService.nowMs();
        if (now < startedAt) {
            isWaiting = true;
            statusText = 'Start Bekleniyor';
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

function getCurrentElapsedTimeStr() {
    ensureActiveProject();
    if (!activeProjectName) throw new Error('Açık bir yarış yok');
    const state = loadClockState(activeProjectName);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = Boolean(cfg.is_time_trial);
    return secondsToTimeStr(getElapsedSecondsPrecise(state), isTT);
}

// --- Wave Start Correction ---
function getBaselineStartSeconds(data) {
    const times = data.categories
        .filter(c => c.start_time)
        .map(c => clockTimeToSeconds(c.start_time));
    return times.length > 0 ? Math.min(...times) : null;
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
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;

    if (isTT && athlete && athlete.athlete_start_time) {
        const netSecs = TimeService.calculateNetTimeSeconds(rawTime, athlete.athlete_start_time);
        return secondsToTimeStr(netSecs, isTT);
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

    const config = {
        name: name,
        race_type: data.race_type || '',
        organizer: data.organizer || '',
        city: data.city || '',
        race_date: data.race_date || '',
        start_time: data.start_time || '',
        description: data.description || '',
        is_lap_race: data.is_lap_race !== false,
        is_time_trial: !data.is_lap_race && Boolean(data.is_time_trial),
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
        const { config, data, manifest } = extractUmutPackage(source, tempFolder);

        const authoritativeRaceName = (config.name || config.race_name || manifest?.race_name || 'Yarış').trim();
        const val = validateProjectName(authoritativeRaceName);
        const targetName = val.valid ? val.name : (filePath ? path.basename(filePath, '.umut') : `Yaris_${Date.now()}`);

        const projectDir = getProjectDir(targetName);
        if (fs.existsSync(projectDir)) {
            fs.rmSync(projectDir, { recursive: true, force: true });
        }

        fs.cpSync(tempFolder, projectDir, { recursive: true });
        fs.rmSync(tempFolder, { recursive: true, force: true });

        const updatedConfig = loadProjectConfig(targetName) || config;
        updatedConfig.name = authoritativeRaceName || targetName;
        if (filePath) {
            updatedConfig.active_file_path = filePath;
        }

        atomicWriteJsonSync(getConfigFile(targetName), updatedConfig);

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
    if (!val.valid || !listProjects().includes(val.name)) {
        return res.status(400).json({ error: `'${rawName}' adında bir yarış bulunamadı` });
    }
    const name = val.name;
    if (activeProjectName === name) activeProjectName = null;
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
    const sourceDir = getProjectDir(sourceName);
    const newDir = getProjectDir(newName);
    if (!fs.existsSync(sourceDir)) {
        return res.status(400).json({ error: `'${sourceName}' adında bir yarış bulunamadı` });
    }
    fs.cpSync(sourceDir, newDir, { recursive: true });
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
    cfg.name = targetName;
    saveProjectConfig(targetName, cfg);
    res.json(cfg);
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

    return {
        ...c,
        number_of_laps: isLap ? numLaps : null,
        laps: numLaps,
        lap_distance_km: isLap ? lapDist : null,
        first_lap_different: isLap ? firstDiff : false,
        first_lap_distance_km: (isLap && firstDiff) ? firstDist : null,
        total_distance_km: parseFloat((totDist || 0).toFixed(2))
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

    const assignedColor = (body.color && typeof body.color === 'string' && body.color.trim())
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
        total_distance_km: totDist
    };

    data.categories.push(category);
    saveProjectData(activeProjectName, data);
    res.status(201).json(category);
});

app.put('/api/categories/:id', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const isLap = config ? (config.is_lap_race !== false) : true;

    const idx = data.categories.findIndex(c => c.id === catId);
    if (idx === -1) return res.status(400).json({ error: 'Kategori bulunamadı' });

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
    if (body.color !== undefined) cat.color = body.color;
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
    const teamParam = (req.query.team || '').toLowerCase().trim();

    let list = data.athletes.map(a => {
        const cat = data.categories.find(c => c.id === a.category_id);
        const athleteLaps = data.laps.filter(l => l.athlete_id === a.id && !l.removed);
        const hasActivity = athleteLaps.length > 0 || a.status !== 'registered';
        return {
            ...a,
            category_name: cat ? cat.name : null,
            has_activity: hasActivity,
            is_unknown: Boolean(a.is_unknown || a.first_name === 'Unknown' || (cat && cat.name === 'Unknown'))
        };
    });

    if (categoryId) {
        list = list.filter(a => a.category_id === categoryId);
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
            return bib.includes(search) || fn.includes(search) || ln.includes(search) || full.includes(search) || lic.includes(search) || team.includes(search);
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
    res.json({
        ...athlete,
        category_name: cat ? cat.name : null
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

    const chipId = (body.chip_id || '').trim() || null;
    if (chipId && data.athletes.some(a => a.chip_id === chipId)) {
        return res.status(400).json({ error: `'${chipId}' çip numarası zaten kullanılıyor` });
    }

    let catId = body.category_id ? Number(body.category_id) : null;
    if (!catId || !data.categories.some(c => c.id === catId)) {
        catId = data.categories.length > 0 ? data.categories[0].id : 1;
    }

    const athlete = {
        id: data.nextAthleteId++,
        bib_number: bib,
        first_name: fn,
        last_name: ln,
        license_number: (body.license_number || '').trim() || null,
        team: (body.team || '').trim() || null,
        birth_year: body.birth_year ? Number(body.birth_year) : null,
        chip_number: (body.chip_number || '').trim() || null,
        chip_id: chipId,
        athlete_start_time: (body.athlete_start_time || '').trim() || null,
        category_id: catId,
        status: 'registered',
        notes: body.notes || ''
    };

    data.athletes.push(athlete);
    saveProjectData(activeProjectName, data);

    const cat = data.categories.find(c => c.id === athlete.category_id);
    res.status(201).json({ ...athlete, category_name: cat ? cat.name : null });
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
        const fn = String(body.first_name).trim();
        if (!fn) return res.status(400).json({ error: 'Ad zorunludur' });
        data.athletes[idx].first_name = fn;
    }
    if (body.last_name !== undefined) {
        const ln = String(body.last_name).trim();
        if (!ln) return res.status(400).json({ error: 'Soyad zorunludur' });
        data.athletes[idx].last_name = ln;
    }
    if (body.license_number !== undefined) data.athletes[idx].license_number = String(body.license_number).trim() || null;
    if (body.team !== undefined) data.athletes[idx].team = String(body.team).trim() || null;
    if (body.birth_year !== undefined) data.athletes[idx].birth_year = body.birth_year ? Number(body.birth_year) : null;
    if (body.chip_number !== undefined) data.athletes[idx].chip_number = String(body.chip_number).trim() || null;
    if (body.chip_id !== undefined) {
        const chipId = String(body.chip_id).trim() || null;
        if (chipId && data.athletes.some(a => a.chip_id === chipId && a.id !== athleteId)) {
            return res.status(400).json({ error: `'${chipId}' çip numarası zaten kullanılıyor` });
        }
        data.athletes[idx].chip_id = chipId;
    }
    if (body.athlete_start_time !== undefined) data.athletes[idx].athlete_start_time = String(body.athlete_start_time).trim() || null;
    if (body.category_id !== undefined) {
        let catId = body.category_id ? Number(body.category_id) : null;
        if (!catId || !data.categories.some(c => c.id === catId)) {
            catId = data.categories.length > 0 ? data.categories[0].id : 1;
        }
        data.athletes[idx].category_id = catId;
    }
    if (body.notes !== undefined) data.athletes[idx].notes = body.notes;

    saveProjectData(activeProjectName, data);

    const cat = data.categories.find(c => c.id === data.athletes[idx].category_id);
    res.json({ ...data.athletes[idx], category_name: cat ? cat.name : null });
});

app.delete('/api/athletes/:id', requireActiveProject, (req, res) => {
    const athleteId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    data.athletes = data.athletes.filter(a => a.id !== athleteId);
    data.laps = data.laps.filter(l => l.athlete_id !== athleteId);
    saveProjectData(activeProjectName, data);
    res.json({ success: true });
});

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

    try {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1 });
        if (!rows || rows.length === 0) return res.status(400).json({ error: 'Excel dosyası boş görünüyor' });

        if (rows.length > 5001) {
            return res.status(400).json({ error: 'Excel dosyası en fazla 5000 satır içerebilir' });
        }

        const data = loadProjectData(activeProjectName);
        const config = loadProjectConfig(activeProjectName);
        const isLap = config ? (config.is_lap_race !== false) : true;

        const headerRow = rows[0].map(h => String(h || '').trim().toLowerCase().replace(/\s+/g, '_'));

        const labelToKey = {
            numara: 'bib_number', bib: 'bib_number', bib_number: 'bib_number', gogus_no: 'bib_number', gogus_numarasi: 'bib_number',
            ad: 'first_name', isim: 'first_name', first_name: 'first_name', name: 'first_name', firstname: 'first_name',
            soyad: 'last_name', soyisim: 'last_name', last_name: 'last_name', surname: 'last_name', lastname: 'last_name',
            lisans_no: 'license_number', lisans: 'license_number', license_number: 'license_number', license: 'license_number', uci_id: 'license_number',
            takim: 'team', kulup: 'team', team: 'team', club: 'team',
            dogum_yili: 'birth_year', birth_year: 'birth_year', year: 'birth_year', yil: 'birth_year',
            cip_no: 'chip_number', chip_number: 'chip_number', chip_no: 'chip_number', cip: 'chip_number', chip: 'chip_number',
            cip_id: 'chip_id', chip_id: 'chip_id', transponder: 'chip_id',
            kategori: 'category', category: 'category', kategori_adi: 'category',
            baslangic_saati: 'athlete_start_time', start_time: 'athlete_start_time', athlete_start_time: 'athlete_start_time'
        };

        const headers = headerRow.map(h => labelToKey[h] || h);

        // Step 1: Scan for missing categories in the Excel file
        const missingCategoryNames = [];
        const missingCategorySet = new Set();

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length === 0) continue;
            const record = {};
            headers.forEach((h, colIdx) => {
                record[h] = row[colIdx];
            });

            const bib = Number(record.bib_number);
            const fn = String(record.first_name || '').trim();
            if (!bib && !fn) continue;

            const rawCat = record.category != null ? String(record.category).trim() : '';
            if (rawCat) {
                const existing = data.categories.find(c => (c.name || '').trim().toLowerCase() === rawCat.toLowerCase());
                if (!existing) {
                    const norm = rawCat.toLowerCase();
                    if (!missingCategorySet.has(norm)) {
                        missingCategorySet.add(norm);
                        missingCategoryNames.push(rawCat);
                    }
                }
            }
        }

        // If there are missing categories and the user has not confirmed creation, prompt the user
        if (missingCategoryNames.length > 0 && !createMissing) {
            return res.json({
                requiresCategoryCreation: true,
                missingCategories: missingCategoryNames,
                totalRows: rows.length - 1
            });
        }

        // Step 2: If confirmed, create the missing categories under the active race
        const createdCategories = [];
        if (missingCategoryNames.length > 0 && createMissing) {
            for (const catName of missingCategoryNames) {
                // Ensure duplicate check
                if (data.categories.some(c => (c.name || '').trim().toLowerCase() === catName.toLowerCase())) {
                    continue;
                }
                const assignedColor = getNextCategoryColor(data.categories);
                const newCat = {
                    id: data.nextCategoryId++,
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
                    total_distance_km: 1.0
                };
                data.categories.push(newCat);
                createdCategories.push(catName);
            }
        }

        // Step 3: Import athletes
        let imported = 0;
        const errors = [];

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length === 0) continue;
            const record = {};
            headers.forEach((h, colIdx) => {
                record[h] = row[colIdx];
            });

            const bib = Number(record.bib_number);
            const fn = String(record.first_name || '').trim();
            const ln = String(record.last_name || '').trim();
            const rawCat = record.category != null ? String(record.category).trim() : '';

            if (!bib && !fn) continue;

            if (isNaN(bib) || bib <= 0 || !Number.isInteger(bib)) {
                errors.push(`Satır ${i + 1}: Sırt numarası pozitif bir tam sayı olmalıdır (${record.bib_number})`);
                continue;
            }

            let categoryId = null;
            if (rawCat) {
                const cat = data.categories.find(c => (c.name || '').trim().toLowerCase() === rawCat.toLowerCase());
                if (!cat) {
                    errors.push(`Satır ${i + 1}: '${rawCat}' kategorisi bulunamadı`);
                    continue;
                }
                categoryId = cat.id;
            } else {
                categoryId = data.categories.length > 0 ? data.categories[0].id : 1;
            }

            if (data.athletes.some(a => a.bib_number === bib)) {
                errors.push(`Satır ${i + 1}: ${bib} numarası zaten kullanılıyor`);
                continue;
            }

            const athlete = {
                id: data.nextAthleteId++,
                bib_number: bib,
                first_name: fn,
                last_name: ln,
                license_number: record.license_number ? String(record.license_number).trim() : null,
                team: record.team ? String(record.team).trim() : null,
                birth_year: record.birth_year ? Number(record.birth_year) : null,
                athlete_start_time: record.athlete_start_time ? String(record.athlete_start_time).trim() : null,
                chip_number: record.chip_number ? String(record.chip_number).trim() : null,
                chip_id: record.chip_id ? String(record.chip_id).trim() : null,
                category_id: categoryId,
                status: 'registered',
                notes: ''
            };

            data.athletes.push(athlete);
            imported++;
        }

        saveProjectData(activeProjectName, data);
        res.json({
            success: true,
            imported,
            errors,
            createdCategories
        });
    } catch (e) {
        res.status(400).json({ error: 'Dosya okunamadı - geçerli bir .xlsx dosyası mı?' });
    }
});

app.get('/api/athletes/import-template', requireActiveProject, (req, res) => {
    const ws = XLSX.utils.aoa_to_sheet([
        ['numara', 'ad', 'soyad', 'lisans_no', 'takim', 'dogum_yili', 'cip_no', 'cip_id', 'kategori'],
        [101, 'Ayşe', 'Yılmaz', 'LIC-12345', 'Örnek Takım', 1990, 'CN-01', 'CHIP-0001', '']
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sporcular');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="athlete_import_template.xlsx"');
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

    const tableHeaders = ['Sırt No', 'Ad', 'Soyad', 'Lisans No', 'Takım', 'Doğum Yılı', 'Kategori', 'Çip ID'];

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
        rows.push([
            a.bib_number,
            a.first_name,
            a.last_name,
            a.license_number || '',
            a.team || '',
            a.birth_year || '',
            cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel'),
            a.chip_id || ''
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = tableHeaders.map((header, colIdx) => {
        let maxLen = header.length;
        athletes.forEach(a => {
            const cat = data.categories.find(c => c.id === a.category_id);
            const rowVals = [
                String(a.bib_number || ''),
                String(a.first_name || ''),
                String(a.last_name || ''),
                String(a.license_number || ''),
                String(a.team || ''),
                String(a.birth_year || ''),
                String(cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel')),
                String(a.chip_id || '')
            ];
            if (rowVals[colIdx] && rowVals[colIdx].length > maxLen) {
                maxLen = rowVals[colIdx].length;
            }
        });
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
    const cfg = loadProjectConfig(activeProjectName) || {};
    const tz = req.timeZone || TimeService.getTimeZone();
    let startDt;

    if (customStartTime) {
        startDt = TimeService.getCustomStartTimestamp(customStartTime, cfg.race_date, tz);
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
    console.log(`  - Real Start Input   : ${customStartTime || 'NOW (Hemen Başlat)'}`);
    console.log(`  - Configured Race Date: ${cfg.race_date || 'None (Using Today)'}`);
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
    const cat = data.categories.find(c => c.id === athlete.category_id);
    const rawTime = suppliedRawTime || getCurrentElapsedTimeStr();
    const validLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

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
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.post('/api/record-rfid', requireActiveProject, (req, res) => {
    const chipId = (req.body?.chip_id || '').trim();
    const data = loadProjectData(activeProjectName);
    let athlete = data.athletes.find(a => a.chip_id === chipId || String(a.bib_number) === chipId);

    if (!athlete && !isNaN(Number(chipId)) && chipId !== '') {
        const result = processLapRecord(Number(chipId), req.body?.elapsed_time, 'rfid', 0, false, null, req.timeZone);
        if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
        return res.json(result);
    }
    if (!athlete) return res.status(404).json({ error: `'${chipId}' çipi veya sırt numarası bulunamadı` });

    const result = processLapRecord(athlete.bib_number, req.body?.elapsed_time, 'rfid', 0, false, null, req.timeZone);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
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
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

function recalculateAthleteState(athleteId, data) {
    const athlete = data.athletes.find(a => a.id === athleteId);
    if (!athlete) return;

    const cat = data.categories.find(c => c.id === athlete.category_id);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : {};

    const activeLaps = data.laps.filter(l => l.athlete_id === athleteId && !l.removed);
    activeLaps.sort((a, b) => {
        const timeA = timeStrToSeconds(a.corrected_time || a.raw_time || 0);
        const timeB = timeStrToSeconds(b.corrected_time || b.raw_time || 0);
        if (timeA !== timeB) return timeA - timeB;
        return a.id - b.id;
    });

    activeLaps.forEach((lap, idx) => {
        lap.lap_number = idx + 1;
    });

    const isLap = cfg ? (cfg.is_lap_race !== false) : true;
    const requiredLaps = isLap ? (cat ? (cat.laps || 1) : 1) : 1;

    if (athlete.status === 'registered' || athlete.status === 'finished') {
        if (activeLaps.length >= requiredLaps) {
            athlete.status = 'finished';
        } else {
            athlete.status = 'registered';
        }
    }
}

app.delete('/api/laps/:lap_id', requireActiveProject, (req, res) => {
    const lapId = Number(req.params.lap_id);
    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (lap) {
        lap.removed = true;
        recalculateAthleteState(lap.athlete_id, data);
        saveProjectData(activeProjectName, data);
    }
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
        if (athlete.status === 'otl') {
            const restoredStatus = athlete.original_status || 'registered';
            const cat = data.categories.find(c => c.id === athlete.category_id);
            const reqLaps = cat ? (cat.number_of_laps || cat.laps || 1) : 1;
            const activeLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

            if (restoredStatus === 'finished' || activeLaps.length >= reqLaps) {
                athlete.status = 'finished';
            } else {
                athlete.status = restoredStatus;
            }

            delete athlete.original_status;
            delete athlete.original_data;
            delete athlete.otl_timestamp;
        } else {
            const cat = data.categories.find(c => c.id === athlete.category_id);
            const reqLaps = cat ? (cat.number_of_laps || cat.laps || 1) : 1;
            const activeLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

            if (activeLaps.length >= reqLaps) {
                athlete.status = 'finished';
            } else {
                athlete.status = 'registered';
            }
        }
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
    const isTT = Boolean(cfg?.is_time_trial);
    const isLapRace = cfg ? (cfg.is_lap_race !== false) : true;

    return data.athletes.map(athlete => {
        const cat = data.categories.find(c => c.id === athlete.category_id);
        const categoryName = cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel');

        let categoryTotalDistance = cat ? (cat.total_distance_km || 0) : 0;
        let categoryLapDistance = cat ? (cat.lap_distance_km || 0) : 0;
        let categoryFirstLapDiff = cat ? Boolean(cat.first_lap_different) : false;
        let categoryFirstLapDist = cat ? (cat.first_lap_distance_km || 0) : 0;
        let categoryNumLaps = cat ? (cat.number_of_laps || cat.laps || 1) : 1;

        if (!categoryTotalDistance || categoryTotalDistance <= 0) {
            if (categoryLapDistance > 0) {
                categoryTotalDistance = (categoryFirstLapDiff && categoryFirstLapDist > 0)
                    ? (categoryFirstLapDist + Math.max(0, categoryNumLaps - 1) * categoryLapDistance)
                    : (categoryNumLaps * categoryLapDistance);
            }
        }

        const athleteLaps = data.laps
            .filter(l => l.athlete_id === athlete.id && !l.removed)
            .sort((a, b) => a.lap_number - b.lap_number);

        const penaltySeconds = athleteLaps.reduce((sum, l) => sum + (l.penalty_seconds || 0), 0);

        let lapsCompleted = 0;
        let rawTime = null;
        let correctedTime = null;
        let adjustedSeconds = null;
        let adjustedTime = null;
        let lastLapTime = null;
        let latestLapId = null;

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
        }

        let completedDistance = 0;
        if (isLapRace) {
            if (lapsCompleted >= categoryNumLaps && categoryTotalDistance > 0) {
                completedDistance = categoryTotalDistance;
            } else if (lapsCompleted > 0) {
                if (categoryFirstLapDiff && categoryFirstLapDist > 0) {
                    completedDistance = categoryFirstLapDist + Math.max(0, lapsCompleted - 1) * categoryLapDistance;
                } else if (categoryLapDistance > 0) {
                    completedDistance = lapsCompleted * categoryLapDistance;
                }
            }
        } else {
            if ((athlete.status === 'finished' || adjustedSeconds > 0) && categoryTotalDistance > 0) {
                completedDistance = categoryTotalDistance;
            }
        }

        let avgSpeedKmh = null;
        let avgSpeedStr = '-';
        let avgSpeedVal = '';
        if (athlete.status === 'finished' && adjustedSeconds && adjustedSeconds > 0) {
            let distToUse = completedDistance > 0 ? completedDistance : categoryTotalDistance;
            if (distToUse > 0) {
                avgSpeedKmh = parseFloat((distToUse / (adjustedSeconds / 3600)).toFixed(2));
                avgSpeedStr = `${avgSpeedKmh.toFixed(2)} km/h`;
                avgSpeedVal = avgSpeedKmh.toFixed(2);
            }
        }

        return {
            athlete_id: athlete.id,
            bib_number: athlete.bib_number,
            first_name: athlete.first_name,
            last_name: athlete.last_name,
            full_name: `${athlete.first_name} ${athlete.last_name}`.trim(),
            license_number: athlete.license_number,
            team: athlete.team,
            birth_year: athlete.birth_year,
            category_id: athlete.category_id,
            category_name: categoryName,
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
            const tierA = tierOf(a);
            const tierB = tierOf(b);
            if (tierA !== tierB) return tierA - tierB;
            if (tierA === 0) {
                if (b.laps_completed !== a.laps_completed) {
                    return b.laps_completed - a.laps_completed;
                }
                return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
            }
            if (tierA === 2) { // OTL: latest OTL first
                const tsA = a.otl_timestamp || 0;
                const tsB = b.otl_timestamp || 0;
                if (tsA !== tsB) return tsB - tsA;
                return (a.bib_number || 0) - (b.bib_number || 0);
            }
            return (a.bib_number || 0) - (b.bib_number || 0);
        });

        let classifiedCounter = 0;
        sorted.forEach(entry => {
            const t = tierOf(entry);
            if (t === 0) {
                classifiedCounter++;
                entry.category_position = classifiedCounter;
            } else {
                entry.category_position = tierPosLabel[t] || '-';
            }
        });
    });

    return entries;
}

function tierOf(entry) {
    if (entry.status === 'otl') return 2;
    if (entry.status === 'dnf') return 3;
    if (entry.status === 'dns') return 4;
    if (entry.status === 'dq') return 5;
    if (!entry.laps_completed && entry.status === 'registered') return 1;
    return 0;
}

function rankGroup(entries) {
    const tierPosLabel = { 1: '-', 2: 'OTL', 3: 'DNF', 4: 'DNS', 5: 'DQ' };
    const ordered = [...entries].sort((a, b) => {
        const tierA = tierOf(a);
        const tierB = tierOf(b);
        if (tierA !== tierB) return tierA - tierB;
        if (tierA === 0) {
            if (b.laps_completed !== a.laps_completed) {
                return b.laps_completed - a.laps_completed;
            }
            return (a.adjusted_seconds || 0) - (b.adjusted_seconds || 0);
        }
        if (tierA === 2) { // OTL: latest OTL first
            const tsA = a.otl_timestamp || 0;
            const tsB = b.otl_timestamp || 0;
            if (tsA !== tsB) return tsB - tsA;
            return (a.bib_number || 0) - (b.bib_number || 0);
        }
        return (a.bib_number || 0) - (b.bib_number || 0);
    });

    let counter = 0;
    ordered.forEach(entry => {
        const t = tierOf(entry);
        if (t === 0) {
            counter++;
            entry.position = counter;
        } else {
            entry.position = tierPosLabel[t] || '-';
        }
    });

    return ordered;
}

function applyResultsDisplayRules(ordered) {
    const leader = ordered.find(e => tierOf(e) === 0 && e.adjusted_seconds > 0) || null;
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;

    ordered.forEach(entry => {
        const t = tierOf(entry);
        if (t === 0 && leader) {
            const lapDeficit = leader.laps_completed - entry.laps_completed;
            if (lapDeficit > 0) {
                entry.gap = `-${lapDeficit} Lap${lapDeficit > 1 ? 's' : ''}`;
            } else {
                const gapSecs = (entry.adjusted_seconds || 0) - (leader.adjusted_seconds || 0);
                entry.gap = gapSecs <= 0 ? '-' : formatGapTime(gapSecs, isTT);
            }
        } else if (t === 2) { // OTL
            if (leader && entry.adjusted_seconds && entry.adjusted_seconds > 0) {
                const lapDeficit = (leader.laps_completed || 0) - (entry.laps_completed || 0);
                if (lapDeficit > 0) {
                    entry.gap = `-${lapDeficit} Lap${lapDeficit > 1 ? 's' : ''}`;
                } else {
                    const gapSecs = entry.adjusted_seconds - (leader.adjusted_seconds || 0);
                    entry.gap = gapSecs <= 0 ? '-' : formatGapTime(gapSecs, isTT);
                }
            } else {
                entry.gap = '-';
            }
            entry.position = 'OTL';
            entry.category_position = 'OTL';
        } else {
            entry.gap = '-';
        }

        if (t >= 3) { // DNF, DNS, DQ
            entry.laps_completed = null;
            entry.adjusted_time = null;
            entry.gap = '-';
            entry.avg_speed_kmh = null;
            entry.avg_speed_str = '-';
            entry.avg_speed = '';
        } else if (t === 0 && leader && entry.laps_completed < leader.laps_completed) {
            entry.adjusted_time = null;
        }
    });

    return ordered;
}

app.get('/api/timing/board', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;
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
        const ranked = applyResultsDisplayRules(rankGroup(byCategory[catName]));
        board[catName] = { active: [], not_started: [], otl: [], dnf: [], dns: [], dq: [] };

        ranked.forEach(entry => {
            const t = tierOf(entry);
            const bucketMap = { 0: 'active', 1: 'not_started', 2: 'otl', 3: 'dnf', 4: 'dns', 5: 'dq' };
            const bucket = bucketMap[t] || 'not_started';

            board[catName][bucket].push({
                athlete_id: entry.athlete_id,
                bib_number: entry.bib_number,
                first_name: entry.first_name,
                last_name: entry.last_name,
                license_number: entry.license_number,
                team: entry.team,
                status: entry.status,
                lap_count: entry.laps_completed != null ? entry.laps_completed : '-',
                elapsed_time: entry.adjusted_time || '-',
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
    const entries = computeAthleteCurrentState(data);
    res.json(applyResultsDisplayRules(rankGroup(entries)));
});

app.get('/api/results/by-category', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const result = {};
    Object.keys(byCategory).forEach(catName => {
        result[catName] = applyResultsDisplayRules(rankGroup(byCategory[catName]));
    });

    res.json(result);
});

app.get('/api/results/category-counts', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const entries = computeAthleteCurrentState(data);

    const byCategory = {};
    entries.forEach(e => {
        if (!byCategory[e.category_name]) byCategory[e.category_name] = [];
        byCategory[e.category_name].push(e);
    });

    const counts = {};
    Object.keys(byCategory).forEach(catName => {
        const catEntries = byCategory[catName];
        counts[catName] = {
            starters: catEntries.filter(e => e.status !== 'dns').length,
            finishers: catEntries.filter(e => e.status === 'finished').length,
            dnf: catEntries.filter(e => e.status === 'dnf').length,
            dns: catEntries.filter(e => e.status === 'dns').length,
            dq: catEntries.filter(e => e.status === 'dq').length,
            otl: catEntries.filter(e => e.status === 'otl').length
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

app.all(['/api/podium/export', '/api/results/podium/export'], requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryName = req.query.category || req.body?.category || '';
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('Podium', categoryName, 'pdf', clientTimestamp, req.timeZone);
    const raceName = (req.body?.race_name || config?.name || 'Yarış').trim();

    // Client sent explicit categoriesData
    if (req.method === 'POST' && req.body && Array.isArray(req.body.categoriesData)) {
        return generatePodiumPDF(res, {
            raceName,
            subtitle: req.body.subtitle || (categoryName ? categoryName : 'Tüm Kategoriler'),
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

    const categoriesData = catsToExport.map(catName => {
        const catObj = definedCats.find(c => c.name.toLowerCase() === catName.toLowerCase());
        let catEntries = entries.filter(e => (e.category_name || '').toLowerCase() === catName.toLowerCase());
        let ranked = applyResultsDisplayRules(rankGroup(catEntries));
        
        // Filter only valid top 3 (exclude OTL, DNF, DNS, DQ)
        const valid = ranked.filter(r => {
            const s = (r.status || '').toLowerCase();
            if (['otl', 'dnf', 'dns', 'dq', 'not_started'].includes(s)) return false;
            const posNum = Number(r.position);
            return !isNaN(posNum) && posNum > 0;
        }).slice(0, 3);

        return {
            categoryName: catName,
            color: catObj?.color || '#3b82f6',
            athletes: valid
        };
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
});

app.all('/api/results/export', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryName = req.query.category || req.body?.category || '';
    const teamParam = (req.query.team || req.body?.team || '').trim();
    const format = (req.query.format || req.body?.format || 'xlsx').toLowerCase();
    const clientTimestamp = req.body?.client_timestamp || req.query?.client_timestamp || null;
    const clientPrintTime = req.body?.client_time || req.body?.print_time || req.query?.client_time || req.query?.print_time || null;
    const exportFilename = req.body?.filename || req.query?.filename || TimeService.generateReportFilename('Results', categoryName, format, clientTimestamp, req.timeZone);

    // POST payload with dynamic layout and rows from client
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && Array.isArray(req.body.rows)) {
        const { columns, rows, subtitle, summary, categoryNote: reqNote } = req.body;
        const category = categoryName ? data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase()) : null;
        const finalCategoryNote = reqNote != null ? String(reqNote).trim() : (category?.notes || '').trim();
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

        const entries = computeAthleteCurrentState(data);
        let filtered = entries;
        if (categoryName) {
            filtered = filtered.filter(e => e.category_name.toLowerCase() === categoryName.toLowerCase());
        }
        const ranked = applyResultsDisplayRules(rankGroup(filtered));
        const winner = ranked.find(e => e.status === 'finished' && e.adjusted_seconds > 0);
        let winnerSpeedStr = '—';
        if (winner && winner.adjusted_seconds > 0) {
            let winDist = winner.completed_distance_km || winner.category_total_distance_km || 0;
            if (!winDist && category && category.total_distance_km) {
                winDist = category.total_distance_km;
            }
            if (winDist > 0) {
                const spd = winDist / (winner.adjusted_seconds / 3600);
                winnerSpeedStr = `${spd.toFixed(2)} km/h`;
            }
        }

        const metadata = {
            date: TimeService.formatDisplayDate(config?.race_date, req.timeZone),
            time: category?.start_time || '--:--:--',
            distance: distStr,
            avg_speed: winnerSpeedStr,
            is_lap_race: isLapRace
        };

        const reportTitle = 'Sonuçlar';
        const raceName = config?.name || 'Yarış';
        const subTitleStr = subtitle || (categoryName || 'Genel Klasman');

        if (format === 'pdf') {
            return generateDynamicPDF(res, {
                reportTitle,
                raceName,
                subtitle: subTitleStr,
                metadata,
                config,
                columns,
                rows,
                summary,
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
                summary,
                categoryNote: finalCategoryNote,
                filename: exportFilename,
                timeZone: req.timeZone
            });
        }
    }

    const entries = computeAthleteCurrentState(data);

    let filtered = entries;
    let category = null;
    if (categoryName) {
        category = data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
        filtered = filtered.filter(e => e.category_name === categoryName);
    }
    if (teamParam) {
        filtered = filtered.filter(e => (e.team || '').trim().toLowerCase() === teamParam.toLowerCase());
    }
    const ranked = applyResultsDisplayRules(rankGroup(filtered));

    if (format === 'pdf') {
        return generateResultsPDF(res, data, config, categoryName, ranked, req.timeZone, clientPrintTime, exportFilename);
    }

    const isLapRace = config?.is_lap_race !== false;

    // Winner Avg Speed calculation
    const winner = ranked.find(e => e.status === 'finished' && e.adjusted_seconds > 0);
    let winnerSpeedStr = '-';
    if (winner && winner.adjusted_seconds > 0) {
        let winDist = winner.completed_distance_km || winner.category_total_distance_km || 0;
        if (!winDist && category && category.total_distance_km) {
            winDist = category.total_distance_km;
        }
        if (winDist > 0) {
            const spd = winDist / (winner.adjusted_seconds / 3600);
            winnerSpeedStr = `${spd.toFixed(2)} km/h`;
        }
    }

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
    const titleRow2 = [`${categoryName || 'Genel Klasman'} – ${config?.race_type || 'Yol Yarışı'}`];
    const titleRow3 = ['Sonuçlar'];
    const infoRow = ['Tarih:', TimeService.formatDisplayDate(config?.race_date, req.timeZone), 'Saat:', category?.start_time || '--:--:--', 'Mesafe:', distStr, 'Ort. Hız:', winnerSpeedStr !== '-' ? winnerSpeedStr : '—'];

    const isOverall = !categoryName;

    const tableHeaders = ['Sıra', 'Sırt No', 'Ad', 'Soyad', 'Lisans No', 'Takım', 'Doğum Yılı'];
    if (isOverall) tableHeaders.push('Kategori');
    if (isLapRace) tableHeaders.push('Tur');
    tableHeaders.push('Zaman', 'Fark');

    const rows = [
        titleRow1,
        titleRow2,
        titleRow3,
        infoRow,
        [],
        tableHeaders
    ];

    ranked.forEach(e => {
        const r = [
            e.position,
            e.bib_number,
            e.first_name || '',
            e.last_name || '',
            e.license_number || '',
            e.team || '',
            e.birth_year || ''
        ];
        if (isOverall) r.push(e.category_name || '-');
        if (isLapRace) r.push(e.laps_completed != null ? e.laps_completed : '-');
        r.push(e.adjusted_time || '-', e.gap || '-');

        rows.push(r);
    });

    let finishedCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;
    let otlCount = 0;

    ranked.forEach(e => {
        if (e.status === 'dns') dnsCount++;
        else if (e.status === 'dnf') dnfCount++;
        else if (e.status === 'dq') dqCount++;
        else if (e.status === 'otl') otlCount++;
        else finishedCount++;
    });

    const totalCount = ranked.length;
    let summaryStr = `Total: ${totalCount}    Finished: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`;
    if (otlCount > 0) summaryStr += `    OTL: ${otlCount}`;
    rows.push([summaryStr]);

    if (category && category.notes && category.notes.trim()) {
        rows.push([]);
        rows.push(['Not:']);
        rows.push([category.notes.trim()]);
    }

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = tableHeaders.map((header, colIdx) => {
        let maxLen = header.length;
        ranked.forEach(e => {
            const r = [
                String(e.position || ''),
                String(e.bib_number || ''),
                String(e.first_name || ''),
                String(e.last_name || ''),
                String(e.license_number || ''),
                String(e.team || ''),
                String(e.birth_year || '')
            ];
            if (isOverall) r.push(String(e.category_name || '-'));
            if (isLapRace) r.push(String(e.laps_completed != null ? e.laps_completed : '-'));
            r.push(String(e.adjusted_time || '-'), String(e.gap || '-'));

            if (r[colIdx] && r[colIdx].length > maxLen) {
                maxLen = r[colIdx].length;
            }
        });
        return { wch: Math.max(12, maxLen + 3) };
    });
    ws['!pageSetup'] = { orientation: 'portrait' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sonuçlar');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setAttachmentHeader(res, exportFilename);
    res.send(buf);
});

// --- Logs API ---
app.get('/api/logs', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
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
                first_name: 'Bilinmeyen',
                last_name: 'Bilinmeyen',
                category_name: 'Bilinmeyen',
                category_id: null,
                lap_number: l.lap_number || '-',
                passage_time: passageTime,
                timestamp: formattedTimestamp,
                raw_time: l.raw_time,
                corrected_time: l.corrected_time || l.raw_time,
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
        let passageTime = '';
        let formattedTimestamp = l.timestamp || '';
        if (l.timestamp) {
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
            passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
        }
        return {
            log_no: l.id,
            id: l.id,
            athlete_id: l.athlete_id,
            bib_number: athlete ? athlete.bib_number : '-',
            first_name: athlete ? athlete.first_name : '',
            last_name: athlete ? athlete.last_name : '',
            category_name: cat ? cat.name : (data.categories[0] ? data.categories[0].name : 'Genel'),
            category_id: athlete ? athlete.category_id : null,
            lap_number: l.lap_number || '-',
            passage_time: passageTime,
            timestamp: formattedTimestamp,
            raw_time: l.raw_time,
            corrected_time: l.corrected_time,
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
    const cat = data.categories.find(c => c.id === athlete.category_id);
    const validLaps = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed);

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
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;

    const athlete = data.athletes.find(a => a.id === athleteId);
    if (!athlete) return res.status(404).json({ error: 'Sporcu bulunamadı' });

    const cat = data.categories.find(c => c.id === athlete.category_id);
    const laps = data.laps
        .filter(l => l.athlete_id === athleteId)
        .sort((a, b) => a.lap_number - b.lap_number);

    let baselineSeconds = 0.0;
    const entries = laps.map(l => {
        const totalSeconds = timeStrToSeconds(l.corrected_time);
        const lapSeconds = Math.max(0.0, totalSeconds - baselineSeconds);
        let passageTime = '';
        let formattedTimestamp = l.timestamp || '';
        if (l.timestamp) {
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp, req.timeZone);
            passageTime = TimeService.formatTimeStr(l.timestamp, true, req.timeZone);
        }

        const entry = {
            log_no: l.id,
            lap_number: l.lap_number,
            passage_time: passageTime,
            timestamp: formattedTimestamp,
            raw_time: l.raw_time,
            lap_time: formatRaceTime(lapSeconds, isTT),
            total_time: formatRaceTime(totalSeconds, isTT),
            source: l.source,
            penalty_seconds: l.penalty_seconds,
            manual_entry: Boolean(l.manual_entry),
            removed: Boolean(l.removed),
            edited: Boolean(l.edited),
            original_raw_time: l.original_raw_time,
            original_corrected_time: l.original_corrected_time
        };

        if (!l.removed) {
            baselineSeconds = totalSeconds;
        }

        return entry;
    });

    res.json({
        athlete_id: athleteId,
        bib_number: athlete.bib_number,
        first_name: athlete.first_name,
        last_name: athlete.last_name,
        category_name: cat ? cat.name : null,
        laps: entries
    });
});

// ==========================================
// WEB PUBLICATION API
// ==========================================
app.get('/api/publish/status', (req, res) => {
    res.json({
        isPublished: Boolean(publicationState.active),
        publicationState: publicationState,
        port: publicationState.port || 4880,
        activeProject: activeProjectName
    });
});

app.post('/api/publish/config', (req, res) => {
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

    if (port !== undefined) {
        const parsedPort = parseInt(port, 10);
        if (isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
            return res.status(400).json({ error: 'Geçerli bir port numarası giriniz (1-65535).' });
        }
        publicationState.port = parsedPort;
    }

    if (mode) publicationState.mode = mode;
    if (destination) publicationState.destination = destination;
    if (remoteUrl !== undefined) publicationState.remoteUrl = (remoteUrl || '').trim();
    if (apiKey !== undefined) publicationState.apiKey = (apiKey || '').trim();

    // Persist to active project config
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

    // Refresh timer if publication is active
    if (publicationState.active) {
        startPublicationTimer();
    }

    res.json({
        success: true,
        publicationState: publicationState,
        message: 'Yayın ayarları kaydedildi.'
    });
});

app.post('/api/publish/toggle', (req, res) => {
    if (!activeProjectName) {
        return res.status(400).json({ error: 'Yayın başlatmak için önce bir yarış açmalısınız.' });
    }

    const requestedState = req.body && req.body.active !== undefined 
        ? Boolean(req.body.active) 
        : !publicationState.active;

    if (requestedState) {
        const port = publicationState.port || 4880;
        if (port < 1 || port > 65535) {
            return res.status(400).json({ error: 'Geçersiz port numarası.' });
        }

        publicationState.active = true;
        startPublicationTimer();
        executePublishPush();

        return res.json({
            success: true,
            isPublished: true,
            publicationState: publicationState,
            message: `Yayın başlatıldı. Sonuçlar port ${port} üzerinden yayında.`
        });
    } else {
        publicationState.active = false;
        stopPublicationTimer();

        return res.json({
            success: true,
            isPublished: false,
            publicationState: publicationState,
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
    const tempFields = ['bib_number', 'first_name', 'last_name', 'license_number', 'team', 'birth_year', 'chip_number', 'chip_id', 'notes'];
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

// --- Project ZIP Export ---
app.get('/api/export-zip', (req, res) => {
    try {
        const zip = new AdmZip();
        const rootDir = __dirname;
        const filesToInclude = [
            'server.js', 'package.json', 'README.md', 'metadata.json', 'pdfExport.js',
            'timeService.js',
            'views', 'static', 'projects', 'instance'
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

app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
});
