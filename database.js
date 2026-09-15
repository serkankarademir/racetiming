import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { DatabaseSync } from 'node:sqlite';
import { TimeService } from './timeService.js';
import { extractUmutPackage, createUmutPackage } from './umutService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Centralized paths
const INSTANCE_DIR = process.env.YARIS_INSTANCE_DIR || path.join(__dirname, 'instance');
const PROJECTS_DIR = process.env.YARIS_PROJECTS_DIR || path.join(__dirname, 'projects');

if (!fs.existsSync(INSTANCE_DIR)) fs.mkdirSync(INSTANCE_DIR, { recursive: true });
if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });

let DATABASE_PATH = process.env.YARIS_DB_PATH || path.join(INSTANCE_DIR, 'yaris.db');

let dbInstance = null;

export function getDatabasePath() {
    return DATABASE_PATH;
}

export function setDatabasePath(newPath) {
    if (dbInstance) {
        try { dbInstance.close(); } catch (e) {}
        dbInstance = null;
    }
    DATABASE_PATH = newPath;
    const dir = path.dirname(DATABASE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return initDatabase();
}

/**
 * Returns the active SQLite database instance, configuring pragmas on first load.
 */
export function getDb() {
    if (!dbInstance) {
        const dir = path.dirname(DATABASE_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        dbInstance = new DatabaseSync(DATABASE_PATH);
        // SQLite performance, locking & integrity PRAGMAs
        dbInstance.exec('PRAGMA foreign_keys = ON;');
        dbInstance.exec('PRAGMA journal_mode = WAL;');
        dbInstance.exec('PRAGMA synchronous = NORMAL;');
        dbInstance.exec('PRAGMA busy_timeout = 5000;');
    }
    return dbInstance;
}

/**
 * Execute a callback inside a SQLite transaction.
 */
export function runInTransaction(callback) {
    const db = getDb();
    db.exec('BEGIN TRANSACTION;');
    try {
        const result = callback(db);
        db.exec('COMMIT;');
        return result;
    } catch (err) {
        try { db.exec('ROLLBACK;'); } catch (rbErr) {}
        throw err;
    }
}

/**
 * Creates all tables, indexes, and schema versioning if they do not exist.
 */
export function initDatabase() {
    const db = getDb();

    // 1. Schema version table
    db.exec(`
        CREATE TABLE IF NOT EXISTS schema_version (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        );
    `);

    // 2. Races table
    db.exec(`
        CREATE TABLE IF NOT EXISTS races (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            race_date TEXT,
            start_time TEXT,
            race_type TEXT,
            distance REAL,
            lap_count INTEGER,
            has_subcategories INTEGER DEFAULT 0,
            is_lap_race INTEGER DEFAULT 1,
            is_time_trial INTEGER DEFAULT 0,
            organizer TEXT,
            city TEXT,
            description TEXT,
            official_left_title TEXT,
            official_left_name TEXT,
            official_right_title TEXT,
            official_right_name TEXT,
            logo_left TEXT,
            logo_right TEXT,
            active_file_path TEXT,
            stopwatch_start_datetime TEXT,
            config_json TEXT,
            created_at TEXT,
            updated_at TEXT
        );
    `);

    // 3. Categories table (supports hierarchical parent/subcategories via parent_id and complete category metadata)
    db.exec(`
        CREATE TABLE IF NOT EXISTS categories (
            race_id INTEGER NOT NULL,
            id INTEGER NOT NULL,
            name TEXT NOT NULL,
            parent_id INTEGER,
            color TEXT,
            notes TEXT,
            laps INTEGER,
            number_of_laps INTEGER,
            lap_distance_km REAL,
            first_lap_different INTEGER DEFAULT 0,
            first_lap_distance_km REAL,
            total_distance_km REAL,
            distance_km REAL,
            start_time TEXT,
            start_interval INTEGER DEFAULT 0,
            is_time_trial INTEGER DEFAULT 0,
            is_unknown INTEGER DEFAULT 0,
            sort_order INTEGER DEFAULT 0,
            created_at TEXT,
            updated_at TEXT,
            PRIMARY KEY (race_id, id),
            FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE
        );
    `);

    // 4. Athletes table (supports OTL metadata, unknown chips, original status and data)
    db.exec(`
        CREATE TABLE IF NOT EXISTS athletes (
            race_id INTEGER NOT NULL,
            id INTEGER NOT NULL,
            bib_number INTEGER,
            first_name TEXT NOT NULL,
            last_name TEXT NOT NULL,
            gender TEXT,
            license_number TEXT,
            team TEXT,
            birth_year INTEGER,
            chip_number TEXT,
            chip_id TEXT,
            category_id INTEGER,
            subcategory_id INTEGER,
            athlete_start_time TEXT,
            print_start_time TEXT,
            saat TEXT,
            status TEXT DEFAULT 'registered',
            notes TEXT,
            is_unknown INTEGER DEFAULT 0,
            otl_timestamp INTEGER,
            original_status TEXT,
            original_data TEXT,
            created_at TEXT,
            updated_at TEXT,
            PRIMARY KEY (race_id, id),
            FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE
        );
    `);

    // 5. Laps / Timing events table
    db.exec(`
        CREATE TABLE IF NOT EXISTS laps (
            race_id INTEGER NOT NULL,
            id INTEGER NOT NULL,
            athlete_id INTEGER,
            bib_number INTEGER,
            lap_number INTEGER,
            timestamp TEXT,
            raw_time TEXT,
            corrected_time TEXT,
            source TEXT,
            penalty_seconds REAL DEFAULT 0,
            manual_entry INTEGER DEFAULT 0,
            pending INTEGER DEFAULT 0,
            removed INTEGER DEFAULT 0,
            edited INTEGER DEFAULT 0,
            original_raw_time TEXT,
            original_corrected_time TEXT,
            edit_reason TEXT,
            created_at TEXT,
            PRIMARY KEY (race_id, id),
            FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE
        );
    `);

    // 6. Clock states table
    db.exec(`
        CREATE TABLE IF NOT EXISTS clock_states (
            race_id INTEGER PRIMARY KEY,
            running INTEGER DEFAULT 0,
            start_timestamp TEXT,
            frozen_elapsed_seconds REAL DEFAULT 0,
            updated_at TEXT,
            FOREIGN KEY (race_id) REFERENCES races(id) ON DELETE CASCADE
        );
    `);

    // 7. App settings table
    db.exec(`
        CREATE TABLE IF NOT EXISTS app_settings (
            key TEXT PRIMARY KEY,
            value TEXT
        );
    `);

    // 8. Performance and query Indexes
    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_races_name ON races(name);
        CREATE INDEX IF NOT EXISTS idx_categories_race ON categories(race_id);
        CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id);
        CREATE INDEX IF NOT EXISTS idx_athletes_race ON athletes(race_id);
        CREATE INDEX IF NOT EXISTS idx_athletes_bib ON athletes(race_id, bib_number);
        CREATE INDEX IF NOT EXISTS idx_athletes_category ON athletes(category_id);
        CREATE INDEX IF NOT EXISTS idx_athletes_subcategory ON athletes(subcategory_id);
        CREATE INDEX IF NOT EXISTS idx_laps_race ON laps(race_id);
        CREATE INDEX IF NOT EXISTS idx_laps_athlete ON laps(athlete_id);
        CREATE INDEX IF NOT EXISTS idx_laps_race_athlete ON laps(race_id, athlete_id, lap_number);
    `);

    // 9. Excel Mapping Profiles table for saved athlete import mappings
    db.exec(`
        CREATE TABLE IF NOT EXISTS excel_mapping_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            mapping_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    `);

    // 9. Schema version tracking & migrations for existing databases
    const currentVersionStmt = db.prepare('SELECT MAX(version) as max_v FROM schema_version;');
    const row = currentVersionStmt.get();
    let currentV = row && row.max_v ? row.max_v : 0;
    if (currentV === 0) {
        const insVer = db.prepare('INSERT INTO schema_version (version, applied_at) VALUES (?, ?);');
        insVer.run(1, new Date().toISOString());
        currentV = 1;
    }

    // Migration: Check and add missing columns to categories table
    try {
        const catCols = db.prepare('PRAGMA table_info(categories);').all().map(c => c.name);
        const missingCatCols = [
            { name: 'notes', def: 'ALTER TABLE categories ADD COLUMN notes TEXT;' },
            { name: 'number_of_laps', def: 'ALTER TABLE categories ADD COLUMN number_of_laps INTEGER;' },
            { name: 'lap_distance_km', def: 'ALTER TABLE categories ADD COLUMN lap_distance_km REAL;' },
            { name: 'first_lap_different', def: 'ALTER TABLE categories ADD COLUMN first_lap_different INTEGER DEFAULT 0;' },
            { name: 'first_lap_distance_km', def: 'ALTER TABLE categories ADD COLUMN first_lap_distance_km REAL;' },
            { name: 'total_distance_km', def: 'ALTER TABLE categories ADD COLUMN total_distance_km REAL;' },
            { name: 'distance_km', def: 'ALTER TABLE categories ADD COLUMN distance_km REAL;' },
            { name: 'start_time', def: 'ALTER TABLE categories ADD COLUMN start_time TEXT;' },
            { name: 'start_interval', def: 'ALTER TABLE categories ADD COLUMN start_interval INTEGER DEFAULT 0;' },
            { name: 'is_unknown', def: 'ALTER TABLE categories ADD COLUMN is_unknown INTEGER DEFAULT 0;' }
        ];

        for (const col of missingCatCols) {
            if (!catCols.includes(col.name)) {
                db.exec(col.def);
                console.log(`[Migration] Added column "${col.name}" to categories table`);
            }
        }
    } catch (e) {
        console.error('[Migration] Error checking/adding categories columns:', e);
    }

    // Migration: Check and add missing columns to athletes table
    try {
        const athleteCols = db.prepare('PRAGMA table_info(athletes);').all().map(c => c.name);
        const missingAthCols = [
            { name: 'gender', def: 'ALTER TABLE athletes ADD COLUMN gender TEXT;' },
            { name: 'is_unknown', def: 'ALTER TABLE athletes ADD COLUMN is_unknown INTEGER DEFAULT 0;' },
            { name: 'otl_timestamp', def: 'ALTER TABLE athletes ADD COLUMN otl_timestamp INTEGER;' },
            { name: 'original_status', def: 'ALTER TABLE athletes ADD COLUMN original_status TEXT;' },
            { name: 'original_data', def: 'ALTER TABLE athletes ADD COLUMN original_data TEXT;' }
        ];

        for (const col of missingAthCols) {
            if (!athleteCols.includes(col.name)) {
                db.exec(col.def);
                console.log(`[Migration] Added column "${col.name}" to athletes table`);
            }
        }
    } catch (e) {
        console.error('[Migration] Error checking/adding athletes columns:', e);
    }

    // Record migration version 3
    if (currentV < 3) {
        const insVer = db.prepare('INSERT INTO schema_version (version, applied_at) VALUES (?, ?);');
        insVer.run(3, new Date().toISOString());
    }

    // Auto-migrate any existing project files or .umut archives on startup if database is empty
    migrateExistingProjectsIfNeeded();

    return db;
}

/**
 * Check SQLite database integrity and foreign key constraints.
 */
export function checkDatabaseIntegrity() {
    const db = getDb();
    const integrityRows = db.prepare('PRAGMA integrity_check;').all();
    const fkRows = db.prepare('PRAGMA foreign_key_check;').all();
    return {
        integrity: integrityRows,
        healthy: integrityRows.length === 1 && integrityRows[0].integrity_check === 'ok',
        foreignKeyViolations: fkRows
    };
}

/**
 * Backup the active SQLite database safely.
 */
export function backupDatabase(destPath) {
    const db = getDb();
    const targetFile = destPath || path.join(INSTANCE_DIR, `yaris_backup_${new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)}.db`);
    const targetDir = path.dirname(targetFile);
    if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

    // SQLite backup via vacuum into target file (safe while WAL is active)
    db.prepare('VACUUM INTO ?;').run(targetFile);
    return targetFile;
}

/**
 * Restore the SQLite database from a backup file safely.
 */
export function restoreDatabase(sourcePath) {
    if (!fs.existsSync(sourcePath)) {
        throw new Error(`Yedek veritabanı dosyası bulunamadı: ${sourcePath}`);
    }

    // Create a safety backup of active database before restore
    const safetyBackup = path.join(INSTANCE_DIR, `yaris_pre_restore_${Date.now()}.db`);
    try {
        backupDatabase(safetyBackup);
    } catch (e) {
        console.warn('[Database] Pre-restore safety backup failed, continuing carefully:', e);
    }

    if (dbInstance) {
        try { dbInstance.close(); } catch (e) {}
        dbInstance = null;
    }

    fs.copyFileSync(sourcePath, DATABASE_PATH);
    return initDatabase();
}

/**
 * App Settings Helpers
 */
export function getAppSetting(key, defaultValue = null) {
    const db = getDb();
    const stmt = db.prepare('SELECT value FROM app_settings WHERE key = ?;');
    const row = stmt.get(key);
    if (!row) return defaultValue;
    try {
        return JSON.parse(row.value);
    } catch (e) {
        return row.value;
    }
}

export function setAppSetting(key, value) {
    const db = getDb();
    const valStr = (typeof value === 'object' && value !== null) ? JSON.stringify(value) : String(value);
    const stmt = db.prepare(`
        INSERT INTO app_settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value;
    `);
    stmt.run(key, valStr);
}

export function getRecentProjects() {
    return getAppSetting('recent_projects', []) || [];
}

export function addRecentProject(name) {
    if (!name) return;
    let recent = getRecentProjects();
    recent = recent.filter(n => n !== name);
    recent.unshift(name);
    if (recent.length > 10) recent = recent.slice(0, 10);
    setAppSetting('recent_projects', recent);
}

/**
 * List all races stored in SQLite.
 */
export function listRaces() {
    const db = getDb();
    const stmt = db.prepare('SELECT name FROM races ORDER BY id DESC;');
    const rows = stmt.all();
    return rows.map(r => r.name);
}

/**
 * Load race config from SQLite.
 */
export function loadRaceConfig(raceName) {
    if (!raceName) return null;
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM races WHERE name = ?;');
    const row = stmt.get(raceName);
    if (!row) return null;

    let extraConfig = {};
    if (row.config_json) {
        try { extraConfig = JSON.parse(row.config_json); } catch (e) {}
    }

    return {
        ...extraConfig,
        id: row.id,
        name: row.name,
        race_date: row.race_date || '',
        start_time: row.start_time || '',
        race_type: row.race_type || '',
        distance: row.distance != null ? row.distance : (extraConfig.distance || null),
        race_distance_km: extraConfig.race_distance_km || row.distance || null,
        total_distance_km: extraConfig.total_distance_km || row.distance || null,
        lap_count: row.lap_count != null ? row.lap_count : (extraConfig.lap_count || null),
        has_subcategories: Boolean(row.has_subcategories),
        is_lap_race: row.is_lap_race !== 0,
        is_time_trial: Boolean(row.is_time_trial),
        organizer: row.organizer || '',
        city: row.city || '',
        description: row.description || '',
        official_left_title: row.official_left_title || 'Finiş Hakemi',
        official_left_name: row.official_left_name || '',
        official_right_title: row.official_right_title || 'Yarış Komiseri',
        official_right_name: row.official_right_name || '',
        logo_left: row.logo_left || null,
        logo_right: row.logo_right || null,
        active_file_path: row.active_file_path || null,
        stopwatch_start_datetime: row.stopwatch_start_datetime || null,
        column_layout_race: extraConfig.column_layout_race || null,
        column_layout_results: extraConfig.column_layout_results || null,
        column_layout_log: extraConfig.column_layout_log || null,
        column_layout_athletes: extraConfig.column_layout_athletes || null,
        publishingSettings: extraConfig.publishingSettings || null
    };
}

/**
 * Save race config into SQLite.
 */
export function saveRaceConfig(raceName, config) {
    if (!raceName || !config) return;
    const db = getDb();
    const existing = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);

    const isTT = Boolean(
        config.is_time_trial ||
        (config.race_type && (
            config.race_type.trim().toLowerCase() === 'zamana karşı yarış' ||
            config.race_type.trim().toLowerCase() === 'zamana karşı' ||
            config.race_type.trim().toLowerCase().includes('zamana karşı') ||
            config.race_type.trim().toLowerCase().includes('time trial')
        ))
    );

    const isLapRace = isTT ? 0 : (config.is_lap_race !== false ? 1 : 0);
    const hasSubcats = Boolean(config.has_subcategories) ? 1 : 0;
    const now = new Date().toISOString();

    const extraFields = { ...config };
    delete extraFields.id;
    delete extraFields.name;
    delete extraFields.race_date;
    delete extraFields.start_time;
    delete extraFields.race_type;
    delete extraFields.distance;
    delete extraFields.lap_count;
    delete extraFields.has_subcategories;
    delete extraFields.is_lap_race;
    delete extraFields.is_time_trial;
    delete extraFields.organizer;
    delete extraFields.city;
    delete extraFields.description;
    delete extraFields.official_left_title;
    delete extraFields.official_left_name;
    delete extraFields.official_right_title;
    delete extraFields.official_right_name;
    delete extraFields.logo_left;
    delete extraFields.logo_right;
    delete extraFields.active_file_path;
    delete extraFields.stopwatch_start_datetime;

    const configJson = JSON.stringify(extraFields);

    if (existing) {
        const stmt = db.prepare(`
            UPDATE races SET
                race_date = ?,
                start_time = ?,
                race_type = ?,
                distance = ?,
                lap_count = ?,
                has_subcategories = ?,
                is_lap_race = ?,
                is_time_trial = ?,
                organizer = ?,
                city = ?,
                description = ?,
                official_left_title = ?,
                official_left_name = ?,
                official_right_title = ?,
                official_right_name = ?,
                logo_left = ?,
                logo_right = ?,
                active_file_path = ?,
                stopwatch_start_datetime = ?,
                config_json = ?,
                updated_at = ?
            WHERE id = ?;
        `);
        stmt.run(
            config.race_date || null,
            config.start_time || null,
            config.race_type || null,
            config.distance != null ? Number(config.distance) : (config.race_distance_km != null ? Number(config.race_distance_km) : null),
            config.lap_count != null ? Number(config.lap_count) : null,
            hasSubcats,
            isLapRace,
            isTT ? 1 : 0,
            config.organizer || '',
            config.city || '',
            config.description || '',
            config.official_left_title || 'Finiş Hakemi',
            config.official_left_name || '',
            config.official_right_title || 'Yarış Komiseri',
            config.official_right_name || '',
            config.logo_left || null,
            config.logo_right || null,
            config.active_file_path || null,
            config.stopwatch_start_datetime || null,
            configJson,
            now,
            existing.id
        );
    } else {
        const stmt = db.prepare(`
            INSERT INTO races (
                name, race_date, start_time, race_type, distance, lap_count,
                has_subcategories, is_lap_race, is_time_trial, organizer, city,
                description, official_left_title, official_left_name, official_right_title,
                official_right_name, logo_left, logo_right, active_file_path,
                stopwatch_start_datetime, config_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `);
        stmt.run(
            raceName,
            config.race_date || null,
            config.start_time || null,
            config.race_type || null,
            config.distance != null ? Number(config.distance) : (config.race_distance_km != null ? Number(config.race_distance_km) : null),
            config.lap_count != null ? Number(config.lap_count) : null,
            hasSubcats,
            isLapRace,
            isTT ? 1 : 0,
            config.organizer || '',
            config.city || '',
            config.description || '',
            config.official_left_title || 'Finiş Hakemi',
            config.official_left_name || '',
            config.official_right_title || 'Yarış Komiseri',
            config.official_right_name || '',
            config.logo_left || null,
            config.logo_right || null,
            config.active_file_path || null,
            config.stopwatch_start_datetime || null,
            configJson,
            now,
            now
        );
    }
}

/**
 * Load complete race data (categories, subcategories, athletes, laps) from SQLite.
 */
export function loadRaceData(raceName) {
    if (!raceName) {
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

    const db = getDb();
    const raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    if (!raceRow) {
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

    const raceId = raceRow.id;

    // Load categories & hierarchical subcategories
    const catRows = db.prepare('SELECT * FROM categories WHERE race_id = ? ORDER BY sort_order ASC, id ASC;').all(raceId);
    const mainCategories = [];
    const subcatsByParent = {};
    let maxCatId = 0;
    let maxSubId = 0;

    catRows.forEach(c => {
        if (c.id > maxCatId) maxCatId = c.id;
        const numLaps = c.number_of_laps != null ? c.number_of_laps : (c.laps != null ? c.laps : 1);
        const lapDist = c.lap_distance_km != null ? c.lap_distance_km : (c.distance_km != null ? c.distance_km : null);
        const firstDiff = Boolean(c.first_lap_different);
        const firstDist = c.first_lap_distance_km != null ? c.first_lap_distance_km : null;
        let totDist = c.total_distance_km != null ? c.total_distance_km : (c.distance_km != null ? c.distance_km : null);

        if (c.parent_id) {
            if (c.id > maxSubId) maxSubId = c.id;
            if (!subcatsByParent[c.parent_id]) subcatsByParent[c.parent_id] = [];
            subcatsByParent[c.parent_id].push({
                id: c.id,
                name: c.name,
                sort_order: c.sort_order != null ? c.sort_order : 0,
                color: c.color || null,
                notes: c.notes || '',
                laps: c.laps != null ? c.laps : numLaps,
                number_of_laps: numLaps,
                lap_distance_km: lapDist,
                first_lap_different: firstDiff,
                first_lap_distance_km: firstDist,
                total_distance_km: totDist,
                start_time: c.start_time || null,
                start_interval: c.start_interval != null ? c.start_interval : 0,
                is_time_trial: Boolean(c.is_time_trial),
                is_unknown: Boolean(c.is_unknown)
            });
        } else {
            mainCategories.push({
                id: c.id,
                name: c.name,
                sort_order: c.sort_order != null ? c.sort_order : 0,
                number_of_laps: numLaps,
                laps: numLaps,
                start_time: c.start_time || null,
                start_interval: c.start_interval != null ? c.start_interval : 0,
                color: c.color || null,
                notes: c.notes || '',
                lap_distance_km: lapDist,
                first_lap_different: firstDiff,
                first_lap_distance_km: firstDist,
                total_distance_km: totDist,
                is_time_trial: Boolean(c.is_time_trial),
                is_unknown: Boolean(c.is_unknown),
                subcategories: []
            });
        }
    });

    mainCategories.forEach(mc => {
        mc.subcategories = subcatsByParent[mc.id] || [];
    });

    // Load athletes
    const athleteRows = db.prepare('SELECT * FROM athletes WHERE race_id = ? ORDER BY id ASC;').all(raceId);
    let maxAthleteId = 0;
    const athletes = athleteRows.map(a => {
        if (a.id > maxAthleteId) maxAthleteId = a.id;
        let origData = null;
        if (a.original_data) {
            try {
                origData = typeof a.original_data === 'string' ? JSON.parse(a.original_data) : a.original_data;
            } catch (e) {
                origData = null;
            }
        }
        const athObj = {
            id: a.id,
            bib_number: a.bib_number != null ? Number(a.bib_number) : null,
            first_name: a.first_name,
            last_name: a.last_name,
            gender: a.gender || null,
            license_number: a.license_number || null,
            team: a.team || null,
            birth_year: a.birth_year != null ? Number(a.birth_year) : null,
            chip_number: a.chip_number || '-',
            chip_id: a.chip_id || '-',
            category_id: a.category_id != null ? Number(a.category_id) : null,
            subcategory_id: a.subcategory_id != null ? Number(a.subcategory_id) : null,
            athlete_start_time: a.athlete_start_time || null,
            print_start_time: a.print_start_time || null,
            saat: a.saat || null,
            status: a.status || 'registered',
            notes: a.notes || null,
            is_unknown: Boolean(a.is_unknown)
        };
        if (a.otl_timestamp != null) athObj.otl_timestamp = Number(a.otl_timestamp);
        if (a.original_status) athObj.original_status = a.original_status;
        if (origData) athObj.original_data = origData;
        return athObj;
    });

    // Load laps / timing records
    const lapRows = db.prepare('SELECT * FROM laps WHERE race_id = ? ORDER BY id ASC;').all(raceId);
    let maxLapId = 0;
    const laps = lapRows.map(l => {
        if (l.id > maxLapId) maxLapId = l.id;
        return {
            id: l.id,
            athlete_id: l.athlete_id != null ? Number(l.athlete_id) : null,
            bib_number: l.bib_number != null ? Number(l.bib_number) : null,
            lap_number: l.lap_number != null ? Number(l.lap_number) : null,
            timestamp: l.timestamp || null,
            raw_time: l.raw_time || null,
            corrected_time: l.corrected_time || null,
            source: l.source || null,
            penalty_seconds: l.penalty_seconds || 0,
            manual_entry: Boolean(l.manual_entry),
            pending: Boolean(l.pending),
            removed: Boolean(l.removed),
            edited: Boolean(l.edited),
            original_raw_time: l.original_raw_time || undefined,
            original_corrected_time: l.original_corrected_time || undefined,
            edit_reason: l.edit_reason || undefined
        };
    });

    return {
        nextCategoryId: maxCatId + 1,
        nextSubcategoryId: Math.max(maxSubId, maxCatId) + 1,
        nextAthleteId: maxAthleteId + 1,
        nextLapId: maxLapId + 1,
        categories: mainCategories,
        athletes,
        laps
    };
}

/**
 * Save complete race data into SQLite inside a single atomic transaction.
 */
export function saveRaceData(raceName, data) {
    if (!raceName || !data) return;
    const db = getDb();

    let raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    if (!raceRow) {
        saveRaceConfig(raceName, { name: raceName });
        raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    }
    const raceId = raceRow.id;
    const now = new Date().toISOString();

    runInTransaction((txDb) => {
        // 1. Synchronize Categories & Subcategories
        txDb.prepare('DELETE FROM categories WHERE race_id = ?;').run(raceId);

        const insCat = txDb.prepare(`
            INSERT INTO categories (
                id, race_id, name, parent_id, color, notes, laps, number_of_laps,
                lap_distance_km, first_lap_different, first_lap_distance_km, total_distance_km,
                distance_km, start_time, start_interval, is_time_trial, is_unknown, sort_order,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `);

        if (Array.isArray(data.categories)) {
            let maxCatId = 0;
            const assignedIds = new Set();
            data.categories.forEach(c => {
                const cid = Number(c.id);
                if (!isNaN(cid) && cid > maxCatId) maxCatId = cid;
                if (Array.isArray(c.subcategories)) {
                    c.subcategories.forEach(s => {
                        const sid = Number(s.id);
                        if (!isNaN(sid) && sid > maxCatId) maxCatId = sid;
                    });
                }
            });

            data.categories.forEach((cat, idx) => {
                let catId = Number(cat.id);
                if (!catId || assignedIds.has(catId)) {
                    catId = ++maxCatId;
                    cat.id = catId;
                }
                assignedIds.add(catId);

                const numLaps = cat.number_of_laps != null ? Number(cat.number_of_laps) : (cat.laps != null ? Number(cat.laps) : null);
                const lapsVal = cat.laps != null ? Number(cat.laps) : numLaps;
                const lapDist = cat.lap_distance_km != null ? Number(cat.lap_distance_km) : null;
                const totDist = cat.total_distance_km != null ? Number(cat.total_distance_km) : null;
                const firstDiff = cat.first_lap_different ? 1 : 0;
                const firstDist = cat.first_lap_distance_km != null ? Number(cat.first_lap_distance_km) : null;
                const sortOrder = cat.sort_order != null ? Number(cat.sort_order) : idx;

                insCat.run(
                    catId,
                    raceId,
                    cat.name || 'Genel',
                    null,
                    cat.color || null,
                    cat.notes || '',
                    lapsVal,
                    numLaps,
                    lapDist,
                    firstDiff,
                    firstDist,
                    totDist,
                    lapDist != null ? lapDist : totDist,
                    cat.start_time || null,
                    cat.start_interval != null ? Number(cat.start_interval) : 0,
                    cat.is_time_trial ? 1 : 0,
                    cat.is_unknown ? 1 : 0,
                    sortOrder,
                    now,
                    now
                );

                if (Array.isArray(cat.subcategories)) {
                    cat.subcategories.forEach((sub, sIdx) => {
                        let subId = Number(sub.id);
                        if (!subId || assignedIds.has(subId)) {
                            const oldSubId = sub.id;
                            subId = ++maxCatId;
                            sub.id = subId;
                            if (Array.isArray(data.athletes)) {
                                data.athletes.forEach(a => {
                                    if (a.subcategory_id === oldSubId) {
                                        a.subcategory_id = subId;
                                    }
                                });
                            }
                        }
                        assignedIds.add(subId);

                        const subNumLaps = sub.number_of_laps != null ? Number(sub.number_of_laps) : (sub.laps != null ? Number(sub.laps) : null);
                        const subLapsVal = sub.laps != null ? Number(sub.laps) : subNumLaps;
                        const subLapDist = sub.lap_distance_km != null ? Number(sub.lap_distance_km) : null;
                        const subTotDist = sub.total_distance_km != null ? Number(sub.total_distance_km) : null;
                        const subFirstDiff = sub.first_lap_different ? 1 : 0;
                        const subFirstDist = sub.first_lap_distance_km != null ? Number(sub.first_lap_distance_km) : null;
                        const subSortOrder = sub.sort_order != null ? Number(sub.sort_order) : sIdx;

                        insCat.run(
                            subId,
                            raceId,
                            sub.name || 'Alt Kategori',
                            catId,
                            sub.color || null,
                            sub.notes || '',
                            subLapsVal,
                            subNumLaps,
                            subLapDist,
                            subFirstDiff,
                            subFirstDist,
                            subTotDist,
                            subLapDist != null ? subLapDist : subTotDist,
                            sub.start_time || null,
                            sub.start_interval != null ? Number(sub.start_interval) : 0,
                            sub.is_time_trial ? 1 : 0,
                            sub.is_unknown ? 1 : 0,
                            subSortOrder,
                            now,
                            now
                        );
                    });
                }
            });
        }

        // 2. Synchronize Athletes
        txDb.prepare('DELETE FROM athletes WHERE race_id = ?;').run(raceId);

        const insAthlete = txDb.prepare(`
            INSERT INTO athletes (
                id, race_id, bib_number, first_name, last_name, gender, license_number,
                team, birth_year, chip_number, chip_id, category_id, subcategory_id,
                athlete_start_time, print_start_time, saat, status, notes,
                is_unknown, otl_timestamp, original_status, original_data,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `);

        if (Array.isArray(data.athletes)) {
            data.athletes.forEach(a => {
                let origDataStr = null;
                if (a.original_data) {
                    try {
                        origDataStr = typeof a.original_data === 'string' ? a.original_data : JSON.stringify(a.original_data);
                    } catch (e) {
                        origDataStr = null;
                    }
                }
                insAthlete.run(
                    a.id,
                    raceId,
                    a.bib_number != null ? Number(a.bib_number) : null,
                    a.first_name || 'Bilinmeyen',
                    a.last_name || '',
                    a.gender || null,
                    a.license_number || null,
                    a.team || null,
                    a.birth_year != null ? Number(a.birth_year) : null,
                    a.chip_number || '-',
                    a.chip_id || '-',
                    a.category_id != null ? Number(a.category_id) : null,
                    a.subcategory_id != null ? Number(a.subcategory_id) : null,
                    a.athlete_start_time || null,
                    a.print_start_time || null,
                    a.saat || null,
                    a.status || 'registered',
                    a.notes || null,
                    a.is_unknown ? 1 : 0,
                    a.otl_timestamp != null ? Number(a.otl_timestamp) : null,
                    a.original_status || null,
                    origDataStr,
                    now,
                    now
                );
            });
        }

        // 3. Synchronize Laps
        txDb.prepare('DELETE FROM laps WHERE race_id = ?;').run(raceId);

        const insLap = txDb.prepare(`
            INSERT INTO laps (
                id, race_id, athlete_id, bib_number, lap_number, timestamp,
                raw_time, corrected_time, source, penalty_seconds, manual_entry,
                pending, removed, edited, original_raw_time, original_corrected_time, edit_reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `);

        if (Array.isArray(data.laps)) {
            data.laps.forEach(l => {
                insLap.run(
                    l.id,
                    raceId,
                    l.athlete_id != null ? Number(l.athlete_id) : null,
                    l.bib_number != null ? Number(l.bib_number) : null,
                    l.lap_number != null ? Number(l.lap_number) : null,
                    l.timestamp || null,
                    l.raw_time || null,
                    l.corrected_time || null,
                    l.source || null,
                    l.penalty_seconds || 0,
                    l.manual_entry ? 1 : 0,
                    l.pending ? 1 : 0,
                    l.removed ? 1 : 0,
                    l.edited ? 1 : 0,
                    l.original_raw_time || null,
                    l.original_corrected_time || null,
                    l.edit_reason || null
                );
            });
        }
    });
}

/**
 * Load stopwatch / clock state from SQLite.
 */
export function loadClockState(raceName) {
    if (!raceName) return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };
    const db = getDb();
    const raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    if (!raceRow) return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };

    const clockRow = db.prepare('SELECT * FROM clock_states WHERE race_id = ?;').get(raceRow.id);
    if (!clockRow) return { running: false, start_timestamp: null, frozen_elapsed_seconds: 0.0 };

    return {
        running: Boolean(clockRow.running),
        start_timestamp: clockRow.start_timestamp || null,
        frozen_elapsed_seconds: clockRow.frozen_elapsed_seconds || 0.0
    };
}

/**
 * Save stopwatch / clock state into SQLite.
 */
export function saveClockState(raceName, state) {
    if (!raceName || !state) return;
    const db = getDb();
    let raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    if (!raceRow) {
        saveRaceConfig(raceName, { name: raceName });
        raceRow = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
    }

    const stmt = db.prepare(`
        INSERT INTO clock_states (race_id, running, start_timestamp, frozen_elapsed_seconds, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(race_id) DO UPDATE SET
            running = excluded.running,
            start_timestamp = excluded.start_timestamp,
            frozen_elapsed_seconds = excluded.frozen_elapsed_seconds,
            updated_at = excluded.updated_at;
    `);

    stmt.run(
        raceRow.id,
        state.running ? 1 : 0,
        state.start_timestamp || null,
        state.frozen_elapsed_seconds || 0.0,
        new Date().toISOString()
    );
}

/**
 * Delete a race and all associated categories, athletes, laps, clock state from SQLite.
 */
export function deleteRace(raceName) {
    if (!raceName) return;
    const db = getDb();
    const stmt = db.prepare('DELETE FROM races WHERE name = ?;');
    stmt.run(raceName);
}

/**
 * Rename a race in SQLite.
 */
export function renameRace(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return;
    const db = getDb();
    const stmt = db.prepare('UPDATE races SET name = ?, updated_at = ? WHERE name = ?;');
    stmt.run(newName, new Date().toISOString(), oldName);

    // Update recent projects list
    let recent = getRecentProjects();
    recent = recent.map(n => n === oldName ? newName : n);
    setAppSetting('recent_projects', recent);
}

/**
 * Get database overview stats.
 */
export function getDatabaseStats() {
    const db = getDb();
    const racesCount = db.prepare('SELECT COUNT(*) as c FROM races;').get().c;
    const categoriesCount = db.prepare('SELECT COUNT(*) as c FROM categories;').get().c;
    const athletesCount = db.prepare('SELECT COUNT(*) as c FROM athletes;').get().c;
    const lapsCount = db.prepare('SELECT COUNT(*) as c FROM laps;').get().c;
    return {
        database_path: DATABASE_PATH,
        races_count: racesCount,
        categories_count: categoriesCount,
        athletes_count: athletesCount,
        laps_count: lapsCount
    };
}

/**
 * Duplicate a race in SQLite.
 */
export function duplicateRace(sourceName, newName) {
    const config = loadRaceConfig(sourceName);
    if (!config) throw new Error(`Kaynak yarış bulunamadı: ${sourceName}`);
    const data = loadRaceData(sourceName);
    const clock = loadClockState(sourceName);

    config.name = newName;
    delete config.id;
    saveRaceConfig(newName, config);
    saveRaceData(newName, data);
    saveClockState(newName, clock);
    addRecentProject(newName);
}

/**
 * Auto-migrate existing projects, .umut files, or legacy JSON into SQLite.
 */
export function migrateExistingProjectsIfNeeded() {
    const db = getDb();
    const existingRacesCount = db.prepare('SELECT COUNT(*) as count FROM races;').get().count;

    // 1. Check if there are .umut packages in root (e.g., Deneme_Yarısı.umut)
    const rootFiles = fs.readdirSync(__dirname);
    rootFiles.filter(f => f.toLowerCase().endsWith('.umut')).forEach(umutFile => {
        try {
            const umutPath = path.join(__dirname, umutFile);
            const tempDir = path.join(INSTANCE_DIR, `temp_mig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            const { config, data, clock, manifest } = extractUmutPackage(umutPath, tempDir);
            const raceName = (config?.name || manifest?.race_name || path.basename(umutFile, '.umut')).trim();

            const exists = db.prepare('SELECT id FROM races WHERE name = ?;').get(raceName);
            if (!exists) {
                console.log(`[Migration] Importing .umut project into SQLite: ${raceName}`);
                saveRaceConfig(raceName, { ...config, name: raceName, active_file_path: umutFile });
                if (data) saveRaceData(raceName, data);
                if (clock) saveClockState(raceName, clock);
                addRecentProject(raceName);
            }
            if (fs.existsSync(tempDir)) fs.rmSync(tempDir, { recursive: true, force: true });
        } catch (e) {
            console.error(`[Migration] Error importing .umut file ${umutFile}:`, e);
        }
    });

    // 2. Check if there are directories in projects/
    if (fs.existsSync(PROJECTS_DIR)) {
        const projectDirs = fs.readdirSync(PROJECTS_DIR).filter(item => {
            try {
                return fs.statSync(path.join(PROJECTS_DIR, item)).isDirectory();
            } catch (e) { return false; }
        });

        projectDirs.forEach(dirName => {
            const exists = db.prepare('SELECT id FROM races WHERE name = ?;').get(dirName);
            if (!exists) {
                const dir = path.join(PROJECTS_DIR, dirName);
                const cfgFile = path.join(dir, 'config.json');
                const dataFile = path.join(dir, 'data.json');
                const clockFile = path.join(dir, 'clock.json');

                let cfg = { name: dirName };
                if (fs.existsSync(cfgFile)) {
                    try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf-8')); } catch (e) {}
                }
                let data = null;
                if (fs.existsSync(dataFile)) {
                    try { data = JSON.parse(fs.readFileSync(dataFile, 'utf-8')); } catch (e) {}
                }
                let clock = null;
                if (fs.existsSync(clockFile)) {
                    try { clock = JSON.parse(fs.readFileSync(clockFile, 'utf-8')); } catch (e) {}
                }

                console.log(`[Migration] Importing projects/ folder into SQLite: ${dirName}`);
                saveRaceConfig(dirName, cfg);
                if (data) saveRaceData(dirName, data);
                if (clock) saveClockState(dirName, clock);
                addRecentProject(dirName);
            }
        });
    }

    // 3. Migrate recent_projects.json into SQLite app_settings if present
    const recentFile = path.join(INSTANCE_DIR, 'recent_projects.json');
    if (fs.existsSync(recentFile)) {
        try {
            const recent = JSON.parse(fs.readFileSync(recentFile, 'utf-8'));
            if (Array.isArray(recent) && recent.length > 0) {
                const currentRecent = getRecentProjects();
                const merged = Array.from(new Set([...recent, ...currentRecent]));
                setAppSetting('recent_projects', merged);
            }
        } catch (e) {}
    }
}

/**
 * Excel Mapping Profiles CRUD
 */
function ensureMappingProfilesTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS excel_mapping_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            mapping_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    `);
}

export function listMappingProfiles() {
    const db = getDb();
    ensureMappingProfilesTable(db);
    try {
        const rows = db.prepare('SELECT id, name, mapping_json, created_at, updated_at FROM excel_mapping_profiles ORDER BY name ASC;').all();
        return rows.map(r => {
            let mapping = {};
            try { mapping = JSON.parse(r.mapping_json || '{}'); } catch (e) {}
            return {
                id: r.id,
                name: r.name,
                mapping,
                created_at: r.created_at,
                updated_at: r.updated_at
            };
        });
    } catch (e) {
        console.error('[Database] Error listing mapping profiles:', e);
        return [];
    }
}

export function saveMappingProfile(name, mapping) {
    if (!name || typeof name !== 'string' || !name.trim()) {
        throw new Error('Geçersiz profil adı');
    }
    const cleanName = name.trim();
    const mappingJson = JSON.stringify(mapping || {});
    const now = new Date().toISOString();
    const db = getDb();
    ensureMappingProfilesTable(db);
    const existing = db.prepare('SELECT id FROM excel_mapping_profiles WHERE name = ?;').get(cleanName);
    if (existing) {
        db.prepare('UPDATE excel_mapping_profiles SET mapping_json = ?, updated_at = ? WHERE id = ?;').run(mappingJson, now, existing.id);
        return { id: existing.id, name: cleanName, mapping, updated: true };
    } else {
        const res = db.prepare('INSERT INTO excel_mapping_profiles (name, mapping_json, created_at, updated_at) VALUES (?, ?, ?, ?);').run(cleanName, mappingJson, now, now);
        return { id: Number(res.lastInsertRowid), name: cleanName, mapping, created: true };
    }
}

export function deleteMappingProfile(name) {
    if (!name) return { success: false };
    const db = getDb();
    ensureMappingProfilesTable(db);
    db.prepare('DELETE FROM excel_mapping_profiles WHERE name = ?;').run(String(name).trim());
    return { success: true };
}

