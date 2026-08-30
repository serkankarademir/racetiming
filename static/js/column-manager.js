// column-manager.js - Centralized Column Customization System
// Supports column visibility, drag & drop column ordering, column resizing, per-race layout persistence, and popup UI.

const ColumnManager = (function () {
    const DEFAULTS_TIME_TRIAL_RACE = [
        { key: 'category_position', label: 'Sıra', width: 60, visible: true },
        { key: 'bib_number', label: 'Numara', width: 75, visible: true },
        { key: 'first_name', label: 'Ad', width: 120, visible: true },
        { key: 'last_name', label: 'Soyad', width: 120, visible: true },
        { key: 'gender', label: 'Cinsiyet', width: 90, visible: false },
        { key: 'license_number', label: 'Lisans No', width: 110, visible: true },
        { key: 'team', label: 'Takım', width: 130, visible: true },
        { key: 'category_name', label: 'Kategori', width: 120, visible: false },
        { key: 'subcategory_name', label: 'Alt Kategori', width: 110, visible: false },
        { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, visible: true },
        { key: 'raw_time', label: 'Kronometre', width: 110, visible: true, align: 'right' },
        { key: 'elapsed_time', label: 'Zaman', width: 110, visible: true, align: 'right' },
        { key: 'gap', label: 'Fark', width: 100, visible: true, align: 'right' },
        { key: 'status', label: 'Durum', width: 100, visible: true, align: 'right' },
        // Hidden optional columns for column customization popup
        { key: 'lap_count', label: 'Tur', width: 60, visible: false },
        { key: 'last_lap_time', label: 'Son Tur', width: 110, visible: false, align: 'right' }
    ];

    const DEFAULTS_NORMAL_RACE = [
        { key: 'category_position', label: 'Sıra', width: 60, visible: true },
        { key: 'bib_number', label: 'Numara', width: 75, visible: true },
        { key: 'first_name', label: 'Ad', width: 120, visible: true },
        { key: 'last_name', label: 'Soyad', width: 120, visible: true },
        { key: 'gender', label: 'Cinsiyet', width: 90, visible: false },
        { key: 'license_number', label: 'Lisans No', width: 110, visible: true },
        { key: 'team', label: 'Takım', width: 130, visible: true },
        { key: 'category_name', label: 'Kategori', width: 120, visible: false },
        { key: 'subcategory_name', label: 'Alt Kategori', width: 110, visible: false },
        { key: 'lap_count', label: 'Tur', width: 60, visible: true },
        { key: 'elapsed_time', label: 'Zaman', width: 110, visible: true, align: 'right' },
        { key: 'gap', label: 'Fark', width: 100, visible: true, align: 'right' },
        { key: 'last_lap_time', label: 'Son Tur', width: 110, visible: true, align: 'right' },
        { key: 'status', label: 'Durum', width: 100, visible: true, align: 'right' },
        // Hidden optional columns for column customization popup
        { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, visible: false },
        { key: 'raw_time', label: 'Kronometre', width: 110, visible: false, align: 'right' }
    ];

    const DEFAULTS = {
        race: DEFAULTS_NORMAL_RACE,
        athletes: [
            { key: '_row', label: '#', width: 45, visible: true },
            { key: 'bib_number', label: 'Numara', width: 70, visible: true },
            { key: 'first_name', label: 'Ad', width: 130, visible: true },
            { key: 'last_name', label: 'Soyad', width: 130, visible: true },
            { key: 'gender', label: 'Cinsiyet', width: 90, visible: false },
            { key: 'license_number', label: 'Lisans No', width: 110, visible: true },
            { key: 'team', label: 'Takım', width: 130, visible: true },
            { key: 'birth_year', label: 'Doğum Yılı', width: 90, visible: true },
            { key: 'chip_number', label: 'Çip No', width: 90, visible: true },
            { key: 'chip_id', label: 'Çip ID', width: 100, visible: true },
            { key: 'category_name', label: 'Kategori', width: 120, visible: true },
            { key: 'subcategory_name', label: 'Alt Kategori', width: 110, visible: true },
            { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, visible: true },
            { key: 'print_start_time', label: 'Saat', width: 90, visible: true }
        ],
        log: [
            { key: 'log_no', label: 'Sıra No', width: 60, visible: true },
            { key: 'passage_time', label: 'Geçiş Zamanı', width: 110, visible: true },
            { key: 'bib_number', label: 'Numara', width: 110, visible: true },
            { key: 'first_name', label: 'Ad', width: 120, visible: true },
            { key: 'last_name', label: 'Soyad', width: 120, visible: true },
            { key: 'category_name', label: 'Kategori', width: 120, visible: true },
            { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, visible: true },
            { key: 'lap_number', label: 'Tur', width: 60, visible: true },
            { key: 'raw_time', label: 'Ham Zaman', width: 110, visible: true },
            { key: 'corrected_time', label: 'Düzeltilmiş / Net Zaman', width: 140, visible: true },
            { key: 'status_label', label: 'Durum', width: 100, visible: true },
            { key: 'source', label: 'Kaynak', width: 110, visible: true }
        ],
        results: [
            { key: 'position', label: 'Sıra', width: 60, visible: true },
            { key: 'bib_number', label: 'Numara', width: 70, visible: true },
            { key: 'first_name', label: 'Ad', width: 120, visible: true },
            { key: 'last_name', label: 'Soyad', width: 120, visible: true },
            { key: 'gender', label: 'Cinsiyet', width: 90, visible: false },
            { key: 'license_number', label: 'Lisans No', width: 110, visible: true },
            { key: 'team', label: 'Takım', width: 130, visible: true },
            { key: 'birth_year', label: 'Doğum Yılı', width: 90, visible: true },
            { key: 'category_name', label: 'Kategori', width: 120, visible: true },
            { key: 'subcategory_name', label: 'Alt Kategori', width: 110, visible: false },
            { key: 'laps_completed', label: 'Tur', width: 60, visible: true },
            { key: 'adjusted_time', label: 'Süre', width: 110, visible: true, align: 'right' },
            { key: 'gap', label: 'Fark', width: 100, visible: true, align: 'right' },
            { key: 'avg_speed', label: 'Ort. Hız.', width: 85, visible: true, align: 'right' }
        ]
    };

    let activePopup = null;

    function isSubcategoriesEnabled() {
        if (typeof window !== 'undefined') {
            if (window.activeProjectConfig && window.activeProjectConfig.has_subcategories !== undefined) {
                return Boolean(window.activeProjectConfig.has_subcategories);
            }
            if (window.ApplicationState && window.ApplicationState.state) {
                const ar = window.ApplicationState.state.activeRace;
                if (ar && ar.has_subcategories !== undefined) return Boolean(ar.has_subcategories);
            }
            if (window.activeProject && window.activeProject.has_subcategories !== undefined) {
                return Boolean(window.activeProject.has_subcategories);
            }
        }
        return false;
    }

    function isCurrentRaceTimeTrial() {
        if (typeof window !== 'undefined') {
            if (window.activeProjectConfig) {
                const cfg = window.activeProjectConfig;
                if (cfg.is_time_trial) return true;
                const rt = String(cfg.race_type || '').toLowerCase();
                if (rt.includes('zamana karşı') || rt.includes('zamana karsi') || rt.includes('time trial')) return true;
            }
            if (window.ApplicationState && window.ApplicationState.state) {
                const ar = window.ApplicationState.state.activeRace;
                const sw = window.ApplicationState.state.stopwatchState;
                if (ar?.is_time_trial || sw?.is_time_trial) return true;
                const raceType = (ar?.race_type || '').toLowerCase();
                if (raceType.includes('zamana karşı') || raceType.includes('zamana karsi') || raceType.includes('time trial')) return true;
            }
            if (window.latestBoard && (window.latestBoard.is_time_trial || window.latestBoard.config?.is_time_trial)) {
                return true;
            }
        }
        return false;
    }

    function getActiveRaceName() {
        if (window.ApplicationState && window.ApplicationState.state) {
            const raceName = window.ApplicationState.state.currentRaceName || window.ApplicationState.state.activeRace?.name;
            if (raceName && raceName !== 'Aktif Yarış Yok' && raceName !== 'No Active Race') {
                return raceName;
            }
        }
        return '__default_race__';
    }

    function getStorageKey(pageKey) {
        const race = getActiveRaceName();
        return `col_layout_${race}_${pageKey}`;
    }

    function getDefaultColumns(pageKey) {
        const hasSubcats = isSubcategoriesEnabled();
        if (pageKey === 'race') {
            const defs = isCurrentRaceTimeTrial() ? DEFAULTS_TIME_TRIAL_RACE : DEFAULTS_NORMAL_RACE;
            return defs.map(col => {
                if (col.key === 'subcategory_name' && hasSubcats) {
                    return { ...col, visible: true };
                }
                return { ...col };
            });
        }
        if (pageKey === 'results') {
            const defs = DEFAULTS.results || [];
            return defs.map(col => {
                if (col.key === 'subcategory_name' && hasSubcats) {
                    return { ...col, visible: true };
                }
                return { ...col };
            });
        }
        const defs = DEFAULTS[pageKey] || [];
        return defs.map(col => ({ ...col }));
    }

    function getLayout(pageKey) {
        const key = getStorageKey(pageKey);
        const defaults = getDefaultColumns(pageKey);
        const hasSubcats = isSubcategoriesEnabled();

        let result = defaults;

        try {
            const savedStr = localStorage.getItem(key);
            if (savedStr) {
                const saved = JSON.parse(savedStr);
                if (Array.isArray(saved) && saved.length > 0) {
                    // Merge saved layout with defaults to preserve any new fields or structure
                    const defaultMap = new Map(defaults.map(d => [d.key, d]));
                    const merged = [];

                    saved.forEach(sCol => {
                        const defCol = defaultMap.get(sCol.key);
                        if (defCol) {
                            merged.push({
                                ...defCol,
                                width: typeof sCol.width === 'number' ? sCol.width : defCol.width,
                                visible: typeof sCol.visible === 'boolean' ? sCol.visible : defCol.visible
                            });
                            defaultMap.delete(sCol.key);
                        }
                    });

                    // Add any default columns that weren't in saved layout
                    defaultMap.forEach(defCol => {
                        if (defCol.key === 'subcategory_name') {
                            const catIdx = merged.findIndex(c => c.key === 'category_name');
                            if (catIdx !== -1) {
                                merged.splice(catIdx + 1, 0, { ...defCol });
                                return;
                            }
                            const teamIdx = merged.findIndex(c => c.key === 'team');
                            if (teamIdx !== -1) {
                                merged.splice(teamIdx + 1, 0, { ...defCol });
                                return;
                            }
                        }
                        if (defCol.key === 'gender') {
                            const lnIdx = merged.findIndex(c => c.key === 'last_name');
                            if (lnIdx !== -1) {
                                merged.splice(lnIdx + 1, 0, { ...defCol });
                                return;
                            }
                        }
                        merged.push({ ...defCol });
                    });

                    result = merged;
                }
            }
        } catch (e) {
            console.error('Error loading column layout:', e);
        }

        // Ensure gender is present in layout if missing for race, results, athletes
        const genderColIdx = result.findIndex(col => col.key === 'gender');
        if (genderColIdx === -1 && ['race', 'results', 'athletes'].includes(pageKey)) {
            const lnIdx = result.findIndex(col => col.key === 'last_name');
            const genderColDef = {
                key: 'gender',
                label: 'Cinsiyet',
                width: 90,
                visible: false
            };
            if (lnIdx !== -1) {
                result.splice(lnIdx + 1, 0, genderColDef);
            } else {
                result.push(genderColDef);
            }
        }

        // Ensure subcategory_name is present in layout if missing
        const subColIdx = result.findIndex(col => col.key === 'subcategory_name');
        if (subColIdx === -1) {
            const catColIdx = result.findIndex(col => col.key === 'category_name');
            const teamColIdx = result.findIndex(col => col.key === 'team');
            const subColDef = {
                key: 'subcategory_name',
                label: 'Alt Kategori',
                width: 110,
                visible: pageKey === 'athletes' ? true : false
            };
            if (catColIdx !== -1) {
                result.splice(catColIdx + 1, 0, subColDef);
            } else if (teamColIdx !== -1) {
                result.splice(teamColIdx + 1, 0, subColDef);
            } else {
                result.push(subColDef);
            }
        }

        return result;
    }

    function saveLayout(pageKey, columns) {
        const key = getStorageKey(pageKey);
        const raceName = getActiveRaceName();

        const serialized = columns.map(col => ({
            key: col.key,
            width: col.width,
            visible: col.visible !== false
        }));

        try {
            localStorage.setItem(key, JSON.stringify(serialized));
        } catch (e) {
            console.error('Error saving column layout:', e);
        }

        // Sync with backend project config if active race is set
        if (raceName && raceName !== '__default_race__') {
            fetch(`/api/project/${encodeURIComponent(raceName)}/settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ [`column_layout_${pageKey}`]: serialized })
            }).catch(() => {});
        }
    }

    function resetLayout(pageKey) {
        const key = getStorageKey(pageKey);
        const raceName = getActiveRaceName();

        try {
            localStorage.removeItem(key);
        } catch (e) {}

        if (raceName && raceName !== '__default_race__') {
            fetch(`/api/project/${encodeURIComponent(raceName)}/settings`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ [`column_layout_${pageKey}`]: null })
            }).catch(() => {});
        }

        return getDefaultColumns(pageKey);
    }

    function closePopup() {
        if (activePopup) {
            activePopup.remove();
            activePopup = null;
            document.removeEventListener('click', handleOutsideClick, true);
            document.removeEventListener('keydown', handleEscKey, true);
        }
    }

    function handleOutsideClick(e) {
        if (activePopup && !activePopup.contains(e.target) && !e.target.closest('.btn-col-settings')) {
            closePopup();
        }
    }

    function handleEscKey(e) {
        if (e.key === 'Escape') {
            closePopup();
        }
    }

    function openPopup(triggerBtn, pageKey, onUpdate) {
        if (activePopup) {
            const isSame = activePopup.dataset.pageKey === pageKey;
            closePopup();
            if (isSame) return;
        }

        let currentLayout = getLayout(pageKey);

        const popup = document.createElement('div');
        popup.className = 'col-settings-popup';
        popup.dataset.pageKey = pageKey;

        function renderPopupContent() {
            let listHtml = '';
            currentLayout.forEach((col, idx) => {
                const isChecked = col.visible !== false ? 'checked' : '';
                listHtml += `
                    <div class="col-settings-item" data-key="${col.key}" data-index="${idx}" draggable="true">
                        <span class="col-drag-handle" title="Sürükleyip Sıralayın">⋮⋮</span>
                        <label class="col-label">
                            <input type="checkbox" class="col-vis-checkbox" data-key="${col.key}" ${isChecked} />
                            <span>${col.label}</span>
                        </label>
                    </div>
                `;
            });

            popup.innerHTML = `
                <div class="col-settings-header">
                    <span class="col-settings-title">⚙ Sütun Ayarları</span>
                    <button type="button" class="col-settings-close" title="Kapat">&times;</button>
                </div>
                <div class="col-settings-body">
                    <div class="col-settings-list">
                        ${listHtml}
                    </div>
                </div>
                <div class="col-settings-footer">
                    <button type="button" class="btn-reset-cols">Varsayılana Sıfırla</button>
                </div>
            `;

            // Attach events inside popup
            popup.querySelector('.col-settings-close').addEventListener('click', closePopup);

            popup.querySelector('.btn-reset-cols').addEventListener('click', () => {
                currentLayout = resetLayout(pageKey);
                renderPopupContent();
                if (typeof onUpdate === 'function') onUpdate();
            });

            popup.querySelectorAll('.col-vis-checkbox').forEach(chk => {
                chk.addEventListener('change', (e) => {
                    const colKey = chk.dataset.key;
                    const col = currentLayout.find(c => c.key === colKey);
                    if (col) {
                        col.visible = chk.checked;
                        saveLayout(pageKey, currentLayout);
                        if (typeof onUpdate === 'function') onUpdate();
                    }
                });
            });

            // Reordering via drag & drop inside the popup list
            let draggedIdx = null;
            popup.querySelectorAll('.col-settings-item').forEach(item => {
                item.addEventListener('dragstart', (e) => {
                    draggedIdx = parseInt(item.dataset.index, 10);
                    item.classList.add('item-dragging');
                    e.dataTransfer.effectAllowed = 'move';
                });

                item.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    item.classList.add('item-drag-over');
                });

                item.addEventListener('dragleave', () => {
                    item.classList.remove('item-drag-over');
                });

                item.addEventListener('drop', (e) => {
                    e.preventDefault();
                    item.classList.remove('item-drag-over');
                    const targetIdx = parseInt(item.dataset.index, 10);
                    if (draggedIdx !== null && draggedIdx !== targetIdx) {
                        const movedItem = currentLayout.splice(draggedIdx, 1)[0];
                        currentLayout.splice(targetIdx, 0, movedItem);
                        saveLayout(pageKey, currentLayout);
                        renderPopupContent();
                        if (typeof onUpdate === 'function') onUpdate();
                    }
                });

                item.addEventListener('dragend', () => {
                    item.classList.remove('item-dragging');
                    popup.querySelectorAll('.col-settings-item').forEach(i => i.classList.remove('item-drag-over'));
                });
            });
        }

        renderPopupContent();
        document.body.appendChild(popup);
        activePopup = popup;

        // Position popup near trigger button
        const rect = triggerBtn.getBoundingClientRect();
        const popupWidth = 220;
        let left = rect.right - popupWidth;
        if (left < 10) left = 10;
        let top = rect.bottom + 6;

        if (top + 320 > window.innerHeight) {
            top = rect.top - 320;
            if (top < 10) top = 10;
        }

        popup.style.top = `${top}px`;
        popup.style.left = `${left}px`;

        setTimeout(() => {
            document.addEventListener('click', handleOutsideClick, true);
            document.addEventListener('keydown', handleEscKey, true);
        }, 50);
    }

    function attachTableListeners(container, pageKey, onUpdate) {
        if (!container) return;

        // 1. Settings button click
        const btn = container.querySelector('.btn-col-settings');
        if (btn) {
            btn.onclick = (e) => {
                e.stopPropagation();
                openPopup(btn, pageKey, onUpdate);
            };
        }

        // 2. Column Resizing
        container.querySelectorAll('.col-resizer').forEach(handle => {
            handle.onmousedown = (e) => {
                e.stopPropagation();
                e.preventDefault();

                const th = handle.closest('th');
                const colKey = handle.dataset.key;
                if (!th || !colKey) return;

                const startX = e.clientX;
                const startWidth = th.offsetWidth;

                function onMove(moveEvent) {
                    const newWidth = Math.max(45, startWidth + (moveEvent.clientX - startX));
                    th.style.width = `${newWidth}px`;
                    const table = th.closest('table');
                    if (table) {
                        const colEl = table.querySelector(`col[data-key="${colKey}"]`);
                        if (colEl) colEl.style.width = `${newWidth}px`;
                    }
                }

                function onUp(upEvent) {
                    document.removeEventListener('mousemove', onMove);
                    document.removeEventListener('mouseup', onUp);

                    const finalWidth = Math.max(45, startWidth + (upEvent.clientX - startX));
                    const layout = getLayout(pageKey);
                    const col = layout.find(c => c.key === colKey);
                    if (col) {
                        col.width = finalWidth;
                        saveLayout(pageKey, layout);
                        if (typeof onUpdate === 'function') onUpdate();
                    }
                }

                document.addEventListener('mousemove', onMove);
                document.addEventListener('mouseup', onUp);
            };
        });

        // 3. Header Drag & Drop Reordering directly on table header
        let draggedColKey = null;
        container.querySelectorAll('th[data-key]').forEach(th => {
            th.setAttribute('draggable', 'true');

            th.ondragstart = (e) => {
                if (e.target.classList.contains('col-resizer') || e.target.closest('.btn-col-settings')) {
                    e.preventDefault();
                    return;
                }
                draggedColKey = th.dataset.key;
                th.classList.add('th-dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', draggedColKey);
            };

            th.ondragover = (e) => {
                e.preventDefault();
                if (draggedColKey && th.dataset.key !== draggedColKey) {
                    th.classList.add('th-drag-over');
                }
            };

            th.ondragleave = () => {
                th.classList.remove('th-drag-over');
            };

            th.ondrop = (e) => {
                e.preventDefault();
                th.classList.remove('th-drag-over');
                const targetColKey = th.dataset.key;

                if (draggedColKey && targetColKey && draggedColKey !== targetColKey) {
                    const layout = getLayout(pageKey);
                    const sourceIdx = layout.findIndex(c => c.key === draggedColKey);
                    const targetIdx = layout.findIndex(c => c.key === targetColKey);

                    if (sourceIdx !== -1 && targetIdx !== -1) {
                        const movedCol = layout.splice(sourceIdx, 1)[0];
                        layout.splice(targetIdx, 0, movedCol);
                        saveLayout(pageKey, layout);
                        if (typeof onUpdate === 'function') onUpdate();
                    }
                }
            };

            th.ondragend = () => {
                th.classList.remove('th-dragging');
                container.querySelectorAll('th[data-key]').forEach(t => t.classList.remove('th-drag-over'));
            };
        });
    }

    function getColAlignClass(key) {
        const centeredKeys = [
            'category_position', 'position', 'log_no', '_row',
            'bib_number',
            'license_number',
            'lap_count', 'laps_completed', 'lap_number',
            'elapsed_time', 'adjusted_time',
            'gap',
            'last_lap_time',
            'raw_time',
            'corrected_time', 'passage_time',
            'status',
            'birth_year', 'athlete_start_time', 'chip_number', 'chip_id', 'gender'
        ];
        return centeredKeys.includes(key) ? 'col-center' : 'col-left';
    }

    return {
        getLayout,
        saveLayout,
        resetLayout,
        openPopup,
        closePopup,
        attachTableListeners,
        getDefaultColumns,
        getColAlignClass
    };
})();

window.ColumnManager = ColumnManager;
