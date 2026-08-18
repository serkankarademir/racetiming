// report-filename.js - Centralized report filename generation
(function(global) {
    function getLocalTimestampCompact(dateObj) {
        const d = (dateObj instanceof Date) ? dateObj : (dateObj ? new Date(dateObj) : new Date());
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const hour = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        const sec = String(d.getSeconds()).padStart(2, '0');
        return `${year}${month}${day}${hour}${min}${sec}`;
    }

    function sanitizeReportCategory(name, fallback = '') {
        if (!name || typeof name !== 'string') return fallback;
        let s = name.trim();
        if (!s) return fallback;
        // Replace whitespace with underscore
        s = s.replace(/\s+/g, '_');
        // Remove illegal filesystem characters while preserving Turkish and unicode letters
        s = s.replace(/[\\/:\*\?"<>\|#%&{}\\<>+~'`$!=@\^;,]/g, '');
        // Replace multiple consecutive underscores
        s = s.replace(/_+/g, '_');
        // Trim leading and trailing underscores
        s = s.replace(/^_+|_+$/g, '');
        return s || fallback;
    }

    function generateReportFilename(type, categoryName, format = 'pdf', timestampOrDate = null) {
        const lowerType = (type || '').toLowerCase();
        let prefix = 'Results';
        let fallbackCategory = 'Genel_Siralama';
        if (lowerType.startsWith('podium') || lowerType.startsWith('podyum')) {
            prefix = 'Podium';
            fallbackCategory = 'Tum_Kategoriler';
        } else if (lowerType.startsWith('start') || lowerType.startsWith('sporcu')) {
            prefix = 'StartList';
            fallbackCategory = 'Tum_Sporcular';
        }

        let catSegment = '';
        if (categoryName && typeof categoryName === 'string') {
            const trimmed = categoryName.trim();
            const lower = trimmed.toLowerCase();
            if (!trimmed || lower === 'all' || lower === 'overall' || lower === 'genel' || lower === 'genel sıralama' || lower === 'genel siralama' || lower === 'tüm kategoriler' || lower === 'tum kategoriler' || lower === 'tüm sporcular' || lower === 'tum sporcular') {
                catSegment = fallbackCategory;
            } else {
                catSegment = sanitizeReportCategory(trimmed, fallbackCategory);
            }
        } else {
            catSegment = fallbackCategory;
        }

        let timestamp = '';
        if (typeof timestampOrDate === 'string' && /^\d{14}$/.test(timestampOrDate)) {
            timestamp = timestampOrDate;
        } else if (timestampOrDate instanceof Date) {
            timestamp = getLocalTimestampCompact(timestampOrDate);
        } else {
            timestamp = getLocalTimestampCompact(new Date());
        }

        const cleanExt = (format || 'pdf').toLowerCase().replace(/^\.+/, '');
        return `${prefix}_${catSegment}_${timestamp}.${cleanExt}`;
    }

    global.getLocalTimestampCompact = getLocalTimestampCompact;
    global.sanitizeReportCategory = sanitizeReportCategory;
    global.generateReportFilename = generateReportFilename;
})(typeof window !== 'undefined' ? window : this);
