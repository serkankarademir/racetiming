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

// Status bar Zoom control initialization
(function initZoomControls() {
    const savedZoom = localStorage.getItem('app_zoom_level') || '100';

    function applyZoom(zoomVal) {
        document.querySelectorAll('.btn-zoom').forEach(b => {
            b.classList.toggle('active', b.dataset.zoom === zoomVal);
        });
        const contentEl = document.querySelector('.app-content');
        if (contentEl) {
            contentEl.style.zoom = `${zoomVal}%`;
        }
        localStorage.setItem('app_zoom_level', zoomVal);
    }

    applyZoom(savedZoom);

    document.querySelectorAll('.btn-zoom').forEach(btn => {
        btn.addEventListener('click', () => {
            applyZoom(btn.dataset.zoom);
        });
    });
})();
