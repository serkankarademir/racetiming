export class TimeService {
    static _timeZone = null;

    /**
     * Gets the system/operating system's local timezone automatically.
     * Respects process.env.TZ if set, otherwise uses Intl.DateTimeFormat().
     */
    static getTimeZone() {
        if (!this._timeZone) {
            try {
                this._timeZone = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
            } catch (e) {
                this._timeZone = 'UTC';
            }
        }
        return this._timeZone;
    }

    /**
     * Set explicit timezone (for testing or client request context).
     */
    static setTimeZone(tz) {
        if (tz && typeof tz === 'string') {
            try {
                // Verify valid timezone
                Intl.DateTimeFormat(undefined, { timeZone: tz });
                this._timeZone = tz;
            } catch (e) {
                // Invalid timezone string, retain existing
            }
        }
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

            if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
                const [d, m, y] = str.split('/');
                str = `${y}-${m}-${d}`;
            } else if (/^\d{2}\/\d{2}\/\d{4}\s/.test(str)) {
                const [d, m, y] = str.substring(0, 10).split('/');
                str = `${y}-${m}-${d}${str.substring(10)}`;
            }

            const parts = str.split(/\s+/);
            if (parts.length >= 3) {
                let dateStr = parts[0];
                if (dateStr.includes('/')) {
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
        const timeZone = tz || this.getTimeZone();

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
     * Example: 2026-08-04T14:32:15.123+03:00
     */
    static formatISO(dateInput = null) {
        const d = this.parseDateInput(dateInput);
        const tz = this.getTimeZone();
        
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            fractionalSecondDigits: 3,
            hour12: false
        });

        const offsetStr = this.getTimeZoneOffsetString(d, tz);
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
     * Example: "2026-08-04 14:32:15 Europe/Istanbul"
     */
    static formatLogTimestamp(dateInput = null) {
        const d = this.parseDateInput(dateInput);
        const tz = this.getTimeZone();
        const dateStr = this.formatDateTimeStr(d);
        return `${dateStr} ${tz}`;
    }

    /**
     * Formats any date input into dd/MM/yyyy format.
     * Example: "16/08/2026"
     */
    static formatDisplayDate(dateInput) {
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
        const tz = this.getTimeZone();
        const formatter = new Intl.DateTimeFormat('en-GB', {
            timeZone: tz,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric'
        });
        return formatter.format(d); // "16/08/2026"
    }

    /**
     * Formats date to dd/MM/yyyy HH:mm:ss in local system timezone.
     */
    static formatDateTimeStr(dateInput = null) {
        const d = this.parseDateInput(dateInput);
        const tz = this.getTimeZone();
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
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
     * Formats date to dd/MM/yyyy in local system timezone.
     */
    static formatDateStr(dateInput = null) {
        return this.formatDisplayDate(dateInput);
    }

    /**
     * Formats date to HH:mm:ss in local system timezone.
     */
    static formatTimeStr(dateInput = null, includeSeconds = true) {
        const d = this.parseDateInput(dateInput);
        const tz = this.getTimeZone();
        const opts = {
            timeZone: tz,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        };
        if (includeSeconds) opts.second = '2-digit';
        
        const formatter = new Intl.DateTimeFormat('en-GB', { ...opts });
        return formatter.format(d);
    }

    /**
     * Converts a custom start time string (e.g., "14:45:00" or "14:45") entered in local time zone
     * into a timezone-aware Date object for today in the local system time zone.
     */
    static getCustomStartTimestamp(customTimeString, referenceDate = null) {
        if (!customTimeString) return this.now();

        const tz = this.getTimeZone();
        const ref = referenceDate ? this.parseDateInput(referenceDate) : this.now();

        const parts = String(customTimeString).trim().split(':').map(Number);
        const h = parts[0] || 0;
        const m = parts[1] || 0;
        const s = parts[2] || 0;

        const dateParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour12: false
        }).formatToParts(ref);

        const getPart = (type) => dateParts.find(p => p.type === type)?.value || '01';
        const year = getPart('year');
        const month = getPart('month');
        const day = getPart('day');

        const pad = (n) => String(n).padStart(2, '0');
        const targetLocalStr = `${year}-${month}-${day}T${pad(h)}:${pad(m)}:${pad(s)}`;
        
        const offsetStr = this.getTimeZoneOffsetString(ref, tz);
        const isoWithOffset = `${targetLocalStr}${offsetStr}`;

        const startDt = new Date(isoWithOffset);
        if (isNaN(startDt.getTime())) {
            const dt = new Date(ref);
            dt.setHours(h, m, s, 0);
            return dt;
        }

        return startDt;
    }

    /**
     * Calculate Time Trial Net Time: Passage Time - Athlete Start Time
     * Both can be Date, ISO string, HH:MM:SS string, or epoch ms.
     */
    static calculateNetTimeSeconds(passageTime, athleteStartTime) {
        let pMs = this.toEpochMs(passageTime);
        let sMs = this.toEpochMs(athleteStartTime);

        if (pMs !== null && sMs !== null) {
            return Math.max(0.0, (pMs - sMs) / 1000.0);
        }
        return 0.0;
    }

    static toEpochMs(val) {
        if (!val) return null;
        if (val instanceof Date) return val.getTime();
        if (typeof val === 'number') return val;
        
        if (typeof val === 'string') {
            if (val.includes(':') && (val.length === 5 || val.length === 8)) {
                const parts = val.split(':').map(Number);
                const secs = (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
                return secs * 1000;
            }
            const dt = this.parseDateInput(val);
            if (!isNaN(dt.getTime())) return dt.getTime();
        }
        return null;
    }
}
