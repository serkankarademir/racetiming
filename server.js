import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import multer from 'multer';
import * as XLSX from 'xlsx';
import AdmZip from 'adm-zip';
import { generateStartListPDF, generateResultsPDF, generateDynamicPDF, generateDynamicExcel } from './pdfExport.js';
import { TimeService } from './timeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const upload = multer({ storage: multer.memoryStorage() });

const app = express();
const PORT = 3000;
const HOST = '0.0.0.0';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use('/static', express.static(path.join(__dirname, 'static')));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// --- Timezone sync middleware ---
app.use((req, res, next) => {
    let clientTz = req.headers['x-timezone'];
    if (!clientTz && req.headers.cookie) {
        const match = req.headers.cookie.match(/(?:^|;\s*)app_timezone=([^;]+)/);
        if (match) clientTz = decodeURIComponent(match[1]);
    }
    if (clientTz) {
        TimeService.setTimeZone(clientTz);
    } else if (process.env.TZ) {
        TimeService.setTimeZone(process.env.TZ);
    }
    next();
});

// --- Directories & Persistent State Setup ---
const PROJECTS_DIR = path.join(__dirname, 'projects');
const INSTANCE_DIR = path.join(__dirname, 'instance');

if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
if (!fs.existsSync(INSTANCE_DIR)) fs.mkdirSync(INSTANCE_DIR, { recursive: true });

let activeProjectName = null;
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
    fs.writeFileSync(RECENT_PROJECTS_FILE, JSON.stringify(recent, null, 2));
}

function listProjects() {
    if (!fs.existsSync(PROJECTS_DIR)) return [];
    return fs.readdirSync(PROJECTS_DIR).filter(item => {
        const fullPath = path.join(PROJECTS_DIR, item);
        return fs.statSync(fullPath).isDirectory();
    });
}

// Auto-open most recent project if available, or create a default one
function ensureActiveProject() {
    if (!activeProjectName) {
        const availableProjects = listProjects();
        const recentProjects = getRecentProjects();
        if (recentProjects.length > 0 && availableProjects.includes(recentProjects[0])) {
            activeProjectName = recentProjects[0];
        } else if (availableProjects.length > 0) {
            activeProjectName = availableProjects[0];
        } else {
            const defaultName = 'Yarış 1';
            const config = {
                name: defaultName,
                race_type: 'MTB',
                organizer: '',
                city: '',
                race_date: TimeService.formatDateStr(),
                description: 'Otomatik oluşturulan yarış',
                is_lap_race: true,
                official_left_title: 'Finiş Hakemi',
                official_left_name: '',
                official_right_title: 'Baş Hakem',
                official_right_name: ''
            };
            saveProjectConfig(defaultName, config);
            saveProjectData(defaultName, {
                nextCategoryId: 1,
                nextAthleteId: 1,
                nextLapId: 1,
                categories: [],
                athletes: [],
                laps: []
            });
            activeProjectName = defaultName;
            addRecentProject(defaultName);
        }
    }
    return activeProjectName;
}

ensureActiveProject();

// --- Data Helpers per Project ---
function getProjectDir(name) {
    return path.join(PROJECTS_DIR, name);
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

function saveProjectConfig(name, config) {
    const dir = getProjectDir(name);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(getConfigFile(name), JSON.stringify(config, null, 2));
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
    const dir = getProjectDir(name);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(getClockFile(name), JSON.stringify(state, null, 2));
}

function loadProjectData(name) {
    const file = getDataFile(name);
    if (!fs.existsSync(file)) {
        return {
            nextCategoryId: 1,
            nextAthleteId: 1,
            nextLapId: 1,
            categories: [],
            athletes: [],
            laps: []
        };
    }
    try {
        return JSON.parse(fs.readFileSync(file, 'utf-8'));
    } catch (e) {
        return {
            nextCategoryId: 1,
            nextAthleteId: 1,
            nextLapId: 1,
            categories: [],
            athletes: [],
            laps: []
        };
    }
}

function saveProjectData(name, data) {
    const dir = getProjectDir(name);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(getDataFile(name), JSON.stringify(data, null, 2));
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
        return Math.max(0.0, (now - startedAt) / 1000.0);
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
            statusText: 'Aktif Yarış Yok',
            elapsed_seconds: 0.0,
            elapsed_time: "00'00\"",
            start_timestamp: null,
            is_time_trial: false
        };
    }
    const state = loadClockState(activeProjectName);
    const elapsedSeconds = getElapsedSecondsPrecise(state);
    const cfg = loadProjectConfig(activeProjectName) || {};
    const isTT = Boolean(cfg.is_time_trial);

    let statusText = 'Kronometre Durduruldu';
    if (state.finished) {
        statusText = 'Yarış Tamamlandı';
    } else if (state.running) {
        statusText = 'Kronometre Çalışıyor';
    } else if (state.paused || (state.frozen_elapsed_seconds && state.frozen_elapsed_seconds > 0)) {
        statusText = 'Kronometre Duraklatıldı';
    }

    return {
        running: Boolean(state.running),
        paused: Boolean(state.paused || (!state.running && state.frozen_elapsed_seconds > 0)),
        finished: Boolean(state.finished),
        statusText: statusText,
        elapsed_seconds: Number(elapsedSeconds.toFixed(3)),
        elapsed_time: secondsToTimeStr(elapsedSeconds, isTT),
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
                elapsed_seconds: 0.0,
                elapsed_time: "00'00\""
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
    const elapsedTimeStr = secondsToTimeStr(elapsedSeconds, isTT);

    let statusText = 'Kronometre Durduruldu';
    if (clockState.finished) {
        statusText = 'Yarış Tamamlandı';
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
        official_right_title: cfg.official_right_title || 'Baş Hakem',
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
            elapsed_seconds: Number(elapsedSeconds.toFixed(3)),
            elapsed_time: elapsedTimeStr,
            start_timestamp: clockState.start_timestamp,
            is_time_trial: isTT
        },
        raceRunning: Boolean(clockState.running),
        raceStartTime: clockState.start_timestamp,
        totalAthletes: data.athletes ? data.athletes.length : 0,
        totalCategories: data.categories ? data.categories.length : 0,
        timeZone: TimeService.getTimeZone()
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
    let offset = 0.0;
    if (category.start_time) {
        const baseline = getBaselineStartSeconds(data);
        if (baseline !== null) {
            const catSeconds = clockTimeToSeconds(category.start_time);
            offset += Math.max(0.0, catSeconds - baseline);
        }
    }
    offset += Number(category.start_interval || 0);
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
            description: cfg.description || '',
            is_lap_race: cfg.is_lap_race !== false,
            official_left_title: cfg.official_left_title || 'Finiş Hakemi',
            official_left_name: cfg.official_left_name || '',
            official_right_title: cfg.official_right_title || 'Baş Hakem',
            official_right_name: cfg.official_right_name || '',
            logo_left: cfg.logo_left || null,
            logo_right: cfg.logo_right || null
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
    let name = (data.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Yarış adı zorunludur' });
    if (/[\\/:*?"<>|]/.test(name)) {
        return res.status(400).json({ error: 'Yarış adı geçersiz karakterler içeriyor' });
    }
    if (listProjects().includes(name)) {
        return res.status(400).json({ error: `'${name}' adında bir yarış zaten var` });
    }

    const config = {
        name: name,
        race_type: data.race_type || '',
        organizer: data.organizer || '',
        city: data.city || '',
        race_date: data.race_date || '',
        description: data.description || '',
        is_lap_race: data.is_lap_race !== false,
        official_left_title: data.official_left_title || 'Finiş Hakemi',
        official_left_name: data.official_left_name || '',
        official_right_title: data.official_right_title || 'Baş Hakem',
        official_right_name: data.official_right_name || ''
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
    res.status(201).json(config);
});

app.post('/api/project/open', (req, res) => {
    const name = (req.body?.name || '').trim();
    if (!name || !listProjects().includes(name)) {
        return res.status(400).json({ error: `'${name}' adında bir yarış bulunamadı` });
    }
    activeProjectName = name;
    addRecentProject(name);
    const cfg = loadProjectConfig(name) || { name: name };
    res.json(cfg);
});

app.post('/api/project/close', (req, res) => {
    activeProjectName = null;
    res.json({ success: true });
});

app.delete('/api/project/:name', (req, res) => {
    const name = req.params.name;
    if (!listProjects().includes(name)) {
        return res.status(400).json({ error: `'${name}' adında bir yarış bulunamadı` });
    }
    if (activeProjectName === name) activeProjectName = null;
    const dir = getProjectDir(name);
    if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    res.json({ success: true });
});

app.post('/api/project/:name/duplicate', (req, res) => {
    const sourceName = req.params.name;
    const newName = (req.body?.new_name || '').trim();
    if (!newName) return res.status(400).json({ error: 'Yeni yarış adı zorunludur' });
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
    saveProjectConfig(newName, cfg);
    res.status(201).json(cfg);
});

app.post('/api/project/save-as', requireActiveProject, (req, res) => {
    const newName = (req.body?.new_name || '').trim();
    if (!newName) return res.status(400).json({ error: 'Yeni yarış adı zorunludur' });
    if (listProjects().includes(newName)) {
        return res.status(400).json({ error: `'${newName}' adında bir yarış zaten var` });
    }
    const sourceDir = getProjectDir(activeProjectName);
    const newDir = getProjectDir(newName);
    fs.cpSync(sourceDir, newDir, { recursive: true });
    const cfg = loadProjectConfig(newName) || {};
    cfg.name = newName;
    saveProjectConfig(newName, cfg);
    activeProjectName = newName;
    addRecentProject(newName);
    res.status(201).json(cfg);
});

app.put('/api/project/:name/settings', (req, res) => {
    const name = req.params.name;
    const cfg = loadProjectConfig(name);
    if (!cfg) return res.status(400).json({ error: `'${name}' adında bir yarış bulunamadı` });

    const data = req.body || {};
    Object.keys(data).forEach(key => {
        if (key !== 'name') cfg[key] = data[key];
    });
    saveProjectConfig(name, cfg);
    res.json(cfg);
});

app.post('/api/project/backup', requireActiveProject, (req, res) => {
    const sourceDir = getProjectDir(activeProjectName);
    const backupsDir = path.join(sourceDir, 'backups');
    if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

    const dateStr = TimeService.formatISO().replace(/[:.]/g, '-');
    const backupName = `backup_${dateStr}.json`;
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const backupContent = { config, data };

    fs.writeFileSync(path.join(backupsDir, backupName), JSON.stringify(backupContent, null, 2));
    res.status(201).json({ backup_file: backupName });
});

app.get('/api/project/:name/backups', (req, res) => {
    const name = req.params.name;
    const backupsDir = path.join(getProjectDir(name), 'backups');
    if (!fs.existsSync(backupsDir)) return res.json({ backups: [] });
    const files = fs.readdirSync(backupsDir).filter(f => f.endsWith('.json'));
    res.json({ backups: files });
});

app.post('/api/project/:name/restore', (req, res) => {
    const name = req.params.name;
    const backupFilename = req.body?.backup_filename;
    const backupPath = path.join(getProjectDir(name), 'backups', backupFilename);
    if (!fs.existsSync(backupPath)) {
        return res.status(400).json({ error: `'${backupFilename}' yedeği bulunamadı` });
    }
    try {
        const content = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
        if (content.config) saveProjectConfig(name, content.config);
        if (content.data) saveProjectData(name, content.data);
        res.json({ success: true });
    } catch (e) {
        res.status(400).json({ error: 'Yedek dosyası korrupt veya okunamadı' });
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

    const category = {
        id: data.nextCategoryId++,
        name: name,
        sort_order: data.categories.length,
        number_of_laps: isLap ? numLaps : null,
        laps: numLaps,
        start_time: body.start_time || null,
        start_interval: parseInt(body.start_interval || 0, 10),
        color: body.color || '#4f46e5',
        notes: body.notes || '',
        points_scale: body.points_scale !== undefined ? String(body.points_scale).trim() : (body.points !== undefined ? String(body.points).trim() : ''),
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
    if (body.points_scale !== undefined) cat.points_scale = String(body.points_scale).trim();
    else if (body.points !== undefined) cat.points_scale = String(body.points).trim();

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

    saveProjectData(activeProjectName, data);
    res.json(normalizeCategory(cat, isLap));
});

app.delete('/api/categories/:id', requireActiveProject, (req, res) => {
    const catId = Number(req.params.id);
    const data = loadProjectData(activeProjectName);
    data.categories = data.categories.filter(c => c.id !== catId);
    // Unassign athletes from deleted category
    data.athletes.forEach(a => {
        if (a.category_id === catId) a.category_id = null;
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
        category_id: body.category_id ? Number(body.category_id) : null,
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
    if (body.category_id !== undefined) data.athletes[idx].category_id = body.category_id ? Number(body.category_id) : null;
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
    try {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1 });
        if (!rows || rows.length === 0) return res.status(400).json({ error: 'Excel dosyası boş görünüyor' });

        const data = loadProjectData(activeProjectName);
        const headerRow = rows[0].map(h => String(h || '').trim().toLowerCase());

        const labelToKey = {
            numara: 'bib_number', ad: 'first_name', soyad: 'last_name',
            lisans_no: 'license_number', takim: 'team', dogum_yili: 'birth_year',
            cip_no: 'chip_number', cip_id: 'chip_id', kategori: 'category'
        };

        const headers = headerRow.map(h => labelToKey[h] || h);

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
            const catName = String(record.category || '').trim();

            if (!bib && !fn) continue;

            let categoryId = null;
            if (catName) {
                const cat = data.categories.find(c => c.name.toLowerCase() === catName.toLowerCase());
                if (!cat) {
                    errors.push(`Satır ${i + 1}: '${catName}' kategorisi bulunamadı`);
                    continue;
                }
                categoryId = cat.id;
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
        res.json({ imported, errors });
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

    // POST payload with dynamic layout and rows from client
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && Array.isArray(req.body.rows)) {
        const { columns, rows, subtitle } = req.body;
        const category = categoryId ? data.categories.find(c => c.id === categoryId) : null;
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
            date: TimeService.formatDisplayDate(config?.race_date),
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
                filename: `start_list_${category ? category.id : 'all'}.pdf`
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
                filename: `start_list_${category ? category.id : 'all'}.xlsx`
            });
        }
    }

    if (format === 'pdf') {
        return generateStartListPDF(res, data, config, categoryId, teamParam);
    }

    let category = null;
    let athletes = data.athletes;
    if (categoryId) {
        category = data.categories.find(c => c.id === categoryId);
        if (category) {
            athletes = athletes.filter(a => a.category_id === categoryId);
        }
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
    const infoRow = ['Tarih:', TimeService.formatDisplayDate(config?.race_date), 'Saat:', category?.start_time || '--:--:--', 'Mesafe:', distStr];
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
            cat ? cat.name : 'Kategorisiz',
            a.chip_id || ''
        ]);
    });

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!pageSetup'] = { orientation: 'portrait' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sporcular');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="start_list.xlsx"');
    res.send(buf);
});

// --- Timing API ---
app.get('/api/timing/clock', requireActiveProject, (req, res) => {
    res.json(getClockState());
});

app.post('/api/timing/clock/start', requireActiveProject, (req, res) => {
    const state = loadClockState(activeProjectName);
    if (!state.running) {
        const customStartTime = req.body?.custom_start_time;
        let startDt;
        if (customStartTime) {
            startDt = TimeService.getCustomStartTimestamp(customStartTime);
        } else {
            startDt = TimeService.now();
        }
        saveClockState(activeProjectName, {
            running: true,
            start_timestamp: TimeService.formatISO(startDt),
            frozen_elapsed_seconds: 0.0
        });
    }
    res.json(getClockState());
});

app.post('/api/timing/clock/stop', requireActiveProject, (req, res) => {
    const state = loadClockState(activeProjectName);
    if (state.running) {
        const frozenSeconds = getElapsedSecondsPrecise(state);
        saveClockState(activeProjectName, {
            running: false,
            start_timestamp: null,
            frozen_elapsed_seconds: frozenSeconds
        });
    }
    res.json(getClockState());
});

function processLapRecord(bibNumber, suppliedRawTime, source = 'manual', penaltySeconds = 0, manualEntry = false, customTimestamp = null) {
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
        const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp) : TimeService.formatLogTimestamp();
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
    const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp) : TimeService.formatLogTimestamp();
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

    const result = processLapRecord(bib, req.body?.elapsed_time, source, 0, manualEntry, customTimestamp);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.post('/api/record-rfid', requireActiveProject, (req, res) => {
    const chipId = (req.body?.chip_id || '').trim();
    const data = loadProjectData(activeProjectName);
    let athlete = data.athletes.find(a => a.chip_id === chipId || String(a.bib_number) === chipId);

    if (!athlete && !isNaN(Number(chipId)) && chipId !== '') {
        const result = processLapRecord(Number(chipId), req.body?.elapsed_time, 'rfid');
        if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
        return res.json(result);
    }
    if (!athlete) return res.status(404).json({ error: `'${chipId}' çipi veya göğüs numarası bulunamadı` });

    const result = processLapRecord(athlete.bib_number, req.body?.elapsed_time, 'rfid');
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.post('/api/timing/manual-lap', requireActiveProject, (req, res) => {
    const bib = Number(req.body?.bib_number);
    const rawTime = req.body?.raw_time;
    if (isNaN(bib)) return res.status(400).json({ error: 'Numara tam sayı olmalıdır' });
    if (!rawTime) return res.status(400).json({ error: 'Tur zamanı gereklidir' });

    const result = processLapRecord(bib, rawTime, 'manual', 0, true);
    if (result.notFound) return res.status(404).json({ error: 'Sporcu bulunamadı' });
    if (result.rejected) return res.status(409).json({ error: result.message, rejected: true });
    res.json(result);
});

app.delete('/api/laps/:lap_id', requireActiveProject, (req, res) => {
    const lapId = Number(req.params.lap_id);
    const data = loadProjectData(activeProjectName);
    const lap = data.laps.find(l => l.id === lapId);
    if (lap) {
        lap.removed = true;
        const athlete = data.athletes.find(a => a.id === lap.athlete_id);
        if (athlete && athlete.status === 'finished') {
            const cat = data.categories.find(c => c.id === athlete.category_id);
            const remaining = data.laps.filter(l => l.athlete_id === athlete.id && !l.removed).length;
            if (cat && remaining < cat.laps) {
                athlete.status = 'registered';
            }
        }
        saveProjectData(activeProjectName, data);
    }
    res.json({ success: true });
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
    const validStatuses = ['registered', 'dns', 'dnf', 'dq', 'finished'];
    if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Bilinmeyen durum '${status}'` });
    }

    const data = loadProjectData(activeProjectName);
    const athlete = data.athletes.find(a => a.bib_number === bib);
    if (!athlete) return res.status(404).json({ error: `${bib} numaralı sporcu bulunamadı` });

    athlete.status = status;
    saveProjectData(activeProjectName, data);
    res.json({ success: true, status: status });
});

// Helper for results computation
function computeAthleteCurrentState(data) {
    const cfg = (data && data.config) ? data.config : (activeProjectName ? loadProjectConfig(activeProjectName) : null);
    const isTT = Boolean(cfg?.is_time_trial);
    const isLapRace = cfg ? (cfg.is_lap_race !== false) : true;

    return data.athletes.map(athlete => {
        const cat = data.categories.find(c => c.id === athlete.category_id);
        const categoryName = cat ? cat.name : 'Uncategorized';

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
            correctedTime = latest.corrected_time;
            const correctedSeconds = timeStrToSeconds(correctedTime);
            adjustedSeconds = correctedSeconds + penaltySeconds;
            adjustedTime = formatRaceTime(adjustedSeconds, isTT);
            latestLapId = latest.id;

            if (athleteLaps.length >= 2) {
                const prevSeconds = timeStrToSeconds(athleteLaps[athleteLaps.length - 2].corrected_time);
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

    return attachCategoryRanksAndPoints(data, entries);
}

function parsePointsScale(scaleStr) {
    if (!scaleStr || typeof scaleStr !== 'string') return [];
    return scaleStr
        .split(',')
        .map(s => s.trim())
        .filter(s => s !== '' && !isNaN(Number(s)))
        .map(s => Math.floor(Number(s)));
}

function attachCategoryRanksAndPoints(data, entries) {
    const tierPosLabel = { 1: '-', 2: 'DNF', 3: 'DNS', 4: 'DQ' };
    const byCategory = {};

    entries.forEach(e => {
        const catName = e.category_name || 'Uncategorized';
        if (!byCategory[catName]) byCategory[catName] = [];
        byCategory[catName].push(e);
    });

    Object.keys(byCategory).forEach(catName => {
        const catGroup = byCategory[catName];
        const cat = data.categories ? data.categories.find(c => c.name.toLowerCase() === catName.toLowerCase()) : null;
        const pointsScaleStr = cat ? (cat.points_scale || cat.points || '') : '';
        const pointsList = parsePointsScale(pointsScaleStr);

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
            return 0;
        });

        let classifiedCounter = 0;
        sorted.forEach(entry => {
            const t = tierOf(entry);
            if (t === 0) {
                classifiedCounter++;
                entry.category_position = classifiedCounter;
                if (pointsList.length > 0) {
                    if (classifiedCounter <= pointsList.length) {
                        entry.points = pointsList[classifiedCounter - 1];
                    } else {
                        entry.points = 0;
                    }
                } else {
                    entry.points = null;
                }
            } else {
                entry.category_position = tierPosLabel[t] || '-';
                entry.points = null;
            }
        });
    });

    return entries;
}

function tierOf(entry) {
    if (entry.status === 'dnf') return 2;
    if (entry.status === 'dns') return 3;
    if (entry.status === 'dq') return 4;
    if (entry.laps_completed === 0) return 1;
    return 0;
}

function rankGroup(entries) {
    const tierPosLabel = { 1: '-', 2: 'DNF', 3: 'DNS', 4: 'DQ' };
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
        return 0;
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
    const leader = ordered.find(e => tierOf(e) === 0) || null;
    const cfg = activeProjectName ? loadProjectConfig(activeProjectName) : null;
    const isTT = cfg ? Boolean(cfg.is_time_trial) : false;

    ordered.forEach(entry => {
        const t = tierOf(entry);
        if (t !== 0 || !leader) {
            entry.gap = '-';
        } else {
            const lapDeficit = leader.laps_completed - entry.laps_completed;
            if (lapDeficit > 0) {
                entry.gap = `-${lapDeficit} Lap${lapDeficit > 1 ? 's' : ''}`;
            } else {
                const gapSecs = (entry.adjusted_seconds || 0) - (leader.adjusted_seconds || 0);
                entry.gap = gapSecs <= 0 ? '-' : formatGapTime(gapSecs, isTT);
            }
        }

        if (t === 2 || t === 4) { // DNF, DQ
            entry.laps_completed = null;
            entry.adjusted_time = null;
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
        board[catName] = { active: [], not_started: [], dnf: [], dns: [], dq: [] };

        ranked.forEach(entry => {
            const t = tierOf(entry);
            const bucketMap = { 0: 'active', 1: 'not_started', 2: 'dnf', 3: 'dns', 4: 'dq' };
            const bucket = bucketMap[t] || 'not_started';

            board[catName][bucket].push({
                athlete_id: entry.athlete_id,
                bib_number: entry.bib_number,
                first_name: entry.first_name,
                last_name: entry.last_name,
                license_number: entry.license_number,
                team: entry.team,
                status: entry.status,
                lap_count: entry.laps_completed,
                elapsed_time: entry.corrected_time ? formatRaceTime(entry.corrected_time, isTT) : '-',
                gap: entry.gap || '-',
                last_lap_time: entry.last_lap_time || '-',
                category_position: entry.position,
                latest_lap_id: entry.latest_lap_id,
                is_unknown: Boolean(entry.is_unknown)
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
            dq: catEntries.filter(e => e.status === 'dq').length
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
                category_name: cat ? cat.name : 'Uncategorized',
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

app.all('/api/results/export', requireActiveProject, (req, res) => {
    const data = loadProjectData(activeProjectName);
    const config = loadProjectConfig(activeProjectName);
    const categoryName = req.query.category || req.body?.category;
    const teamParam = (req.query.team || req.body?.team || '').trim();
    const format = (req.query.format || req.body?.format || 'xlsx').toLowerCase();

    // POST payload with dynamic layout and rows from client
    if (req.method === 'POST' && req.body && Array.isArray(req.body.columns) && Array.isArray(req.body.rows)) {
        const { columns, rows, subtitle, summary } = req.body;
        const category = categoryName ? data.categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase()) : null;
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
            date: TimeService.formatDisplayDate(config?.race_date),
            time: category?.start_time || '--:--:--',
            distance: distStr,
            avg_speed: winnerSpeedStr,
            is_lap_race: isLapRace
        };

        const reportTitle = 'Sonuçlar';
        const raceName = config?.name || 'Yarış';
        const subTitleStr = subtitle || (categoryName || 'Genel Klasman');
        const catFilename = categoryName ? categoryName.replace(/[^a-zA-Z0-9]/g, '_') : 'overall';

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
                filename: `results_${catFilename}.pdf`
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
                filename: `results_${catFilename}.xlsx`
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
        return generateResultsPDF(res, data, config, categoryName, ranked);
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
    const infoRow = ['Tarih:', TimeService.formatDisplayDate(config?.race_date), 'Saat:', category?.start_time || '--:--:--', 'Mesafe:', distStr, 'Ort. Hız:', winnerSpeedStr !== '-' ? winnerSpeedStr : '—'];

    const isOverall = !categoryName;

    const tableHeaders = ['Sıra', 'Sırt No', 'Ad', 'Soyad', 'Lisans No', 'Takım', 'Doğum Yılı'];
    if (isOverall) tableHeaders.push('Kategori');
    if (isLapRace) tableHeaders.push('Tur');
    tableHeaders.push('Zaman', 'Fark', 'Puan');

    const rows = [
        titleRow1,
        titleRow2,
        titleRow3,
        infoRow,
        [],
        tableHeaders
    ];

    ranked.forEach(e => {
        const pointsVal = (e.status === 'dnf' || e.status === 'dns' || e.status === 'dq' || e.points == null) ? '' : e.points;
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
        r.push(e.adjusted_time || '-', e.gap || '-', pointsVal);

        rows.push(r);
    });

    let finishedCount = 0;
    let dnfCount = 0;
    let dnsCount = 0;
    let dqCount = 0;

    ranked.forEach(e => {
        if (e.status === 'dns') dnsCount++;
        else if (e.status === 'dnf') dnfCount++;
        else if (e.status === 'dq') dqCount++;
        else finishedCount++;
    });

    const totalCount = ranked.length;
    rows.push([
        `Total: ${totalCount}    Finished: ${finishedCount}    DNF: ${dnfCount}    DNS: ${dnsCount}    DQ: ${dqCount}`
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!pageSetup'] = { orientation: 'portrait' };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sonuçlar');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="results_${categoryName || 'overall'}.xlsx"`);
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
                formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp);
                passageTime = TimeService.formatTimeStr(l.timestamp);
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
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp);
            passageTime = TimeService.formatTimeStr(l.timestamp);
        }
        return {
            log_no: l.id,
            id: l.id,
            athlete_id: l.athlete_id,
            bib_number: athlete ? athlete.bib_number : '-',
            first_name: athlete ? athlete.first_name : '',
            last_name: athlete ? athlete.last_name : '',
            category_name: cat ? cat.name : 'Uncategorized',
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
    const timestamp = customTimestamp ? TimeService.formatLogTimestamp(customTimestamp) : TimeService.formatLogTimestamp();
    const rawTime = req.body.raw_time || getCurrentElapsedTimeStr();

    const pendingLap = {
        id: data.nextLapId++,
        athlete_id: null,
        bib_number: null,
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
    if (isNaN(bibNumber)) return res.status(400).json({ error: 'Göğüs numarası sayısal olmalıdır' });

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
            formattedTimestamp = TimeService.formatLogTimestamp(l.timestamp);
            passageTime = TimeService.formatTimeStr(l.timestamp);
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
app.get('/race-manager', (req, res) => res.render('race_manager'));
app.get('/log', (req, res) => res.render('log'));

// --- Swap Athlete Identity ---
app.post('/api/athletes/swap-identity', requireActiveProject, (req, res) => {
    const { source_bib, target_bib } = req.body || {};
    const sourceBibNum = Number(source_bib);
    const targetBibNum = Number(target_bib);

    if (isNaN(sourceBibNum) || isNaN(targetBibNum)) {
        return res.status(400).json({ error: 'Geçerli iki göğüs numarası girilmelidir' });
    }
    if (sourceBibNum === targetBibNum) {
        return res.status(400).json({ error: 'Kaynak ve hedef göğüs numaraları aynı olamaz' });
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
            'timeService.js', 'time_service.py',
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
