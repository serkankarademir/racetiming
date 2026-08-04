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
     * Set explicit timezone (for testing or future user setting override).
     */
    static setTimeZone(tz) {
        this._timeZone = tz;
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
     * Helper to get "+HH:MM" or "-HH:MM" offset for a given timezone and date.
     */
    static getTimeZoneOffsetString(date = null, tz = null) {
        const d = date ? new Date(date) : this.now();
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
        const d = dateInput ? new Date(dateInput) : this.now();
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
        const d = dateInput ? new Date(dateInput) : this.now();
        const tz = this.getTimeZone();
        const dateStr = this.formatDateTimeStr(d);
        return `${dateStr} ${tz}`;
    }

    /**
     * Formats date to YYYY-MM-DD HH:mm:ss in local system timezone.
     */
    static formatDateTimeStr(dateInput = null) {
        const d = dateInput ? new Date(dateInput) : this.now();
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
        return `${getPart('year')}-${getPart('month')}-${getPart('day')} ${hour}:${getPart('minute')}:${getPart('second')}`;
    }

    /**
     * Formats date to YYYY-MM-DD in local system timezone.
     */
    static formatDateStr(dateInput = null) {
        const d = dateInput ? new Date(dateInput) : this.now();
        const tz = this.getTimeZone();
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type) => parts.find(p => p.type === type)?.value || '00';
        return `${getPart('year')}-${getPart('month')}-${getPart('day')}`;
    }

    /**
     * Formats date to HH:mm:ss in local system timezone.
     */
    static formatTimeStr(dateInput = null, includeSeconds = true) {
        const d = dateInput ? new Date(dateInput) : this.now();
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
        const ref = referenceDate ? new Date(referenceDate) : this.now();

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
            const dt = new Date(val);
            if (!isNaN(dt.getTime())) return dt.getTime();
        }
        return null;
    }
}
