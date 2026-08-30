export class TimeService {
    /**
     * Validates an IANA timezone string. Returns the timezone string if valid, or null.
     */
    static validateTimeZone(tz) {
        if (!tz || typeof tz !== 'string') return null;
        try {
            Intl.DateTimeFormat(undefined, { timeZone: tz });
            return tz;
        } catch (e) {
            return null;
        }
    }

    /**
     * Resolves a timezone safely. Prefers explicit valid timezone parameter,
     * then process.env.TZ, then system default, or 'UTC'.
     */
    static getTimeZone(explicitTz = null) {
        const valid = this.validateTimeZone(explicitTz);
        if (valid) return valid;
        
        try {
            return process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        } catch (e) {
            return 'UTC';
        }
    }

    /**
     * Kept for backward compatibility.
     */
    static setTimeZone(tz) {
        // Request-safe architecture avoids mutating global state
    }

    /**
     * Returns a JS Date representing the current moment.
     * Centralized replacement for new Date().
     */
    static now() {
        return new Date();
    }

    /**
     * Returns current timestamp in milliseconds.
     */
    static nowMs() {
        return Date.now();
    }

    /**
     * Parses various date inputs safely into a JS Date.
     */
    static parseDateInput(dateInput) {
        if (!dateInput) return this.now();
        if (dateInput instanceof Date) return dateInput;
        if (typeof dateInput === 'number') return new Date(dateInput);

        if (typeof dateInput === 'string') {
            let str = dateInput.trim();
            if (!str) return this.now();

            if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
                const [d, m, y] = str.split('.');
                str = `${y}-${m}-${d}`;
            } else if (/^\d{2}\.\d{2}\.\d{4}\s/.test(str)) {
                const [d, m, y] = str.substring(0, 10).split('.');
                str = `${y}-${m}-${d}${str.substring(10)}`;
            } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
                const [d, m, y] = str.split('/');
                str = `${y}-${m}-${d}`;
            } else if (/^\d{2}\/\d{2}\/\d{4}\s/.test(str)) {
                const [d, m, y] = str.substring(0, 10).split('/');
                str = `${y}-${m}-${d}${str.substring(10)}`;
            }

            const parts = str.split(/\s+/);
            if (parts.length >= 3) {
                let dateStr = parts[0];
                if (dateStr.includes('.')) {
                    const [d, m, y] = dateStr.split('.');
                    if (y && m && d) dateStr = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
                } else if (dateStr.includes('/')) {
                    const [d, m, y] = dateStr.split('/');
                    if (y && m && d) dateStr = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
                }
                const timeStr = parts[1];
                const tzName = parts[2];

                if (tzName === 'UTC' || tzName === 'GMT' || tzName === 'Z') {
                    const dt = new Date(`${dateStr}T${timeStr}Z`);
                    if (!isNaN(dt.getTime())) return dt;
                } else if (tzName.includes('/')) {
                    try {
                        const [y, m, d] = dateStr.split('-').map(Number);
                        const [h, min, sec] = timeStr.split(':').map(Number);
                        const testDt = new Date(Date.UTC(y, m - 1, d, h, min, sec || 0));
                        const formatter = new Intl.DateTimeFormat('en-US', {
                            timeZone: tzName,
                            timeZoneName: 'longOffset',
                            hour12: false
                        });
                        const tzPart = formatter.formatToParts(testDt).find(p => p.type === 'timeZoneName')?.value;
                        let offsetStr = 'Z';
                        if (tzPart && tzPart !== 'GMT' && tzPart !== 'UTC') {
                            const match = tzPart.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
                            if (match) {
                                const sign = match[1][0];
                                const hours = Math.abs(parseInt(match[1], 10)).toString().padStart(2, '0');
                                const mins = (match[2] || '00').padStart(2, '0');
                                offsetStr = `${sign}${hours}:${mins}`;
                            }
                        }
                        const isoStr = `${dateStr}T${timeStr}${offsetStr}`;
                        const dt = new Date(isoStr);
                        if (!isNaN(dt.getTime())) return dt;
                    } catch (e) {}
                }
            } else if (parts.length === 2 && parts[0].includes('-') && parts[1].includes(':')) {
                const isoStr = `${parts[0]}T${parts[1]}`;
                const dt = new Date(isoStr);
                if (!isNaN(dt.getTime())) return dt;
            }

            const directDt = new Date(str);
            if (!isNaN(directDt.getTime())) return directDt;
        }

        return this.now();
    }

    /**
     * Helper to get "+HH:MM" or "-HH:MM" offset for a given timezone and date.
     */
    static getTimeZoneOffsetString(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);

        try {
            const tzFormatter = new Intl.DateTimeFormat('en-US', {
                timeZone: timeZone,
                timeZoneName: 'longOffset',
                hour12: false
            });
            const parts = tzFormatter.formatToParts(d);
            const tzNamePart = parts.find(p => p.type === 'timeZoneName')?.value;
            
            if (tzNamePart) {
                if (tzNamePart === 'GMT' || tzNamePart === 'UTC') return 'Z';
                const match = tzNamePart.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
                if (match) {
                    const sign = match[1][0];
                    const hours = Math.abs(parseInt(match[1], 10)).toString().padStart(2, '0');
                    const mins = (match[2] || '00').padStart(2, '0');
                    return `${sign}${hours}:${mins}`;
                }
            }
        } catch (e) {}

        const localDateStr = d.toLocaleString('en-US', { timeZone: timeZone });
        const utcDateStr = d.toLocaleString('en-US', { timeZone: 'UTC' });
        const diffMs = new Date(localDateStr).getTime() - new Date(utcDateStr).getTime();
        const diffMins = Math.round(diffMs / (60 * 1000));
        
        if (diffMins === 0) return 'Z';
        const sign = diffMins > 0 ? '+' : '-';
        const absMins = Math.abs(diffMins);
        const h = Math.floor(absMins / 60).toString().padStart(2, '0');
        const m = (absMins % 60).toString().padStart(2, '0');
        return `${sign}${h}:${m}`;
    }

    /**
     * Returns timezone-aware ISO string with offset for a given date (or now).
     */
    static formatISO(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            fractionalSecondDigits: 3,
            hour12: false
        });

        const offsetStr = this.getTimeZoneOffsetString(d, timeZone);
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        
        const year = getPart('year');
        const month = getPart('month');
        const day = getPart('day');
        let hour = getPart('hour');
        if (hour === '24') hour = '00';
        const minute = getPart('minute');
        const second = getPart('second');
        const frac = getPart('fractionalSecond');

        return `${year}-${month}-${day}T${hour}:${minute}:${second}.${frac}${offsetStr}`;
    }

    /**
     * Formats date to local YYYY-MM-DD HH:mm:ss TimeZone format for log entries.
     */
    static formatLogTimestamp(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const dateStr = this.formatDateTimeStr(d, timeZone);
        return `${dateStr} ${timeZone}`;
    }

    /**
     * Formats any date input into dd/MM/yyyy format.
     */
    static formatDisplayDate(dateInput, tz = null) {
        if (!dateInput || dateInput === '-') return '-';
        if (typeof dateInput === 'string') {
            const str = dateInput.trim();
            if (str === '-' || !str) return '-';
            if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
                const [y, m, d] = str.substring(0, 10).split('-');
                return `${d}/${m}/${y}`;
            }
            if (/^\d{4}\.\d{2}\.\d{2}/.test(str)) {
                const [y, m, d] = str.substring(0, 10).split('.');
                return `${d}/${m}/${y}`;
            }
            if (/^\d{2}\.\d{2}\.\d{4}/.test(str)) {
                const [d, m, y] = str.substring(0, 10).split('.');
                return `${d}/${m}/${y}`;
            }
            if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
                return str.substring(0, 10);
            }
        }
        const d = this.parseDateInput(dateInput);
        if (isNaN(d.getTime())) return String(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-GB', {
            timeZone: timeZone,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        return formatter.format(d);
    }

    /**
     * Formats date to dd/MM/yyyy HH:mm:ss in local system timezone.
     */
    static formatDateTimeStr(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        let hour = getPart('hour');
        if (hour === '24') hour = '00';
        return `${getPart('day')}/${getPart('month')}/${getPart('year')} ${hour}:${getPart('minute')}:${getPart('second')}`;
    }

    /**
     * Formats date to dd.MM.yyyy HH:mm:ss in local system timezone.
     */
    static formatDateTimeDotStr(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        let hour = getPart('hour');
        if (hour === '24') hour = '00';
        return `${getPart('day')}.${getPart('month')}.${getPart('year')} ${hour}:${getPart('minute')}:${getPart('second')}`;
    }

    /**
     * Formats date to dd.MM.yyyy in local system timezone.
     */
    static formatDateDotStr(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        return `${getPart('day')}.${getPart('month')}.${getPart('year')}`;
    }

    /**
     * Formats date to dd/MM/yyyy in local system timezone.
     */
    static formatDateStr(dateInput = null, tz = null) {
        return this.formatDisplayDate(dateInput, tz);
    }

    /**
     * Formats date to HH:mm:ss in local system timezone.
     */
    static formatTimeStr(dateInput = null, includeSeconds = true, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const opts = {
            timeZone: timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        };
        if (includeSeconds) opts.second = '2-digit';
        
        const formatter = new Intl.DateTimeFormat('en-GB', { ...opts });
        return formatter.format(d);
    }

    /**
     * Formats date to HH:mm:ss.SSS in local system timezone.
     */
    static formatTimeWithMs(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            fractionalSecondDigits: 3,
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        let hour = getPart('hour');
        if (hour === '24') hour = '00';
        const minute = getPart('minute');
        const second = getPart('second');
        const frac = getPart('fractionalSecond') || '000';
        return `${hour}:${minute}:${second}.${frac}`;
    }

    /**
     * Parses a date string into components (year, month, day) and validates that it represents a real calendar date.
     * Supports YYYY-MM-DD, DD.MM.YYYY, DD/MM/YYYY.
     * Returns null if invalid (e.g. 31.02.2026).
     */
    static parseDateParts(dateStr) {
        if (!dateStr || typeof dateStr !== 'string') return null;
        const str = dateStr.trim();
        let year, month, day;

        if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
            const parts = str.substring(0, 10).split('-');
            year = parseInt(parts[0], 10);
            month = parseInt(parts[1], 10);
            day = parseInt(parts[2], 10);
        } else if (/^\d{1,2}\.\d{1,2}\.\d{4}/.test(str)) {
            const parts = str.substring(0, 10).split('.');
            day = parseInt(parts[0], 10);
            month = parseInt(parts[1], 10);
            year = parseInt(parts[2], 10);
        } else if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(str)) {
            const parts = str.substring(0, 10).split('/');
            day = parseInt(parts[0], 10);
            month = parseInt(parts[1], 10);
            year = parseInt(parts[2], 10);
        } else {
            return null;
        }

        if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
        if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;

        const testDate = new Date(year, month - 1, day);
        if (testDate.getFullYear() !== year || testDate.getMonth() !== month - 1 || testDate.getDate() !== day) {
            return null;
        }

        const pad = (n, len = 2) => String(n).padStart(len, '0');
        return {
            year,
            month,
            day,
            isoDate: `${year}-${pad(month)}-${pad(day)}`,
            displayDate: `${pad(day)}.${pad(month)}.${year}`
        };
    }

    /**
     * Parses a time string (HH:MM:SS or HH:MM:SS.mmm or HH:MM) into components.
     * Returns null if invalid (e.g. 25:00:00 or 12:65:00).
     */
    static parseTimeParts(timeStr) {
        if (!timeStr || typeof timeStr !== 'string') return null;
        const str = timeStr.trim();
        const parts = str.split(':');
        if (parts.length < 2 || parts.length > 3) return null;

        const h = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        let s = 0;
        let ms = 0;

        if (isNaN(h) || h < 0 || h > 23) return null;
        if (isNaN(m) || m < 0 || m > 59) return null;

        if (parts[2]) {
            if (parts[2].includes('.')) {
                const [sPart, msPart] = parts[2].split('.');
                s = parseInt(sPart, 10);
                ms = parseInt(msPart.padEnd(3, '0').substring(0, 3), 10);
                if (isNaN(ms) || ms < 0 || ms > 999) return null;
            } else {
                s = parseInt(parts[2], 10);
            }
            if (isNaN(s) || s < 0 || s > 59) return null;
        }

        const pad = (n, len = 2) => String(n).padStart(len, '0');
        return {
            hour: h,
            minute: m,
            second: s,
            ms: ms,
            formattedTime: `${pad(h)}:${pad(m)}:${pad(s)}${ms > 0 ? '.' + pad(ms, 3) : ''}`
        };
    }

    /**
     * Converts a custom start time and date string (e.g., time: "14:45:00", date: "2026-08-30")
     * entered in local time zone into a timezone-aware Date object.
     */
    static getCustomStartTimestamp(customTimeString, customDate = null, tz = null) {
        if (!customTimeString && !customDate) return this.now();

        const timeZone = this.getTimeZone(tz);
        let year = null, month = null, day = null;

        if (customDate) {
            if (typeof customDate === 'string') {
                const parsed = this.parseDateParts(customDate);
                if (parsed) {
                    year = parsed.year;
                    month = parsed.month;
                    day = parsed.day;
                }
            } else if (customDate instanceof Date && !isNaN(customDate.getTime())) {
                const dateParts = new Intl.DateTimeFormat('en-CA', {
                    timeZone: timeZone,
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour12: false
                }).formatToParts(customDate);
                const getPart = (type) => dateParts.find(p => p.type === type)?.value || '01';
                year = parseInt(getPart('year'), 10);
                month = parseInt(getPart('month'), 10);
                day = parseInt(getPart('day'), 10);
            }
        }

        if (!year || !month || !day) {
            const nowDt = this.now();
            const dateParts = new Intl.DateTimeFormat('en-CA', {
                timeZone: timeZone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour12: false
            }).formatToParts(nowDt);
            const getPart = (type) => dateParts.find(p => p.type === type)?.value || '01';
            year = parseInt(getPart('year'), 10);
            month = parseInt(getPart('month'), 10);
            day = parseInt(getPart('day'), 10);
        }

        const timeStr = String(customTimeString || '00:00:00').trim();
        const timeParsed = this.parseTimeParts(timeStr);
        const h = timeParsed ? timeParsed.hour : 0;
        const m = timeParsed ? timeParsed.minute : 0;
        const s = timeParsed ? timeParsed.second : 0;
        const ms = timeParsed ? timeParsed.ms : 0;

        const pad = (n, len = 2) => String(n).padStart(len, '0');
        const targetLocalStr = `${year}-${pad(month)}-${pad(day)}T${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
        
        const approxUtc = new Date(Date.UTC(year, month - 1, day, h, m, s, ms));
        const offsetStr = this.getTimeZoneOffsetString(approxUtc, timeZone);
        const isoWithOffset = `${targetLocalStr}${offsetStr}`;

        const startDt = new Date(isoWithOffset);
        if (isNaN(startDt.getTime())) {
            const dt = new Date(year, month - 1, day, h, m, s, ms);
            return dt;
        }

        return startDt;
    }

    /**
     * Calculate Time Trial Net Time: Passage Time - Athlete Start Time
     * Both can be Date, ISO string, HH:MM:SS.mmm string, or epoch ms.
     * Returns net seconds (>= 0), or -1 if passage time is before athlete start time.
     */
    static calculateNetTimeSeconds(passageTime, athleteStartTime, tz = null) {
        let pMs = this.toEpochMs(passageTime, tz);
        let sMs = this.toEpochMs(athleteStartTime, tz);

        if (pMs !== null && sMs !== null) {
            if (pMs < sMs) {
                return -1.0; // Invalid negative time (passage before athlete start)
            }
            return (pMs - sMs) / 1000.0;
        }
        return 0.0;
    }

    static toEpochMs(val, tz = null) {
        if (!val) return null;
        if (val instanceof Date) return val.getTime();
        if (typeof val === 'number') return val;
        
        if (typeof val === 'string') {
            const s = val.trim();
            if (!s || s === '-') return null;

            // Check if it's an ISO date or formatted date (e.g. 2026-08-19T... or 2026-08-19...)
            if (s.includes('T') || (s.includes('-') && s.length >= 10)) {
                const dt = this.parseDateInput(s);
                if (!isNaN(dt.getTime())) return dt.getTime();
            }

            if (s.includes("'") || s.includes('"') || s.includes('h')) {
                let hours = 0, minutes = 0, seconds = 0, ms = 0;
                let str = s;
                if (str.includes('h')) {
                    const parts = str.split('h');
                    hours = parseFloat(parts[0]) || 0;
                    str = parts[1] || '';
                }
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
                return Math.round((hours * 3600 + minutes * 60 + seconds + ms) * 1000);
            }

            if (s.includes(':')) {
                const parts = s.split(':');
                const h = parseFloat(parts[0]) || 0;
                const m = parseFloat(parts[1]) || 0;
                const sec = parts[2] ? (parseFloat(parts[2]) || 0) : 0;
                return Math.round((h * 3600 + m * 60 + sec) * 1000);
            }

            const dt = this.parseDateInput(s);
            if (!isNaN(dt.getTime())) return dt.getTime();
        }
        return null;
    }

    /**
     * Formats date to YYYYMMDDHHMMSS in given timezone (or system local time).
     */
    static formatCompactTimestamp(dateInput = null, tz = null) {
        const d = this.parseDateInput(dateInput);
        const timeZone = this.getTimeZone(tz);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        let hour = getPart('hour');
        if (hour === '24') hour = '00';
        return `${getPart('year')}${getPart('month')}${getPart('day')}${hour}${getPart('minute')}${getPart('second')}`;
    }

    /**
     * Sanitize category name for filesystem use without corrupting Turkish characters.
     */
    static sanitizeReportCategory(name, fallback = '') {
        if (!name || typeof name !== 'string') return fallback;
        let s = name.trim();
        if (!s) return fallback;
        // Replace whitespace with underscore
        s = s.replace(/\s+/g, '_');
        // Remove illegal filesystem characters
        s = s.replace(/[\\/:\*\?"<>\|#%&{}\\<>+~'`$!=@\^;,]/g, '');
        // Replace multiple consecutive underscores
        s = s.replace(/_+/g, '_');
        // Trim leading and trailing underscores
        s = s.replace(/^_+|_+$/g, '');
        return s || fallback;
    }

    /**
     * Centralized report filename generation
     */
    static generateReportFilename(type, categoryName, format = 'pdf', timestampOrDate = null, tz = null) {
        const lowerType = (type || '').toLowerCase();
        let prefix = 'Results';
        let fallbackCategory = 'Genel_Siralama';
        if (lowerType.startsWith('podium') || lowerType.startsWith('podyum')) {
            prefix = 'Podium';
            fallbackCategory = 'Tum_Kategoriler';
        } else if (lowerType.startsWith('start') || lowerType.startsWith('sporcu')) {
            prefix = 'StartList';
            fallbackCategory = 'Tum_Sporcular';
        } else if (lowerType.startsWith('kayit') || lowerType.startsWith('log')) {
            prefix = 'Kayit_Defteri';
            fallbackCategory = 'Tum_Sporcular';
        }

        let catSegment = '';
        if (categoryName && typeof categoryName === 'string') {
            const trimmed = categoryName.trim();
            const lower = trimmed.toLowerCase();
            if (!trimmed || lower === 'all' || lower === 'overall' || lower === 'genel' || lower === 'genel sıralama' || lower === 'genel siralama' || lower === 'tüm kategoriler' || lower === 'tum kategoriler' || lower === 'tüm sporcular' || lower === 'tum sporcular') {
                catSegment = fallbackCategory;
            } else {
                catSegment = this.sanitizeReportCategory(trimmed, fallbackCategory);
            }
        } else {
            catSegment = fallbackCategory;
        }

        let timestamp = '';
        if (typeof timestampOrDate === 'string' && /^\d{14}$/.test(timestampOrDate)) {
            timestamp = timestampOrDate;
        } else {
            timestamp = this.formatCompactTimestamp(timestampOrDate, tz);
        }

        const cleanExt = (format || 'pdf').toLowerCase().replace(/^\.+/, '');
        return `${prefix}_${catSegment}_${timestamp}.${cleanExt}`;
    }

    /**
     * Authoritative average speed calculation in km/h.
     * Speed = distance (km) / time (hours).
     * Returns a float with 2 decimal places (or null if distance or time is missing/invalid/<=0).
     */
    static calculateAverageSpeedKmh(distanceKm, validTimeSeconds) {
        const dist = (typeof distanceKm === 'number') ? distanceKm : parseFloat(distanceKm);
        const timeSecs = (typeof validTimeSeconds === 'number') ? validTimeSeconds : parseFloat(validTimeSeconds);
        if (!dist || isNaN(dist) || dist <= 0) return null;
        if (!timeSecs || isNaN(timeSecs) || timeSecs <= 0) return null;
        const speed = dist / (timeSecs / 3600);
        if (!isFinite(speed) || isNaN(speed) || speed <= 0) return null;
        return parseFloat(speed.toFixed(2));
    }

    /**
     * Authoritative average speed display string (e.g., "25.00 km/h" or "25.00" or "-").
     */
    static formatAverageSpeed(distanceKm, validTimeSeconds, withUnit = true) {
        const kmh = this.calculateAverageSpeedKmh(distanceKm, validTimeSeconds);
        if (kmh === null) return '-';
        return withUnit ? `${kmh.toFixed(2)} km/h` : kmh.toFixed(2);
    }

    /**
     * Authoritative distance formatter for display and reports (e.g., "30 km", "13.5 km", "-").
     */
    static formatDistanceKm(distKm) {
        if (distKm == null || isNaN(distKm) || distKm <= 0) return '-';
        const num = Number(distKm);
        if (Number.isInteger(num)) return `${num} km`;
        const fixed = num.toFixed(2);
        return `${fixed.replace(/\.?0+$/, '')} km`;
    }

    /**
     * Authoritative athlete completed distance calculation in kilometers.
     * Handles:
     * 1. Lap-based races:
     *    - Actual completed laps only (incomplete-lap athletes use only completed laps)
     *    - First lap different (first_lap_distance_km + (laps - 1) * lap_distance_km)
     *    - Standard lap distance (laps * lap_distance_km)
     *    - Total distance / num_laps fallback
     * 2. Non-lap / Single-pass races:
     *    - Configured total distance (subcategory -> category -> config)
     * 3. Subcategory overrides with category/config fallbacks
     */
    static calculateAthleteCompletedDistanceKm(category, subcategory, lapsCompleted, isLapRace, config = null) {
        const cat = category || {};
        const sub = subcategory || null;

        const getProp = (prop) => {
            if (sub && sub[prop] !== undefined && sub[prop] !== null && sub[prop] !== '') return sub[prop];
            if (cat && cat[prop] !== undefined && cat[prop] !== null && cat[prop] !== '') return cat[prop];
            return null;
        };

        const isLap = isLapRace !== false;

        let totalDist = 0;
        if (sub && sub.total_distance_km !== undefined && sub.total_distance_km !== null && parseFloat(sub.total_distance_km) > 0) {
            totalDist = parseFloat(sub.total_distance_km);
        } else if (sub && sub.distance_km !== undefined && sub.distance_km !== null && parseFloat(sub.distance_km) > 0) {
            totalDist = parseFloat(sub.distance_km);
        } else if (cat && cat.total_distance_km !== undefined && cat.total_distance_km !== null && parseFloat(cat.total_distance_km) > 0) {
            totalDist = parseFloat(cat.total_distance_km);
        } else if (cat && cat.distance_km !== undefined && cat.distance_km !== null && parseFloat(cat.distance_km) > 0) {
            totalDist = parseFloat(cat.distance_km);
        } else if (config && config.total_distance_km !== undefined && config.total_distance_km !== null && parseFloat(config.total_distance_km) > 0) {
            totalDist = parseFloat(config.total_distance_km);
        } else if (config && config.race_distance_km !== undefined && config.race_distance_km !== null && parseFloat(config.race_distance_km) > 0) {
            totalDist = parseFloat(config.race_distance_km);
        } else if (config && config.distance !== undefined && config.distance !== null && parseFloat(config.distance) > 0) {
            totalDist = parseFloat(config.distance);
        }

        if (!isLap) {
            // Single-pass / non-lap race: use configured total distance
            return totalDist > 0 ? parseFloat(totalDist.toFixed(2)) : 0;
        }

        // Lap-based race:
        const laps = typeof lapsCompleted === 'number' ? lapsCompleted : (parseInt(lapsCompleted, 10) || 0);
        if (laps <= 0) return 0;

        const firstLapDiff = Boolean(getProp('first_lap_different'));
        const firstLapDist = parseFloat(getProp('first_lap_distance_km') || 0);
        const lapDist = parseFloat(getProp('lap_distance_km') || 0);
        const numLaps = parseInt(getProp('number_of_laps') || getProp('laps') || 1, 10) || 1;

        if (firstLapDiff && firstLapDist > 0) {
            const normalLapDist = lapDist > 0 ? lapDist : (totalDist > firstLapDist && numLaps > 1 ? (totalDist - firstLapDist) / (numLaps - 1) : 0);
            const dist = firstLapDist + Math.max(0, laps - 1) * normalLapDist;
            return parseFloat(dist.toFixed(2));
        }

        if (lapDist > 0) {
            const dist = laps * lapDist;
            return parseFloat(dist.toFixed(2));
        }

        if (totalDist > 0 && numLaps > 0) {
            const dist = laps * (totalDist / numLaps);
            return parseFloat(dist.toFixed(2));
        }

        return 0;
    }

    /**
     * Authoritative calculation for category/leader distance and average speed (for report headers and results metadata).
     */
    static getLeaderSpeedAndDistance(leader, category, config, isLapRace) {
        let leaderDist = 0;
        if (leader && (leader.completed_distance_km > 0 || (leader.laps_completed && leader.laps_completed > 0))) {
            if (leader.completed_distance_km > 0) {
                leaderDist = leader.completed_distance_km;
            } else {
                leaderDist = this.calculateAthleteCompletedDistanceKm(category, null, leader.laps_completed, isLapRace, config);
            }
        } else {
            leaderDist = this.calculateAthleteCompletedDistanceKm(category, null, category?.number_of_laps || category?.laps || 1, isLapRace, config);
        }

        let leaderSpeedStr = '-';
        let leaderSpeedKmh = null;

        if (leader && leader.adjusted_seconds > 0 && leaderDist > 0) {
            leaderSpeedKmh = this.calculateAverageSpeedKmh(leaderDist, leader.adjusted_seconds);
            if (leaderSpeedKmh !== null) {
                leaderSpeedStr = `${leaderSpeedKmh.toFixed(2)} km/h`;
            }
        } else if (leader && leader.avg_speed_kmh != null && !isNaN(leader.avg_speed_kmh) && Number(leader.avg_speed_kmh) > 0) {
            leaderSpeedKmh = Number(leader.avg_speed_kmh);
            leaderSpeedStr = `${leaderSpeedKmh.toFixed(2)} km/h`;
        } else if (leader && leader.avg_speed_str && leader.avg_speed_str !== '-' && leader.avg_speed_str !== '—') {
            leaderSpeedStr = leader.avg_speed_str;
        }

        return {
            distanceKm: leaderDist,
            distanceStr: this.formatDistanceKm(leaderDist),
            avgSpeedKmh: leaderSpeedKmh,
            avgSpeedStr: leaderSpeedStr
        };
    }
}
