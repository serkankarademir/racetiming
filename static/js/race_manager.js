// Race Manager page: replaces the old separate Projects page too - New/Open/
// Save/Save As/Duplicate/Delete/Backup/Restore all live here now, plus race
// properties (race type, officials) and Category CRUD.

let activeProject = null;
let categories = [];
let currentLogoLeft = null;
let currentLogoRight = null;

function processImageFile(file, callback) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        const dataUrl = e.target.result;
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            let w = img.width;
            let h = img.height;
            const maxDimension = 600;
            if (w > maxDimension || h > maxDimension) {
                if (w > h) {
                    h = Math.round((h * maxDimension) / w);
                    w = maxDimension;
                } else {
                    w = Math.round((w * maxDimension) / h);
                    h = maxDimension;
                }
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            const pngDataUrl = canvas.toDataURL('image/png');
            callback(pngDataUrl);
        };
        img.onerror = () => {
            callback(dataUrl);
        };
        img.src = dataUrl;
    };
    reader.readAsDataURL(file);
}

function updateLogoUI(side) {
    const dataUrl = side === 'left' ? currentLogoLeft : currentLogoRight;
    const container = document.getElementById(`logo_${side}_container`);
    const preview = document.getElementById(`logo_${side}_preview`);
    if (dataUrl) {
        if (preview) preview.src = dataUrl;
        if (container) container.style.display = 'flex';
    } else {
        if (preview) preview.src = '';
        if (container) container.style.display = 'none';
    }
}

document.getElementById('btn_choose_logo_left')?.addEventListener('click', () => {
    document.getElementById('logo_left_file')?.click();
});
document.getElementById('btn_choose_logo_right')?.addEventListener('click', () => {
    document.getElementById('logo_right_file')?.click();
});

document.getElementById('logo_left_file')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        processImageFile(file, (dataUrl) => {
            currentLogoLeft = dataUrl;
            updateLogoUI('left');
        });
    }
});
document.getElementById('logo_right_file')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        processImageFile(file, (dataUrl) => {
            currentLogoRight = dataUrl;
            updateLogoUI('right');
        });
    }
});

document.getElementById('btn_remove_logo_left')?.addEventListener('click', () => {
    currentLogoLeft = null;
    updateLogoUI('left');
    const input = document.getElementById('logo_left_file');
    if (input) input.value = '';
});
document.getElementById('btn_remove_logo_right')?.addEventListener('click', () => {
    currentLogoRight = null;
    updateLogoUI('right');
    const input = document.getElementById('logo_right_file');
    if (input) input.value = '';
});

window.clientTZ = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: {
            'Content-Type': 'application/json',
            'X-Timezone': clientTZ,
            ...(options.headers || {})
        },
        ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request to ${path} failed`);
    return data;
}

function updateRaceTypeToggles(isLap, containerPrefix = '') {
    const ttGroup = document.getElementById(containerPrefix ? `${containerPrefix}_time_trial_group` : 'time_trial_group');
    if (ttGroup) ttGroup.style.display = isLap ? 'none' : '';

    if (!containerPrefix) {
        updateCategoryFieldsVisibility(isLap);
    }
}

function getIsLapRace() {
    const isLapSelect = document.getElementById('is_lap_race');
    if (isLapSelect && isLapSelect.value !== '') {
        return isLapSelect.value === 'true';
    }
    if (typeof activeProject !== 'undefined' && activeProject && activeProject.is_lap_race !== undefined) {
        return activeProject.is_lap_race !== false;
    }
    return true;
}

function updateCategoryFieldsVisibility(isLap) {
    if (isLap === undefined) isLap = getIsLapRace();

    const container = document.getElementById('cat_lap_fields_container');
    const totalDistInput = document.getElementById('cat_total_distance_km');
    const totalDistHint = document.getElementById('cat_total_dist_hint');
    const lapsInput = document.getElementById('cat_laps');
    const lapDistInput = document.getElementById('cat_lap_distance_km');

    if (container) {
        container.style.display = isLap ? 'grid' : 'none';
    }

    if (lapsInput) {
        lapsInput.required = isLap;
    }
    if (lapDistInput) {
        lapDistInput.required = isLap;
    }

    if (totalDistInput) {
        totalDistInput.readOnly = isLap;
        if (isLap) {
            calculateCategoryTotalDistance();
        } else {
            totalDistInput.readOnly = false;
        }
    }

    if (totalDistHint) {
        totalDistHint.style.display = isLap ? 'block' : 'none';
    }

    const firstDiffCheck = document.getElementById('cat_first_lap_different');
    const firstDistGroup = document.getElementById('cat_first_lap_dist_group');
    if (firstDistGroup && firstDiffCheck) {
        firstDistGroup.style.display = (isLap && firstDiffCheck.checked) ? 'block' : 'none';
    }
}

function calculateCategoryTotalDistance() {
    const isLap = getIsLapRace();
    const totalDistInput = document.getElementById('cat_total_distance_km');
    if (!totalDistInput) return;

    if (!isLap) {
        totalDistInput.readOnly = false;
        return;
    }

    totalDistInput.readOnly = true;

    const laps = parseInt(document.getElementById('cat_laps')?.value, 10) || 1;
    const lapDist = parseFloat(document.getElementById('cat_lap_distance_km')?.value) || 0;
    const firstDiff = document.getElementById('cat_first_lap_different')?.checked || false;
    const firstDist = parseFloat(document.getElementById('cat_first_lap_distance_km')?.value) || 0;

    let total = 0;
    if (firstDiff) {
        total = firstDist + Math.max(0, laps - 1) * lapDist;
    } else {
        total = laps * lapDist;
    }

    totalDistInput.value = (total > 0 && !isNaN(total)) ? total.toFixed(2) : '';
}

// Validation helpers for Category Modal
function clearCategoryErrors() {
    const errorEls = document.querySelectorAll('.field-error-msg');
    errorEls.forEach(el => el.textContent = '');
    const invalidInputs = document.querySelectorAll('.category-modal .has-error');
    invalidInputs.forEach(input => input.classList.remove('has-error'));
}

function showCategoryFieldError(fieldId, errorMsg) {
    const input = document.getElementById(fieldId);
    const errSpan = document.getElementById('err_' + fieldId);
    if (input) input.classList.add('has-error');
    if (errSpan) errSpan.textContent = errorMsg;
}

function clearCategoryFieldError(fieldId) {
    const input = document.getElementById(fieldId);
    const errSpan = document.getElementById('err_' + fieldId);
    if (input) input.classList.remove('has-error');
    if (errSpan) errSpan.textContent = '';
}

function validateCategoryForm() {
    clearCategoryErrors();
    let isValid = true;
    const isLap = getIsLapRace();

    // 1. Category Name
    const nameVal = document.getElementById('cat_name')?.value.trim();
    if (!nameVal) {
        showCategoryFieldError('cat_name', 'Kategori adı zorunludur.');
        isValid = false;
    }

    if (isLap) {
        // 2. Laps
        const lapsVal = parseInt(document.getElementById('cat_laps')?.value, 10);
        if (isNaN(lapsVal) || lapsVal < 1) {
            showCategoryFieldError('cat_laps', 'En az 1 tur olmalıdır.');
            isValid = false;
        }

        // 3. Lap distance
        const lapDistVal = parseFloat(document.getElementById('cat_lap_distance_km')?.value);
        if (isNaN(lapDistVal) || lapDistVal <= 0) {
            showCategoryFieldError('cat_lap_distance_km', 'Geçerli bir tur mesafesi girin (> 0).');
            isValid = false;
        }

        // 4. First lap distance
        const firstDiff = document.getElementById('cat_first_lap_different')?.checked;
        if (firstDiff) {
            const firstDistVal = parseFloat(document.getElementById('cat_first_lap_distance_km')?.value);
            if (isNaN(firstDistVal) || firstDistVal <= 0) {
                showCategoryFieldError('cat_first_lap_distance_km', 'Geçerli ilk tur mesafesi girin (> 0).');
                isValid = false;
            }
        }
    } else {
        // Single Pass Race
        const totalDistVal = parseFloat(document.getElementById('cat_total_distance_km')?.value);
        if (isNaN(totalDistVal) || totalDistVal <= 0) {
            showCategoryFieldError('cat_total_distance_km', 'Geçerli toplam mesafe girin (> 0).');
            isValid = false;
        }
    }

    return isValid;
}

// Event listeners for category distance calculation and live validation
['cat_laps', 'cat_lap_distance_km', 'cat_first_lap_distance_km'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
        clearCategoryFieldError(id);
        calculateCategoryTotalDistance();
    });
});

['cat_name', 'cat_total_distance_km'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
        clearCategoryFieldError(id);
    });
});

document.getElementById('cat_first_lap_different')?.addEventListener('change', (e) => {
    const isLap = getIsLapRace();
    const firstDistGroup = document.getElementById('cat_first_lap_dist_group');
    if (firstDistGroup) {
        firstDistGroup.style.display = (isLap && e.target.checked) ? 'block' : 'none';
    }
    clearCategoryFieldError('cat_first_lap_distance_km');
    calculateCategoryTotalDistance();
});

function fillRaceForm(project) {
    document.getElementById('race_name').value = project.name || '';
    document.getElementById('race_type').value = project.race_type || '';
    const isLap = project.is_lap_race === false ? false : true;
    document.getElementById('is_lap_race').value = isLap ? 'true' : 'false';
    document.getElementById('is_time_trial').value = project.is_time_trial ? 'true' : 'false';

    document.getElementById('organizer').value = project.organizer || '';
    document.getElementById('city').value = project.city || '';
    document.getElementById('race_date').value = project.race_date || '';
    document.getElementById('description').value = project.description || '';
    document.getElementById('official_left_title').value = project.official_left_title || '';
    document.getElementById('official_left_name').value = project.official_left_name || '';
    document.getElementById('official_right_title').value = project.official_right_title || '';
    document.getElementById('official_right_name').value = project.official_right_name || '';

    currentLogoLeft = project.logo_left || null;
    currentLogoRight = project.logo_right || null;
    updateLogoUI('left');
    updateLogoUI('right');

    updateRaceTypeToggles(isLap);
}

document.getElementById('is_lap_race')?.addEventListener('change', (e) => {
    const isLap = e.target.value === 'true';
    updateRaceTypeToggles(isLap);
});

document.getElementById('new_is_lap_race')?.addEventListener('change', (e) => {
    updateRaceTypeToggles(e.target.value === 'true', 'new');
});

async function loadSummary() {
    document.getElementById('summaryRace').textContent = activeProject ? activeProject.name : '-';
    document.getElementById('summaryCategory').textContent = categories.length;

    try {
        const athletes = await api('/api/athletes');
        document.getElementById('summaryAthlete').textContent = athletes.length;
    } catch (e) { /* no active project yet */ }

    try {
        const results = await api('/api/results/overall');
        const totalLaps = results.reduce((sum, r) => sum + (r.laps_completed || 0), 0);
        document.getElementById('summaryLap').textContent = totalLaps;
    } catch (e) { /* ignore */ }
}

async function loadProject() {
    const data = await api('/api/project');
    activeProject = data.active;

    const hasProject = !!activeProject;
    document.getElementById('btnSave').disabled = !hasProject;
    document.getElementById('btnSaveAs').disabled = !hasProject;
    document.getElementById('btnCopy').disabled = !hasProject;
    document.getElementById('btnBackup').disabled = !hasProject;
    document.getElementById('btnShowBackups').disabled = !hasProject;
    document.getElementById('btnDelete').disabled = !hasProject;

    if (activeProject) {
        fillRaceForm(activeProject);
        document.getElementById('summaryStatus').textContent = 'Açık';
    } else {
        document.getElementById('summaryStatus').textContent = 'Açık yarış yok';
    }
    await loadCategories();
    await loadSummary();
    await loadOpenRaceList();
}

// --- Open Race list (replaces the old Projects page) ---

async function loadOpenRaceList() {
    const data = await api('/api/project');
    const body = document.getElementById('raceList');
    body.innerHTML = '';

    if (data.projects.length === 0) {
        body.innerHTML = '<tr><td colspan="2">Henüz yarış yok - oluşturmak için Yeni\'yi kullanın.</td></tr>';
        return;
    }

    data.projects.forEach(name => {
        const row = document.createElement('tr');
        const isActive = activeProject && activeProject.name === name;
        row.innerHTML = `
            <td>${name}${isActive ? ' <strong>(açık)</strong>' : ''}</td>
            <td>
                <button class="btn btn-primary btn-open-race" data-name="${name}" ${isActive ? 'disabled' : ''}>Aç</button>
                <button class="btn btn-danger btn-delete-race" data-name="${name}">Sil</button>
            </td>
        `;
        body.appendChild(row);
    });

    body.querySelectorAll('.btn-open-race').forEach(btn => {
        btn.addEventListener('click', async () => {
            try {
                await api('/api/project/open', { method: 'POST', body: JSON.stringify({ name: btn.dataset.name }) });
                if (window.ApplicationState) await window.ApplicationState.refresh();
                await loadProject();
            } catch (e) { await dialogs.alert(e.message); }
        });
    });

    body.querySelectorAll('.btn-delete-race').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!await dialogs.confirm(`"${btn.dataset.name}" yarışı kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`)) return;
            try {
                await api(`/api/project/${encodeURIComponent(btn.dataset.name)}`, { method: 'DELETE' });
                if (window.ApplicationState) await window.ApplicationState.refresh();
                await loadProject();
            } catch (e) { await dialogs.alert(e.message); }
        });
    });
}

// --- New Race panel ---

document.getElementById('btnNew')?.addEventListener('click', () => {
    const p = document.getElementById('newRacePanel'); if (p) p.style.display = '';
    const b = document.getElementById('backupsPanel'); if (b) b.style.display = 'none';
    p?.scrollIntoView({ behavior: 'smooth' });
});

document.getElementById('btnCancelNewRace')?.addEventListener('click', () => {
    const p = document.getElementById('newRacePanel'); if (p) p.style.display = 'none';
    const f = document.getElementById('new-race-form'); if (f) f.reset();
});

document.getElementById('new-race-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const messageEl = document.getElementById('new-race-message');
    if (messageEl) messageEl.textContent = '';

    const isLap = document.getElementById('new_is_lap_race')?.value === 'true';

    try {
        await api('/api/project/create', {
            method: 'POST',
            body: JSON.stringify({
                name: document.getElementById('new_name')?.value.trim(),
                race_type: document.getElementById('new_race_type')?.value.trim(),
                is_lap_race: isLap,
                is_time_trial: !isLap && document.getElementById('new_is_time_trial')?.value === 'true',
                organizer: document.getElementById('new_organizer')?.value.trim(),
                city: document.getElementById('new_city')?.value.trim(),
                race_date: document.getElementById('new_date')?.value,
                description: document.getElementById('new_description')?.value.trim(),
            }),
        });
        if (window.ApplicationState) await window.ApplicationState.refresh();
        const p = document.getElementById('newRacePanel'); if (p) p.style.display = 'none';
        const f = document.getElementById('new-race-form'); if (f) f.reset();
        await loadProject();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

// --- Backups / Restore ---

document.getElementById('btnShowBackups')?.addEventListener('click', async () => {
    if (!activeProject) return;
    const panel = document.getElementById('backupsPanel');
    if (!panel) return;
    panel.style.display = panel.style.display === 'none' ? '' : 'none';
    const newPanel = document.getElementById('newRacePanel');
    if (newPanel) newPanel.style.display = 'none';
    if (panel.style.display === '') await loadBackups();
});

async function loadBackups() {
    const data = await api(`/api/project/${encodeURIComponent(activeProject.name)}/backups`);
    const body = document.getElementById('backupsBody');
    body.innerHTML = '';

    if (data.backups.length === 0) {
        body.innerHTML = '<tr><td colspan="2">Henüz yedek yok.</td></tr>';
        return;
    }

    data.backups.forEach(path => {
        const filename = path.split(/[/\\]/).pop();
        const row = document.createElement('tr');
        row.innerHTML = `<td>${filename}</td><td><button class="btn btn-warning btn-restore" data-file="${filename}">Geri Yükle</button></td>`;
        body.appendChild(row);
    });

    body.querySelectorAll('.btn-restore').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!await dialogs.confirm(`"${btn.dataset.file}" yedeği geri yüklensin mi? Mevcut veriler üzerine yazılacak.`)) return;
            try {
                await api(`/api/project/${encodeURIComponent(activeProject.name)}/restore`, {
                    method: 'POST',
                    body: JSON.stringify({ backup_filename: btn.dataset.file }),
                });
                await dialogs.alert('Yedek geri yüklendi.');
                window.location.reload();
            } catch (e) { await dialogs.alert(e.message); }
        });
    });
}

// --- Category CRUD ---

function fillCategoryForm(cat) {
    if (!cat) return;
    document.getElementById('cat_edit_id').value = cat.id;
    document.getElementById('cat_name').value = cat.name || '';
    document.getElementById('cat_start_time').value = cat.start_time || '';
    document.getElementById('cat_start_interval').value = cat.start_interval || 0;

    const pointsVal = cat.points_scale || cat.points || '';
    const pointsScaleInput = document.getElementById('cat_points_scale');
    if (pointsScaleInput) pointsScaleInput.value = pointsVal;

    const isLap = getIsLapRace();
    if (document.getElementById('cat_laps')) {
        document.getElementById('cat_laps').value = cat.number_of_laps || cat.laps || 1;
    }
    if (document.getElementById('cat_lap_distance_km')) {
        document.getElementById('cat_lap_distance_km').value = cat.lap_distance_km !== null && cat.lap_distance_km !== undefined ? cat.lap_distance_km : '';
    }
    if (document.getElementById('cat_first_lap_different')) {
        document.getElementById('cat_first_lap_different').checked = Boolean(cat.first_lap_different);
    }
    if (document.getElementById('cat_first_lap_distance_km')) {
        document.getElementById('cat_first_lap_distance_km').value = cat.first_lap_distance_km !== null && cat.first_lap_distance_km !== undefined ? cat.first_lap_distance_km : '';
    }
    if (document.getElementById('cat_total_distance_km')) {
        document.getElementById('cat_total_distance_km').value = cat.total_distance_km !== null && cat.total_distance_km !== undefined ? cat.total_distance_km : '';
    }

    document.getElementById('cat_color').value = cat.color || '#4f46e5';
    document.getElementById('cat_notes').value = cat.notes || '';

    const msgEl = document.getElementById('pointsApplyMsg');
    if (msgEl) msgEl.textContent = '';

    updateCategoryFieldsVisibility(isLap);
}

function resetCategoryForm() {
    document.getElementById('category-form')?.reset();
    if (document.getElementById('cat_edit_id')) document.getElementById('cat_edit_id').value = '';
    if (document.getElementById('cat_color')) document.getElementById('cat_color').value = '#4f46e5';
    if (document.getElementById('cat_points_scale')) document.getElementById('cat_points_scale').value = '';
    if (document.getElementById('cat_first_lap_different')) {
        document.getElementById('cat_first_lap_different').checked = false;
    }

    const msgEl = document.getElementById('pointsApplyMsg');
    if (msgEl) msgEl.textContent = '';

    const isLap = getIsLapRace();
    updateCategoryFieldsVisibility(isLap);
}

function openCategoryModal(isEdit = false, catData = null) {
    const modal = document.getElementById('categoryModalOverlay');
    if (!modal) return;

    clearCategoryErrors();

    const titleEl = document.getElementById('categoryModalTitle');
    const submitBtn = document.getElementById('cat-submit-btn');
    const msgEl = document.getElementById('category-form-mesaj');

    if (msgEl) msgEl.textContent = '';

    const isLap = getIsLapRace();

    if (isEdit && catData) {
        if (titleEl) titleEl.textContent = 'Kategori Düzenle';
        if (submitBtn) submitBtn.textContent = 'Değişiklikleri Kaydet';
        fillCategoryForm(catData);
    } else {
        if (titleEl) titleEl.textContent = 'Kategori Ekle';
        if (submitBtn) submitBtn.textContent = 'Kategori Ekle';
        resetCategoryForm();
    }

    updateCategoryFieldsVisibility(isLap);

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.classList.add('active');
    });

    document.addEventListener('keydown', handleCategoryModalKeyDown);

    setTimeout(() => {
        document.getElementById('cat_name')?.focus();
    }, 80);
}

function closeCategoryModal() {
    const modal = document.getElementById('categoryModalOverlay');
    if (modal) {
        modal.classList.remove('active');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 200);
    }

    clearCategoryErrors();
    const msgEl = document.getElementById('category-form-mesaj');
    if (msgEl) msgEl.textContent = '';

    document.removeEventListener('keydown', handleCategoryModalKeyDown);
}

function handleCategoryModalKeyDown(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeCategoryModal();
    }
}

document.getElementById('btn-open-add-category-modal')?.addEventListener('click', () => {
    openCategoryModal(false);
});

document.getElementById('btnCloseCategoryModal')?.addEventListener('click', closeCategoryModal);
document.getElementById('cat-cancel-modal')?.addEventListener('click', closeCategoryModal);

document.getElementById('categoryModalOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'categoryModalOverlay') {
        closeCategoryModal();
    }
});

document.querySelectorAll('.points-presets .btn-preset').forEach(btn => {
    btn.addEventListener('click', () => {
        const presetVal = btn.dataset.preset || '';
        const input = document.getElementById('cat_points_scale');
        if (input) {
            input.value = presetVal;
            input.focus();
        }
    });
});

document.getElementById('btnApplyPointsModal')?.addEventListener('click', async () => {
    const pointsScale = document.getElementById('cat_points_scale')?.value.trim() || '';
    const msgEl = document.getElementById('pointsApplyMsg');
    if (msgEl) {
        msgEl.style.color = '#3b82f6';
        msgEl.textContent = 'Puanlar uygulanıyor...';
    }

    const catName = document.getElementById('cat_name')?.value.trim();
    if (!catName) {
        if (msgEl) {
            msgEl.style.color = '#dc2626';
            msgEl.textContent = 'Önce kategori adını giriniz.';
        }
        document.getElementById('cat_name')?.focus();
        return;
    }

    const editId = document.getElementById('cat_edit_id')?.value;
    const isLap = getIsLapRace();

    const payload = {
        name: catName,
        start_time: document.getElementById('cat_start_time')?.value || null,
        start_interval: parseInt(document.getElementById('cat_start_interval')?.value, 10) || 0,
        color: document.getElementById('cat_color')?.value,
        notes: document.getElementById('cat_notes')?.value.trim() || null,
        points_scale: pointsScale
    };

    if (isLap) {
        payload.number_of_laps = parseInt(document.getElementById('cat_laps')?.value, 10) || 1;
        payload.laps = payload.number_of_laps;
        payload.lap_distance_km = parseFloat(document.getElementById('cat_lap_distance_km')?.value) || 0;
        payload.first_lap_different = document.getElementById('cat_first_lap_different')?.checked || false;
        payload.first_lap_distance_km = payload.first_lap_different ? (parseFloat(document.getElementById('cat_first_lap_distance_km')?.value) || 0) : null;
        payload.total_distance_km = parseFloat(document.getElementById('cat_total_distance_km')?.value) || 0;
    } else {
        payload.number_of_laps = 1;
        payload.laps = 1;
        payload.lap_distance_km = null;
        payload.first_lap_different = false;
        payload.first_lap_distance_km = null;
        payload.total_distance_km = parseFloat(document.getElementById('cat_total_distance_km')?.value) || 0;
    }

    try {
        let resCat;
        if (editId) {
            resCat = await api(`/api/categories/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
            resCat = await api('/api/categories', { method: 'POST', body: JSON.stringify(payload) });
            if (resCat && resCat.id) {
                document.getElementById('cat_edit_id').value = resCat.id;
            }
        }

        if (msgEl) {
            msgEl.style.color = '#16a34a';
            msgEl.textContent = '✓ Puanlar başarıyla uygulandı!';
        }

        await loadCategories();
        await loadSummary();
        if (window.ApplicationState) await window.ApplicationState.refresh();
        if (typeof window.loadAndRenderResults === 'function') {
            await window.loadAndRenderResults();
        }
    } catch (err) {
        if (msgEl) {
            msgEl.style.color = '#dc2626';
            msgEl.textContent = err.message || 'Puanlar uygulanamadı.';
        }
    }
});

document.getElementById('category-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!validateCategoryForm()) {
        return;
    }

    const messageEl = document.getElementById('category-form-mesaj');
    if (messageEl) messageEl.textContent = '';

    const isLap = getIsLapRace();
    const editId = document.getElementById('cat_edit_id')?.value;

    const payload = {
        name: document.getElementById('cat_name')?.value.trim(),
        start_time: document.getElementById('cat_start_time')?.value || null,
        start_interval: parseInt(document.getElementById('cat_start_interval')?.value, 10) || 0,
        color: document.getElementById('cat_color')?.value,
        notes: document.getElementById('cat_notes')?.value.trim() || null,
        points_scale: document.getElementById('cat_points_scale')?.value.trim() || ''
    };

    if (isLap) {
        payload.number_of_laps = parseInt(document.getElementById('cat_laps')?.value, 10) || 1;
        payload.laps = payload.number_of_laps;
        payload.lap_distance_km = parseFloat(document.getElementById('cat_lap_distance_km')?.value) || 0;
        payload.first_lap_different = document.getElementById('cat_first_lap_different')?.checked || false;
        payload.first_lap_distance_km = payload.first_lap_different ? (parseFloat(document.getElementById('cat_first_lap_distance_km')?.value) || 0) : null;
        payload.total_distance_km = parseFloat(document.getElementById('cat_total_distance_km')?.value) || 0;
    } else {
        payload.number_of_laps = 1;
        payload.laps = 1;
        payload.lap_distance_km = null;
        payload.first_lap_different = false;
        payload.first_lap_distance_km = null;
        payload.total_distance_km = parseFloat(document.getElementById('cat_total_distance_km')?.value) || 0;
    }

    try {
        if (editId) {
            await api(`/api/categories/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
            await api('/api/categories', { method: 'POST', body: JSON.stringify(payload) });
        }
        if (messageEl) {
            messageEl.style.color = '#16a34a';
            messageEl.textContent = 'Kaydedildi.';
        }
        setTimeout(() => {
            closeCategoryModal();
        }, 150);
        await loadCategories();
        await loadSummary();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

function renderCategories() {
    const body = document.getElementById('categoryBody');
    if (!body) return;
    body.innerHTML = '';

    if (categories.length === 0) {
        body.innerHTML = '<tr><td colspan="8">Henüz kategori yok.</td></tr>';
        return;
    }

    const isLap = activeProject ? (activeProject.is_lap_race !== false) : true;

    categories.forEach(cat => {
        const numLapsDisplay = isLap ? (cat.number_of_laps || cat.laps || 1) : '-';
        const distDisplay = cat.total_distance_km ? `${parseFloat(cat.total_distance_km).toFixed(2)} km` : '-';
        const pointsDisplay = cat.points_scale || cat.points || '-';

        const row = document.createElement('tr');
        row.innerHTML = `
            <td><strong>${cat.name}</strong></td>
            <td>${numLapsDisplay}</td>
            <td>${distDisplay}</td>
            <td>${cat.start_time || '-'}</td>
            <td>${cat.start_interval}</td>
            <td><span style="display:inline-block;width:14px;height:14px;background:${cat.color};border-radius:3px;"></span></td>
            <td><span title="${pointsDisplay}">${pointsDisplay.length > 15 ? pointsDisplay.slice(0, 15) + '…' : pointsDisplay}</span></td>
            <td>
                <button class="btn-edit-category" data-id="${cat.id}">Düzenle</button>
                <button class="btn-delete-category" data-id="${cat.id}">Sil</button>
            </td>
        `;
        body.appendChild(row);
    });

    body.querySelectorAll('.btn-delete-category').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!await dialogs.confirm('Bu kategori silinsin mi? Bu kategoriye atanmış sporcular kategorisiz kalacak.')) return;
            try {
                await api(`/api/categories/${btn.dataset.id}`, { method: 'DELETE' });
                await loadCategories();
                if (window.ApplicationState) await window.ApplicationState.refresh();
            } catch (e) { await dialogs.alert(e.message); }
        });
    });

    body.querySelectorAll('.btn-edit-category').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = categories.find(c => String(c.id) === btn.dataset.id);
            openCategoryModal(true, cat);
        });
    });
}

async function loadCategories() {
    try {
        categories = await api('/api/categories');
    } catch (e) {
        categories = [];
    }
    renderCategories();
}

// --- Toolbar actions on the active race ---

document.getElementById('btnSave')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    const isLap = document.getElementById('is_lap_race')?.value === 'true';
    try {
        await api(`/api/project/${encodeURIComponent(activeProject.name)}/settings`, {
            method: 'PUT',
            body: JSON.stringify({
                race_type: document.getElementById('race_type')?.value,
                is_lap_race: isLap,
                is_time_trial: !isLap && document.getElementById('is_time_trial')?.value === 'true',
                organizer: document.getElementById('organizer')?.value,
                city: document.getElementById('city')?.value,
                race_date: document.getElementById('race_date')?.value,
                description: document.getElementById('description')?.value,
                official_left_title: document.getElementById('official_left_title')?.value.trim(),
                official_left_name: document.getElementById('official_left_name')?.value.trim(),
                official_right_title: document.getElementById('official_right_title')?.value.trim(),
                official_right_name: document.getElementById('official_right_name')?.value.trim(),
                logo_left: currentLogoLeft,
                logo_right: currentLogoRight,
            }),
        });
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await dialogs.alert('Kaydedildi.');
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnSaveAs')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    const newName = await dialogs.prompt('Mevcut yarışı yeni adla kaydet:');
    if (!newName) return;
    try {
        await api('/api/project/save-as', { method: 'POST', body: JSON.stringify({ new_name: newName }) });
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await loadProject();
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnCopy')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    const newName = await dialogs.prompt('Yarışı şu adla kopyala:');
    if (!newName) return;
    try {
        await api(`/api/project/${encodeURIComponent(activeProject.name)}/duplicate`, {
            method: 'POST',
            body: JSON.stringify({ new_name: newName }),
        });
        await dialogs.alert(`"${newName}" olarak kopyalandı.`);
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await loadOpenRaceList();
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnBackup')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    try {
        const result = await api('/api/project/backup', { method: 'POST' });
        await dialogs.alert(`Yedek oluşturuldu: ${result.backup_file}`);
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnDelete')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    if (!await dialogs.confirm(`"${activeProject.name}" yarışı kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`)) return;
    try {
        await api(`/api/project/${encodeURIComponent(activeProject.name)}`, { method: 'DELETE' });
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await loadProject();
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnSettings')?.addEventListener('click', () => {
    document.getElementById('race_name')?.scrollIntoView({ behavior: 'smooth' });
});
document.getElementById('btnPublish')?.addEventListener('click', async () => {
    await dialogs.alert('Canlı yayın ayarları henüz uygulanmadı.');
});

function iconizeToolbar() {
    iconizeButton('btnNew', 'plus');
    iconizeButton('btnSave', 'save');
    iconizeButton('btnSaveAs', 'save');
    iconizeButton('btnCopy', 'copy');
    iconizeButton('btnBackup', 'archive');
    iconizeButton('btnShowBackups', 'restore');
    iconizeButton('btnDelete', 'trash');
    iconizeButton('btnSettings', 'settings');
    iconizeButton('btnPublish', 'upload');
    iconizeButton('cat-submit-btn', 'plus');
}
iconizeToolbar();

loadProject();
