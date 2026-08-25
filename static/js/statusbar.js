// statusbar.js - Centralized Application State & UI Synchronization
// Provides a unified ApplicationState single source of truth across all pages.

function setIcon(elementId, iconName) {
    const el = document.getElementById(elementId);
    if (el && typeof ICONS !== 'undefined') el.innerHTML = ICONS[iconName] || '';
}

setIcon('sidebarBrandIcon', 'stopwatch');
setIcon('navIconTiming', 'stopwatch');
setIcon('navIconAthletes', 'people');
setIcon('navIconRaceManager', 'flag');
setIcon('navIconLog', 'list');
setIcon('navIconResults', 'trophy');
setIcon('topbarRaceIcon', 'flag');

// Always-running Live PC Computer Clock (Requirement 2)
function tickPcClock() {
    const el = document.getElementById('topbarPcClock');
    if (!el) return;
    try {
        const clientTZ = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
        let timeStr = '';
        if (clientTZ) {
            const now = new Date();
            timeStr = now.toLocaleTimeString('en-GB', { timeZone: clientTZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
        } else {
            const now = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        }
        el.textContent = timeStr;
    } catch (e) {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        el.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    }
}

tickPcClock();
if (!window._pcClockInterval) {
    window._pcClockInterval = setInterval(tickPcClock, 1000);
}

// Highlight the current page's sidebar link
(function highlightActiveNav() {
    const path = window.location.pathname;
    document.querySelectorAll('.sidebar-link').forEach((link) => {
        if (link.dataset.path === path || (path === '/' && link.dataset.path === '/dashboard')) {
            link.classList.add('active');
        }
    });
})();

window.clientTZ = (typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

const STATUS_BAR_TRANSLATIONS = {
    'Ready': 'Hazır',
    'Loading...': 'Yükleniyor...',
    'Saving...': 'Kaydediliyor...',
    'Saved': 'Kaydedildi',
    'Race Saved': 'Yarış Kaydedildi',
    'Race Loaded': 'Yarış Açıldı',
    'Creating Race...': 'Yarış Oluşturuluyor...',
    'Race Created': 'Yarış Oluşturuldu',
    'No Active Race': 'Aktif Yarış Yok',
    'Active Race': 'Aktif Yarış',
    'Stopwatch Running': 'Kronometre Çalışıyor',
    'Stopwatch Stopped': 'Kronometre Durduruldu',
    'Stopwatch Paused': 'Kronometre Duraklatıldı',
    'Waiting for Start': 'Start Bekleniyor',
    'Start Bekleniyor': 'Start Bekleniyor',
    'Race Started': 'Yarış Başlatıldı',
    'Race Finished': 'Yarış Tamamlandı',
    'Connected': 'Bağlandı',
    'Disconnected': 'Bağlantı Kesildi',
    'Online': 'Çevrimiçi',
    'Offline': 'Çevrimdışı',
    'Synchronizing...': 'Senkronize Ediliyor...',
    'Synchronization Complete': 'Senkronizasyon Tamamlandı',
    'Import Complete': 'İçe Aktarma Tamamlandı',
    'Export Complete': 'Dışa Aktarma Tamamlandı',
    'Total Athletes': 'Toplam Sporcu',
    'Categories': 'Kategori',
    'Selected Athlete': 'Seçili Sporcu',
    'Unknown Athlete': 'Bilinmeyen Sporcu',
    'Time Zone': 'Saat Dilimi'
};

function translateStatusText(text) {
    if (!text) return text;
    return STATUS_BAR_TRANSLATIONS[text] || text;
}

window.translateStatusText = translateStatusText;

// Centralized ApplicationState (Requirement 6 & 7)
const ApplicationState = {
    state: {
        activeRace: null,
        currentRaceName: 'Aktif Yarış Yok',
        stopwatchState: {
            statusText: 'Kronometre Durduruldu',
            running: false,
            paused: false,
            finished: false,
            elapsed_seconds: 0,
            elapsed_time: ''
        },
        raceRunning: false,
        raceStartTime: null,
        totalAthletes: 0,
        totalCategories: 0,
        timeZone: clientTZ
    },
    listeners: [],

    onChange(fn) {
        if (typeof fn === 'function') {
            this.listeners.push(fn);
        }
    },

    notify() {
        this.listeners.forEach(fn => {
            try { fn(this.state); } catch (e) { console.error('State listener error:', e); }
        });
    },

    async refresh() {
        try {
            const res = await fetch('/api/state', { headers: { 'X-Timezone': clientTZ } });
            if (res.ok) {
                const data = await res.json();
                this.state = data;
                if (typeof window.syncChronometerWithState === 'function' && data.stopwatchState) {
                    window.syncChronometerWithState(data.stopwatchState);
                }
                this.updateUI();
                this.notify();
            }
        } catch (e) {
            /* ignore transient network issues */
        }
        return this.state;
    },

    updateUI() {
        const data = this.state;

        // 1. Header Active Race Name
        const nameEl = document.getElementById('topbarRaceName');
        if (nameEl) {
            let raceName = data.currentRaceName || (data.activeRace ? data.activeRace.name : 'Aktif Yarış Yok');
            if (raceName === 'No Active Race') raceName = 'Aktif Yarış Yok';
            nameEl.textContent = raceName;
        }

        // 2. Status Bar: Total Athletes & Categories
        const athleteCountEl = document.getElementById('statusAthleteCount');
        if (athleteCountEl) {
            athleteCountEl.textContent = `Toplam Sporcu: ${data.totalAthletes || 0}`;
        }

        const categoryCountEl = document.getElementById('statusCategoryCount');
        if (categoryCountEl) {
            categoryCountEl.textContent = `Kategori: ${data.totalCategories || 0}`;
        }

        // 3. Status Bar: Stopwatch State
        const dot = document.getElementById('statusClockDot');
        const text = document.getElementById('statusClockText');

        if (dot) {
            if (data.stopwatchState && data.stopwatchState.waiting) {
                dot.className = 'statusbar-dot waiting';
            } else if (data.raceRunning) {
                dot.className = 'statusbar-dot running';
            } else {
                dot.className = 'statusbar-dot stopped';
            }
        }
        if (text) {
            let statusStr = (data.stopwatchState && data.stopwatchState.statusText) 
                ? data.stopwatchState.statusText 
                : (data.raceRunning ? 'Kronometre Çalışıyor' : 'Kronometre Durduruldu');
            statusStr = translateStatusText(statusStr);
            text.textContent = statusStr;
        }

        // 4. Status Bar: Live Publication Indicator
        const pubDot = document.getElementById('statusPublishDot');
        const pubText = document.getElementById('statusPublishText');
        if (pubDot && pubText) {
            const isPubActive = Boolean(
                data.isPublished || (data.publicationState && data.publicationState.active)
            );
            if (isPubActive) {
                pubDot.className = 'statusbar-dot pub-active';
                pubDot.style.backgroundColor = '#16a34a';
                pubDot.style.boxShadow = '0 0 0 3px rgba(22, 163, 74, 0.2)';
                pubText.textContent = 'Yayın Açık';
                pubText.style.color = '#16a34a';
                pubText.style.fontWeight = '600';
            } else {
                pubDot.className = 'statusbar-dot pub-inactive';
                pubDot.style.backgroundColor = '#ef4444';
                pubDot.style.boxShadow = 'none';
                pubText.textContent = 'Yayın Kapalı';
                pubText.style.color = '#ef4444';
                pubText.style.fontWeight = '600';
            }
        }
    }
};

window.ApplicationState = ApplicationState;

// Initial state fetch & polling loop
ApplicationState.refresh();
if (!window._appStateInterval) {
    window._appStateInterval = setInterval(() => ApplicationState.refresh(), 1000);
}

// Universal Status bar Zoom control initialization
(function initZoomControls() {
    const slider = document.getElementById('appZoomRangeInput');
    const btnOut = document.getElementById('btnAppZoomOut');
    const btnIn = document.getElementById('btnAppZoomIn');
    const display = document.getElementById('appZoomPercentDisplay');

    if (!slider) return;

    let savedZoom = parseInt(localStorage.getItem('app_zoom_level') || localStorage.getItem('race_zoom_level'), 10);
    if (isNaN(savedZoom) || savedZoom < 50 || savedZoom > 150) {
        savedZoom = 100;
    }

    function applyZoom(val) {
        val = Math.min(150, Math.max(50, val));
        slider.value = val;
        if (display) display.textContent = `${val}%`;

        const contentEl = document.querySelector('.app-content');
        if (contentEl) {
            contentEl.style.zoom = val / 100;
        }

        localStorage.setItem('app_zoom_level', val);
        localStorage.setItem('race_zoom_level', val);
    }

    slider.addEventListener('input', (e) => {
        applyZoom(parseInt(e.target.value, 10));
    });

    if (btnOut) {
        btnOut.addEventListener('click', () => {
            const current = parseInt(slider.value, 10) || 100;
            applyZoom(current - 5);
        });
    }

    if (btnIn) {
        btnIn.addEventListener('click', () => {
            const current = parseInt(slider.value, 10) || 100;
            applyZoom(current + 5);
        });
    }

    applyZoom(savedZoom);
})();
