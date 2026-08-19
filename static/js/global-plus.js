// global-plus.js - Unified Global "+" Keyboard Shortcut & Timing Capture Queue
// Works from ANY page (Yarış, Kayıt Defteri, Sporcular, Sonuçlar, Yarış Yöneticisi, etc.)

(function () {
    function isPlusKeyEvent(e) {
        if (e.key === '+' || e.key === 'Add') return true;
        if (e.code === 'NumpadAdd') return true;
        if ((e.key === '=' || e.code === 'Equal') && e.shiftKey) return true;
        if (e.code === 'BracketRight' && (e.shiftKey || e.key === '+')) return true;
        return false;
    }

    function formatGlobalRaceTime(totalSeconds, includeMs = true) {
        if (totalSeconds === null || totalSeconds === undefined || isNaN(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
        const pad = (n, len = 2) => String(n).padStart(len, '0');
        if (includeMs) {
            const totalMs = Math.floor(Math.round(totalSeconds * 1000));
            const ms = totalMs % 1000;
            const totalSecs = Math.floor(totalMs / 1000);
            const hours = Math.floor(totalSecs / 3600);
            const minutes = Math.floor((totalSecs % 3600) / 60);
            const seconds = totalSecs % 60;
            if (hours > 0) {
                return `${hours}h${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
            } else {
                return `${pad(minutes)}'${pad(seconds)}".${pad(ms, 3)}`;
            }
        } else {
            const wholeSeconds = Math.floor(totalSeconds);
            const hours = Math.floor(wholeSeconds / 3600);
            const remainder = wholeSeconds % 3600;
            const minutes = Math.floor(remainder / 60);
            const seconds = remainder % 60;
            if (hours > 0) {
                return `${hours}h${pad(minutes)}'${pad(seconds)}"`;
            } else {
                return `${pad(minutes)}'${pad(seconds)}"`;
            }
        }
    }

    function getGlobalPreciseRaceTime() {
        const sw = (window.ApplicationState && window.ApplicationState.state && window.ApplicationState.state.stopwatchState)
            || window.latestClockState || {};
        let elapsedSecs = 0;
        if (sw.running && sw.start_timestamp) {
            const startMs = new Date(sw.start_timestamp).getTime();
            const nowMs = Date.now();
            elapsedSecs = Math.max(0, (nowMs - startMs) / 1000);
        } else {
            elapsedSecs = sw.elapsed_seconds || sw.frozen_elapsed_seconds || 0.0;
        }
        const isTT = Boolean(sw.is_time_trial || (window.ApplicationState && window.ApplicationState.state && window.ApplicationState.state.activeRace && window.ApplicationState.state.activeRace.is_time_trial));

        return {
            raw_time: formatGlobalRaceTime(elapsedSecs, isTT),
            timestamp: new Date().toISOString()
        };
    }

    async function triggerGlobalPlusCapture() {
        const timing = getGlobalPreciseRaceTime();
        const isLogPage = window.location.pathname === '/log';
        const isDashboardPage = window.location.pathname === '/' || window.location.pathname === '/dashboard';

        let bibNumber = null;
        if (isDashboardPage) {
            const bibInput = document.getElementById('bibQuickInput');
            if (bibInput && bibInput.value.trim()) {
                bibNumber = bibInput.value.trim();
                bibInput.value = '';
            }
        }

        const payload = {
            raw_time: timing.raw_time,
            timestamp: timing.timestamp,
            bib_number: bibNumber || null,
            source: 'Manual (Bekliyor)'
        };

        const tz = (typeof clientTZ !== 'undefined' ? clientTZ : (window.clientTZ || 'UTC'));

        try {
            const res = await fetch('/api/logs/pending', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Timezone': tz
                },
                body: JSON.stringify(payload)
            });

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                console.error('Pending capture failed:', errData.error || 'Server error');
                return;
            }

            if (isLogPage) {
                // If already on Kayıt Defteri, refresh the table so the new pending item is rendered
                // and its bib input is immediately focused
                if (typeof window.loadLogs === 'function') {
                    await window.loadLogs(true);
                }
            } else {
                // On any other page, navigate to Kayıt Defteri with pending focus
                window.location.href = '/log?focus=pending';
            }
        } catch (err) {
            console.error('Error capturing pending time:', err);
        }
    }

    window.triggerGlobalPlusCapture = triggerGlobalPlusCapture;

    // Single global keyboard event listener
    function handleGlobalPlusKeydown(e) {
        if (!isPlusKeyEvent(e)) return;

        // Do not intercept if a modal overlay is active (e.g. confirmation dialogs)
        const activeModal = document.querySelector('.modal-overlay.active, .modal-overlay[style*="display: block"], .modal-overlay[style*="display: flex"]');
        if (activeModal) {
            return;
        }

        // CRITICAL: Immediately prevent default and stop propagation so '+' NEVER enters any input
        e.preventDefault();
        e.stopPropagation();

        // Avoid repeated keydown firing when key is held down
        if (e.repeat) return;

        triggerGlobalPlusCapture();
    }

    window.addEventListener('keydown', handleGlobalPlusKeydown, true);
})();
