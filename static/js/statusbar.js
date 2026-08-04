// statusbar.js - Shared chrome that every page includes via base.html:
// populates the sidebar/topbar icons, highlights the active nav link, and
// keeps the topbar race name + bottom status bar (athlete/category counts,
// race clock running/stopped indicator) live via a short poll.

function setIcon(elementId, iconName) {
    const el = document.getElementById(elementId);
    if (el) el.innerHTML = ICONS[iconName] || '';
}

setIcon('sidebarBrandIcon', 'stopwatch');
setIcon('navIconTiming', 'stopwatch');
setIcon('navIconAthletes', 'people');
setIcon('navIconRaceManager', 'flag');
setIcon('navIconLog', 'list');
setIcon('navIconResults', 'trophy');
setIcon('topbarRaceIcon', 'flag');

// Always-visible computer clock in the topbar (spec item 18).
function tickPcClock() {
    const el = document.getElementById('topbarPcClock');
    if (!el) return;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    el.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}
tickPcClock();
setInterval(tickPcClock, 1000);

// Highlight the current page's sidebar link.
(function highlightActiveNav() {
    const path = window.location.pathname;
    document.querySelectorAll('.sidebar-link').forEach((link) => {
        if (link.dataset.path === path) link.classList.add('active');
    });
})();

async function pollStatus() {
    try {
        const res = await fetch('/api/project');
        const data = await res.json();

        const nameEl = document.getElementById('topbarRaceName');
        const athleteCountEl = document.getElementById('statusAthleteCount');
        const categoryCountEl = document.getElementById('statusCategoryCount');

        if (data.active) {
            nameEl.textContent = data.active.name;

            const [athletesRes, categoriesRes] = await Promise.all([
                fetch('/api/athletes').then(r => r.ok ? r.json() : []),
                fetch('/api/categories').then(r => r.ok ? r.json() : []),
            ]);
            athleteCountEl.textContent = `Sporcu: ${athletesRes.length}`;
            categoryCountEl.textContent = `Kategori: ${categoriesRes.length}`;

            const clockRes = await fetch('/api/timing/clock');
            if (clockRes.ok) {
                const clock = await clockRes.json();
                const dot = document.getElementById('statusClockDot');
                const text = document.getElementById('statusClockText');
                const time = document.getElementById('statusClockTime');

                dot.className = 'statusbar-dot ' + (clock.running ? 'running' : 'stopped');
                text.textContent = clock.running ? 'Kronometre çalışıyor' : 'Kronometre durduruldu';
                time.textContent = clock.elapsed_time;
            }
        } else {
            nameEl.textContent = 'Açık yarış yok';
            athleteCountEl.textContent = 'Sporcu: -';
            categoryCountEl.textContent = 'Kategori: -';
            document.getElementById('statusClockDot').className = 'statusbar-dot';
            document.getElementById('statusClockText').textContent = 'Açık yarış yok';
            document.getElementById('statusClockTime').textContent = '';
        }
    } catch (e) { /* ignore - transient */ }
}

pollStatus();
setInterval(pollStatus, 2000);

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
