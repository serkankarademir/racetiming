// global-plus.js - Unified Global Chronometer & Timing Capture Queue
// Authoritative single source of truth for chronometer time and "+" key/button captures.

(function () {
    // High-resolution Monotonic Chronometer State
    window._chronometerStartPerf = null;
    window._chronometerRunning = false;
    window._chronometerFrozenMs = 0;

    /**
     * Authoritative single chronometer elapsed time provider (in milliseconds).
     * Calculates the true elapsed time since the chronometer was started.
     */
    function getCurrentChronometerElapsedMs() {
        const sw = (window.ApplicationState && window.ApplicationState.state && window.ApplicationState.state.stopwatchState)
            || window.latestClockState || {};

        if (sw.running && sw.start_timestamp) {
            const startMs = new Date(sw.start_timestamp).getTime();
            const nowMs = Date.now();
            if (nowMs < startMs) return 0;
            if (window._chronometerRunning && window._chronometerStartPerf !== null) {
                return Math.max(0, Math.round(performance.now() - window._chronometerStartPerf));
            }
            return Math.max(0, nowMs - startMs);
        }

        if (window._chronometerRunning && window._chronometerStartPerf !== null) {
            return Math.max(0, Math.round(performance.now() - window._chronometerStartPerf));
        }

        if (window._chronometerFrozenMs != null && !sw.running && window._chronometerFrozenMs > 0) {
            return Math.max(0, Math.round(window._chronometerFrozenMs));
        }

        const sec = sw.elapsed_seconds || sw.frozen_elapsed_seconds || 0;
        return Math.max(0, Math.round(sec * 1000));
    }

    window.getCurrentChronometerElapsedMs = getCurrentChronometerElapsedMs;

    /**
     * Synchronizes monotonic chronometer references with server clock state.
     */
    function syncChronometerWithState(state) {
        if (!state) return;
        if (state.running && state.start_timestamp) {
            const startMs = new Date(state.start_timestamp).getTime();
            const nowMs = Date.now();
            if (nowMs < startMs) {
                const delayUntilStartMs = startMs - nowMs;
                window._chronometerRunning = true;
                window._chronometerFrozenMs = 0;
                window._chronometerStartPerf = performance.now() + delayUntilStartMs;
            } else {
                const serverElapsedMs = nowMs - startMs;
                if (!window._chronometerRunning || window._chronometerStartPerf === null || Math.abs((performance.now() - window._chronometerStartPerf) - serverElapsedMs) > 250) {
                    window._chronometerStartPerf = performance.now() - serverElapsedMs;
                }
                window._chronometerRunning = true;
                window._chronometerFrozenMs = 0;
            }
        } else {
            window._chronometerRunning = false;
            window._chronometerStartPerf = null;
            window._chronometerFrozenMs = (state.elapsed_seconds || state.frozen_elapsed_seconds || 0) * 1000;
        }
    }

    window.syncChronometerWithState = syncChronometerWithState;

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

    window.formatGlobalRaceTime = formatGlobalRaceTime;

    /**
     * UNIFIED CAPTURE PIPELINE:
     * Both keyboard "+" and the bib-number capture "+" (and bib input Enter)
     * call this exact same function using getCurrentChronometerElapsedMs().
     */
    async function executeUnifiedCapture(explicitBib = null, source = 'manual') {
        const elapsedMs = getCurrentChronometerElapsedMs();
        const elapsedSecs = elapsedMs / 1000.0;
        const rawTime = formatGlobalRaceTime(elapsedSecs, true);
        const isoTimestamp = new Date().toISOString();

        const isDashboardPage = window.location.pathname === '/' || window.location.pathname === '/dashboard';
        const isLogPage = window.location.pathname === '/log';

        let bibNumber = explicitBib ? String(explicitBib).trim() : null;
        const bibInput = isDashboardPage ? document.getElementById('bibQuickInput') : null;

        if (!bibNumber && bibInput && bibInput.value.trim()) {
            bibNumber = bibInput.value.trim();
        }

        // 1. If bib number is provided, directly record the lap with authoritative elapsed time
        if (bibNumber) {
            if (bibInput) {
                bibInput.value = '';
            }
            if (typeof window.showFeedback === 'function') {
                window._feedbackKeepAlive = false;
            }

            const tz = (typeof clientTZ !== 'undefined' ? clientTZ : (window.clientTZ || 'UTC'));
            try {
                const res = await fetch('/api/record-lap', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Timezone': tz
                    },
                    body: JSON.stringify({
                        bib_number: bibNumber,
                        elapsed_time: rawTime,
                        timestamp: isoTimestamp,
                        source: source,
                        manual_entry: true
                    })
                });

                const result = await res.json().catch(() => ({}));
                if (!res.ok) {
                    const errMsg = result.error || 'Geçiş kaydedilemedi';
                    if (typeof window.showFeedback === 'function') {
                        window.showFeedback(errMsg, true);
                    } else if (typeof dialogs !== 'undefined' && dialogs.alert) {
                        dialogs.alert(errMsg);
                    }
                    if (bibInput) bibInput.focus({ preventScroll: true });
                    return;
                }

                if (typeof window.showFeedback === 'function') {
                    const finishStr = result.finished ? ' - BİTİRDİ 🏁' : '';
                    window.showFeedback(`✓ #${result.bib_number} - ${result.first_name} ${result.last_name}: Tur ${result.lap} (${result.corrected_time})${finishStr}`, false);
                }

                if (typeof window.loadBoard === 'function') {
                    window.loadBoard();
                }
            } catch (err) {
                console.error('Error recording lap:', err);
                if (typeof window.showFeedback === 'function') {
                    window.showFeedback(err.message, true);
                }
            }

            if (bibInput) bibInput.focus({ preventScroll: true });
            return;
        }

        // 2. If no bib number, record pending log with authoritative elapsed time
        const payload = {
            raw_time: rawTime,
            timestamp: isoTimestamp,
            bib_number: null,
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
                if (typeof window.loadLogs === 'function') {
                    await window.loadLogs(true);
                }
            } else {
                window.location.href = '/log?focus=pending';
            }
        } catch (err) {
            console.error('Error capturing pending time:', err);
        }
    }

    window.executeUnifiedCapture = executeUnifiedCapture;
    window.triggerGlobalPlusCapture = () => executeUnifiedCapture(null, 'manual');

    // Single global keyboard event listener for "+" key
    function handleGlobalPlusKeydown(e) {
        if (!isPlusKeyEvent(e)) return;

        // Do not intercept if an active modal dialog is open
        const activeModal = document.querySelector('.modal-overlay.active, .modal-overlay[style*="display: block"], .modal-overlay[style*="display: flex"]');
        if (activeModal) {
            return;
        }

        // Prevent '+' character from entering inputs
        e.preventDefault();
        e.stopPropagation();

        if (e.repeat) return;

        executeUnifiedCapture();
    }

    window.addEventListener('keydown', handleGlobalPlusKeydown, true);
})();
