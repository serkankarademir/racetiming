// Race Manager: Complete race lifecycle management, New/Edit Race modal,
// category management, native file dialogs for .umut packages, and live synchronization.

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const CATEGORY_PALETTE = [
    '#2563eb', // Royal Blue
    '#16a34a', // Emerald Green
    '#ea580c', // Vivid Orange
    '#9333ea', // Purple
    '#0891b2', // Teal / Cyan
    '#e11d48', // Rose Red
    '#d97706', // Amber Gold
    '#4f46e5', // Indigo
    '#059669', // Mint / Jade
    '#c026d3', // Fuchsia / Magenta
    '#0284c7', // Sky Blue
    '#dc2626', // Crimson Red
    '#65a30d', // Lime
    '#7c3aed', // Deep Violet
    '#0d9488', // Dark Teal
    '#ca8a04'  // Golden Ochre
];

function getNextCategoryColor(existingCats = []) {
    const used = new Set((existingCats || []).map(c => (c.color || '').toLowerCase().trim()).filter(Boolean));
    for (const col of CATEGORY_PALETTE) {
        if (!used.has(col.toLowerCase())) {
            return col;
        }
    }
    const count = (existingCats || []).length;
    if (count < CATEGORY_PALETTE.length * 2) {
        return CATEGORY_PALETTE[count % CATEGORY_PALETTE.length];
    }
    const h = Math.round((count * 137.508) % 360);
    const s = 0.70, l = 0.48;
    const a = s * Math.min(l, 1 - l);
    const f = n => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

let activeProject = null;
let categories = [];
let modalLogoLeft = null;
let modalLogoRight = null;
window._activeSaveHandle = null;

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

function updateModalLogoUI(side) {
    const dataUrl = side === 'left' ? modalLogoLeft : modalLogoRight;
    const container = document.getElementById(`modal_logo_${side}_container`);
    const preview = document.getElementById(`modal_logo_${side}_preview`);
    if (dataUrl) {
        if (preview) preview.src = dataUrl;
        if (container) container.style.display = 'flex';
    } else {
        if (preview) preview.src = '';
        if (container) container.style.display = 'none';
    }
}

document.getElementById('btn_modal_choose_logo_left')?.addEventListener('click', () => {
    document.getElementById('modal_logo_left_file')?.click();
});
document.getElementById('btn_modal_choose_logo_right')?.addEventListener('click', () => {
    document.getElementById('modal_logo_right_file')?.click();
});

document.getElementById('modal_logo_left_file')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
        processImageFile(file, (dataUrl) => {
            modalLogoLeft = dataUrl;
            updateModalLogoUI('left');
        });
    }
});
document.getElementById('modal_logo_right_file')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
        processImageFile(file, (dataUrl) => {
            modalLogoRight = dataUrl;
            updateModalLogoUI('right');
        });
    }
});

document.getElementById('btn_modal_remove_logo_left')?.addEventListener('click', () => {
    modalLogoLeft = null;
    updateModalLogoUI('left');
    const input = document.getElementById('modal_logo_left_file');
    if (input) input.value = '';
});
document.getElementById('btn_modal_remove_logo_right')?.addEventListener('click', () => {
    modalLogoRight = null;
    updateModalLogoUI('right');
    const input = document.getElementById('modal_logo_right_file');
    if (input) input.value = '';
});

window.clientTZ = window.clientTZ || ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC');
var clientTZ = window.clientTZ;
if (typeof document !== 'undefined') {
    document.cookie = `app_timezone=${encodeURIComponent(clientTZ)}; path=/; max-age=31536000`;
}

async function api(path, options = {}) {
    const headers = {
        'Content-Type': 'application/json',
        'X-Timezone': clientTZ,
        ...(options.headers || {})
    };
    const res = await fetch(path, {
        ...options,
        headers
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request to ${path} failed`);
    return data;
}

function getIsLapRace() {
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
    const errorEls = document.querySelectorAll('.category-modal .field-error-msg');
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

// --- Modern Race Modal: Create & Edit ---
let isEditingRace = false;
let isRaceConfigModalOpen = false;

function handleRaceConfigModalKeyDown(e) {
    if (e.key === 'Escape') {
        e.preventDefault();
        closeRaceConfigModal();
    }
}

function openRaceConfigModal(isEdit = false) {
    isEditingRace = isEdit;
    isRaceConfigModalOpen = true;
    const modal = document.getElementById('raceConfigModalOverlay');
    if (!modal) return;

    const titleEl = document.getElementById('raceConfigModalTitle');
    const subtitleEl = document.getElementById('raceConfigModalSubtitle');
    const submitBtn = document.getElementById('btnSubmitRaceConfigModal');
    const msgEl = document.getElementById('race-config-form-mesaj');
    const errName = document.getElementById('err_modal_race_name');

    if (msgEl) msgEl.textContent = '';
    if (errName) errName.textContent = '';
    document.getElementById('modal_race_name')?.classList.remove('has-error');

    const isLapSelect = document.getElementById('modal_is_lap_race');
    const ttGroup = document.getElementById('modal_time_trial_group');
    const ttSelect = document.getElementById('modal_is_time_trial');
    const subcatCheckbox = document.getElementById('modal_has_subcategories');

    if (isEdit && activeProject) {
        if (titleEl) titleEl.textContent = 'Yarış Bilgilerini Düzenle';
        if (subtitleEl) subtitleEl.textContent = 'Aktif yarışın ayarlarını, formatını ve görevlilerini güncelleyin.';
        if (submitBtn) submitBtn.textContent = 'Değişiklikleri Kaydet';

        document.getElementById('modal_race_name').value = activeProject.name || '';
        document.getElementById('modal_race_type').value = activeProject.race_type || '';
        const isLap = activeProject.is_lap_race !== false;
        if (isLapSelect) isLapSelect.value = isLap ? 'true' : 'false';
        if (ttSelect) ttSelect.value = activeProject.is_time_trial ? 'true' : 'false';
        if (ttGroup) ttGroup.style.display = isLap ? 'none' : 'block';
        if (subcatCheckbox) subcatCheckbox.checked = Boolean(activeProject.has_subcategories);

        document.getElementById('modal_race_date').value = activeProject.race_date || '';
        document.getElementById('modal_start_time').value = activeProject.start_time || '';
        document.getElementById('modal_organizer').value = activeProject.organizer || '';
        document.getElementById('modal_city').value = activeProject.city || '';
        document.getElementById('modal_description').value = activeProject.description || '';

        document.getElementById('modal_official_left_title').value = activeProject.official_left_title || 'Finiş Hakemi';
        document.getElementById('modal_official_left_name').value = activeProject.official_left_name || '';
        const rightTitleVal = activeProject.official_right_title;
        document.getElementById('modal_official_right_title').value = (!rightTitleVal || rightTitleVal === 'Baş Hakem') ? 'Yarış Komiseri' : rightTitleVal;
        document.getElementById('modal_official_right_name').value = activeProject.official_right_name || '';

        modalLogoLeft = activeProject.logo_left || null;
        modalLogoRight = activeProject.logo_right || null;
    } else {
        if (titleEl) titleEl.textContent = 'Yeni Yarış Oluştur';
        if (subtitleEl) subtitleEl.textContent = 'Yeni bir yarış için temel bilgileri ve ayarları yapılandırın.';
        if (submitBtn) submitBtn.textContent = 'Kaydet / Oluştur';

        document.getElementById('modal_race_name').value = '';
        document.getElementById('modal_race_type').value = 'MTB';
        if (isLapSelect) isLapSelect.value = 'true';
        if (ttSelect) ttSelect.value = 'false';
        if (ttGroup) ttGroup.style.display = 'none';
        if (subcatCheckbox) subcatCheckbox.checked = false;

        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const today = `${year}-${month}-${day}`;
        document.getElementById('modal_race_date').value = today;
        document.getElementById('modal_start_time').value = '09:00';
        document.getElementById('modal_organizer').value = '';
        document.getElementById('modal_city').value = '';
        document.getElementById('modal_description').value = '';

        document.getElementById('modal_official_left_title').value = 'Finiş Hakemi';
        document.getElementById('modal_official_left_name').value = '';
        document.getElementById('modal_official_right_title').value = 'Yarış Komiseri';
        document.getElementById('modal_official_right_name').value = '';

        modalLogoLeft = null;
        modalLogoRight = null;
    }

    updateModalLogoUI('left');
    updateModalLogoUI('right');

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.classList.add('active');
    });

    document.addEventListener('keydown', handleRaceConfigModalKeyDown);

    setTimeout(() => {
        document.getElementById('modal_race_name')?.focus();
    }, 80);
}

function closeRaceConfigModal() {
    isRaceConfigModalOpen = false;
    isEditingRace = false;
    const modal = document.getElementById('raceConfigModalOverlay');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }

    const msgEl = document.getElementById('race-config-form-mesaj');
    const errName = document.getElementById('err_modal_race_name');
    if (msgEl) msgEl.textContent = '';
    if (errName) errName.textContent = '';
    document.getElementById('modal_race_name')?.classList.remove('has-error');

    document.removeEventListener('keydown', handleRaceConfigModalKeyDown);
}

document.getElementById('modal_is_lap_race')?.addEventListener('change', (e) => {
    const isLap = e.target.value === 'true';
    const ttGroup = document.getElementById('modal_time_trial_group');
    if (ttGroup) ttGroup.style.display = isLap ? 'none' : 'block';
});

document.getElementById('btnCloseRaceConfigModal')?.addEventListener('click', closeRaceConfigModal);
document.getElementById('btnCancelRaceConfigModal')?.addEventListener('click', closeRaceConfigModal);

document.getElementById('race-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameVal = document.getElementById('modal_race_name')?.value.trim();
    const errName = document.getElementById('err_modal_race_name');
    const msgEl = document.getElementById('race-config-form-mesaj');
    if (msgEl) msgEl.textContent = '';
    if (errName) errName.textContent = '';

    if (!nameVal) {
        if (errName) errName.textContent = 'Yarış adı zorunludur.';
        document.getElementById('modal_race_name')?.classList.add('has-error');
        return;
    }

    const isLap = document.getElementById('modal_is_lap_race')?.value === 'true';
    const isTT = !isLap && document.getElementById('modal_is_time_trial')?.value === 'true';
    const hasSubcats = document.getElementById('modal_has_subcategories')?.checked || false;

    const payload = {
        name: nameVal,
        race_type: document.getElementById('modal_race_type')?.value.trim() || '',
        is_lap_race: isLap,
        is_time_trial: isTT,
        has_subcategories: hasSubcats,
        race_date: document.getElementById('modal_race_date')?.value || '',
        start_time: document.getElementById('modal_start_time')?.value || '',
        organizer: document.getElementById('modal_organizer')?.value.trim() || '',
        city: document.getElementById('modal_city')?.value.trim() || '',
        description: document.getElementById('modal_description')?.value.trim() || '',
        official_left_title: document.getElementById('modal_official_left_title')?.value.trim() || 'Finiş Hakemi',
        official_left_name: document.getElementById('modal_official_left_name')?.value.trim() || '',
        official_right_title: document.getElementById('modal_official_right_title')?.value.trim() || 'Yarış Komiseri',
        official_right_name: document.getElementById('modal_official_right_name')?.value.trim() || '',
        logo_left: modalLogoLeft,
        logo_right: modalLogoRight
    };

    try {
        if (isEditingRace && activeProject) {
            const oldName = activeProject.name;
            await api(`/api/project/${encodeURIComponent(oldName)}/settings`, {
                method: 'PUT',
                body: JSON.stringify(payload)
            });
        } else {
            await api('/api/project/create', {
                method: 'POST',
                body: JSON.stringify(payload)
            });
        }

        if (window.ApplicationState) await window.ApplicationState.refresh();
        closeRaceConfigModal();
        await loadProject();
    } catch (err) {
        if (msgEl) {
            msgEl.style.color = '#dc2626';
            msgEl.textContent = err.message;
        }
    }
});

// Update UI according to active project presence
function fillRaceForm(project) {
    const emptyState = document.getElementById('emptyRaceState');
    const activeState = document.getElementById('activeRaceState');

    if (!project) {
        if (emptyState) emptyState.style.display = 'block';
        if (activeState) activeState.style.display = 'none';
        return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (activeState) activeState.style.display = 'block';

    const setDisplay = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val || '-';
    };

    setDisplay('display_race_name', project.name);
    setDisplay('display_race_type_badge', project.race_type || 'Yarış');
    
    let dateTimeStr = project.race_date || '-';
    if (project.start_time) dateTimeStr += ` (${project.start_time})`;
    setDisplay('display_race_date_time', dateTimeStr);

    let formatStr = 'Turlu Yarış';
    if (project.is_lap_race === false) {
        formatStr = project.is_time_trial ? 'Zamana Karşı (Tek Geçiş)' : 'Toplu Çıkış (Tek Geçiş)';
    }
    setDisplay('display_race_format', formatStr);
    setDisplay('display_has_subcategories', project.has_subcategories ? 'Var' : 'Yok');

    setDisplay('display_organizer', project.organizer || '-');
    setDisplay('display_city', project.city || '-');

    const descContainer = document.getElementById('display_description_container');
    const descEl = document.getElementById('display_description');
    if (project.description && project.description.trim()) {
        if (descContainer) descContainer.style.display = 'block';
        if (descEl) descEl.textContent = project.description;
    } else {
        if (descContainer) descContainer.style.display = 'none';
    }

    setDisplay('display_official_left_title', project.official_left_title || 'Finiş Hakemi');
    setDisplay('display_official_left_name', project.official_left_name || '-');
    const rightTitleDisplay = project.official_right_title;
    setDisplay('display_official_right_title', (!rightTitleDisplay || rightTitleDisplay === 'Baş Hakem') ? 'Yarış Komiseri' : rightTitleDisplay);
    setDisplay('display_official_right_name', project.official_right_name || '-');

    // Logos display
    const logosContainer = document.getElementById('display_logos_container');
    const leftLogoContainer = document.getElementById('logo_left_container');
    const leftLogoPreview = document.getElementById('logo_left_preview');
    const rightLogoContainer = document.getElementById('logo_right_container');
    const rightLogoPreview = document.getElementById('logo_right_preview');

    let hasAnyLogo = false;
    if (project.logo_left) {
        hasAnyLogo = true;
        if (leftLogoPreview) leftLogoPreview.src = project.logo_left;
        if (leftLogoContainer) leftLogoContainer.style.display = 'flex';
    } else {
        if (leftLogoContainer) leftLogoContainer.style.display = 'none';
    }

    if (project.logo_right) {
        hasAnyLogo = true;
        if (rightLogoPreview) rightLogoPreview.src = project.logo_right;
        if (rightLogoContainer) rightLogoContainer.style.display = 'flex';
    } else {
        if (rightLogoContainer) rightLogoContainer.style.display = 'none';
    }

    if (logosContainer) {
        logosContainer.style.display = hasAnyLogo ? 'block' : 'none';
    }
}

async function loadSummary() {
    const summaryRace = document.getElementById('summaryRace');
    if (summaryRace) summaryRace.textContent = activeProject ? activeProject.name : '-';
    const filePathEl = document.getElementById('summaryFilePath');
    if (filePathEl) {
        filePathEl.textContent = activeProject && activeProject.active_file_path ? activeProject.active_file_path : (activeProject ? 'Henüz .umut dosyasına kaydedilmedi' : '-');
    }
    const summaryCategory = document.getElementById('summaryCategory');
    if (summaryCategory) summaryCategory.textContent = categories.length;

    try {
        const athletes = activeProject ? await api('/api/athletes') : [];
        const summaryAthlete = document.getElementById('summaryAthlete');
        if (summaryAthlete) summaryAthlete.textContent = athletes.length;
    } catch (e) {
        const summaryAthlete = document.getElementById('summaryAthlete');
        if (summaryAthlete) summaryAthlete.textContent = '0';
    }

    try {
        const results = activeProject ? await api('/api/results/overall') : [];
        const totalLaps = results.reduce((sum, r) => sum + (r.laps_completed || 0), 0);
        const summaryLap = document.getElementById('summaryLap');
        if (summaryLap) summaryLap.textContent = totalLaps;
    } catch (e) {
        const summaryLap = document.getElementById('summaryLap');
        if (summaryLap) summaryLap.textContent = '0';
    }
}

async function loadProject() {
    try {
        const data = await api('/api/project');
        activeProject = data.active;
    } catch (e) {
        activeProject = null;
    }

    const hasProject = !!activeProject;
    const setDisabled = (id, dis) => {
        const el = document.getElementById(id);
        if (el) el.disabled = dis;
    };
    setDisabled('btnEditRace', !hasProject);
    setDisabled('btnSave', !hasProject);
    setDisabled('btnSaveAs', !hasProject);
    setDisabled('btnCopy', !hasProject);
    setDisabled('btnBackup', !hasProject);
    setDisabled('btnShowBackups', !hasProject);
    setDisabled('btnDelete', !hasProject);
    setDisabled('btn-open-add-category-modal', !hasProject);

    fillRaceForm(activeProject);

    const statusEl = document.getElementById('summaryStatus');
    if (statusEl) {
        statusEl.textContent = hasProject ? 'Açık' : 'Açık yarış yok';
    }

    await loadCategories();
    await loadSummary();
    await loadOpenRaceList();
}

// --- Open Race list & .umut File Handlers ---

async function handleUmutFileSelect(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.umut')) {
        await dialogs.alert('Lütfen geçerli bir .umut yarışı dosyası seçin.');
        return;
    }
    const formData = new FormData();
    formData.append('file', file);
    try {
        const res = await fetch('/api/project/open-umut', {
            method: 'POST',
            body: formData,
            headers: { 'X-Timezone': typeof clientTZ !== 'undefined' ? clientTZ : ((typeof Intl !== 'undefined' && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC') }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Dosya açılamadı.');
        await dialogs.alert(`'${data.active.name}' yarışı başarıyla yüklendi.`);
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await loadProject();
    } catch (e) {
        await dialogs.alert(e.message);
    }
}

document.getElementById('btnOpenUmut')?.addEventListener('click', () => {
    document.getElementById('umutToolbarFileInput')?.click();
});
document.getElementById('btnOpenUmutFile')?.addEventListener('click', () => {
    document.getElementById('umutFileInput')?.click();
});
document.getElementById('btnEmptyStateOpenUmut')?.addEventListener('click', () => {
    document.getElementById('umutFileInput')?.click();
});

document.getElementById('umutToolbarFileInput')?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
        handleUmutFileSelect(e.target.files[0]);
        e.target.value = '';
    }
});
document.getElementById('umutFileInput')?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
        handleUmutFileSelect(e.target.files[0]);
        e.target.value = '';
    }
});

async function loadOpenRaceList() {
    const data = await api('/api/project');
    const body = document.getElementById('raceList');
    if (!body) return;
    body.innerHTML = '';

    if (!data.projects || data.projects.length === 0) {
        body.innerHTML = '<tr><td colspan="2">Henüz yarış yok - oluşturmak için Yeni\'yi kullanın.</td></tr>';
        return;
    }

    data.projects.forEach(name => {
        const row = document.createElement('tr');
        const isActive = activeProject && activeProject.name === name;
        const filePath = (isActive && activeProject.active_file_path) ? activeProject.active_file_path : '';
        row.innerHTML = `
            <td>
                <div><strong>${escapeHtml(name)}</strong>${isActive ? ' <span style="background:#0284c7; color:#fff; font-size:10px; padding:2px 6px; border-radius:4px;">AÇIK</span>' : ''}</div>
                ${filePath ? `<div style="font-size:11px; color:#6b7280; word-break:break-all; margin-top:2px;">${escapeHtml(filePath)}</div>` : ''}
            </td>
            <td style="white-space:nowrap; text-align:right;">
                <button class="btn btn-primary btn-open-race" data-name="${escapeHtml(name)}" ${isActive ? 'disabled' : ''}>Aç</button>
                <button class="btn btn-danger btn-delete-race" data-name="${escapeHtml(name)}">Sil</button>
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

// Bind New and Edit buttons
document.getElementById('btnNew')?.addEventListener('click', () => {
    openRaceConfigModal(false);
});
document.getElementById('btnEmptyStateNewRace')?.addEventListener('click', () => {
    openRaceConfigModal(false);
});
document.getElementById('btnEditRace')?.addEventListener('click', () => {
    if (!activeProject) return;
    openRaceConfigModal(true);
});
document.getElementById('btnEditRaceDetails')?.addEventListener('click', () => {
    if (!activeProject) return;
    openRaceConfigModal(true);
});

// --- Backups / Restore ---

document.getElementById('btnShowBackups')?.addEventListener('click', async () => {
    if (!activeProject) return;
    const panel = document.getElementById('backupsPanel');
    if (!panel) return;
    panel.style.display = panel.style.display === 'none' ? '' : 'none';
    if (panel.style.display === '') await loadBackups();
});

async function loadBackups() {
    if (!activeProject) return;
    const data = await api(`/api/project/${encodeURIComponent(activeProject.name)}/backups`);
    const body = document.getElementById('backupsBody');
    if (!body) return;
    body.innerHTML = '';

    if (!data.backups || data.backups.length === 0) {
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

    document.getElementById('cat_color').value = cat.color || getNextCategoryColor(categories);
    document.getElementById('cat_notes').value = cat.notes || '';

    updateCategoryFieldsVisibility(isLap);
}

function resetCategoryForm() {
    document.getElementById('category-form')?.reset();
    if (document.getElementById('cat_edit_id')) document.getElementById('cat_edit_id').value = '';
    if (document.getElementById('cat_color')) document.getElementById('cat_color').value = getNextCategoryColor(categories);
    if (document.getElementById('cat_first_lap_different')) {
        document.getElementById('cat_first_lap_different').checked = false;
    }

    const isLap = getIsLapRace();
    updateCategoryFieldsVisibility(isLap);
}

function updateCategoryModalTypeUI() {
    const hasSubcats = Boolean(activeProject && activeProject.has_subcategories);
    const allowSubcats = hasSubcats || (categories && categories.length > 0);
    const typeGroup = document.getElementById('cat_type_selection_group');
    const parentGroup = document.getElementById('cat_parent_selection_group');
    const startSection = document.getElementById('cat_start_section');
    const distSection = document.getElementById('cat_distance_section');
    const colorSection = document.getElementById('cat_color_notes_section');
    const nameLabel = document.getElementById('cat_name_label');
    const submitBtn = document.getElementById('cat-submit-btn');

    if (!allowSubcats) {
        if (typeGroup) typeGroup.style.display = 'none';
        if (parentGroup) parentGroup.style.display = 'none';
        if (startSection) startSection.style.display = 'block';
        if (distSection) distSection.style.display = 'block';
        if (colorSection) colorSection.style.display = 'block';
        if (nameLabel) nameLabel.textContent = 'Kategori Adı *';
        return;
    }

    if (typeGroup) typeGroup.style.display = 'block';

    const isSub = document.getElementById('modal_cat_type_sub')?.checked;
    if (isSub) {
        if (parentGroup) parentGroup.style.display = 'block';
        if (startSection) startSection.style.display = 'none';
        if (distSection) distSection.style.display = 'none';
        if (colorSection) colorSection.style.display = 'none';
        if (nameLabel) nameLabel.textContent = 'Alt Kategori Adı *';
        if (submitBtn) submitBtn.textContent = 'Alt Kategoriyi Kaydet';

        // Populate parent dropdown
        const parentSelect = document.getElementById('cat_parent_id');
        if (parentSelect && categories && categories.length > 0) {
            parentSelect.innerHTML = categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
        }
    } else {
        if (parentGroup) parentGroup.style.display = 'none';
        if (startSection) startSection.style.display = 'block';
        if (distSection) distSection.style.display = 'block';
        if (colorSection) colorSection.style.display = 'block';
        if (nameLabel) nameLabel.textContent = allowSubcats ? 'Ana Kategori Adı *' : 'Kategori Adı *';
        if (submitBtn) submitBtn.textContent = 'Ana Kategoriyi Kaydet';
    }
}

// Add radio change listener for category type in modal
document.querySelectorAll('input[name="modal_cat_type"]').forEach(r => {
    r.addEventListener('change', () => {
        clearCategoryErrors();
        updateCategoryModalTypeUI();
    });
});

let isCategoryModalOpen = false;

function openCategoryModal(isEdit = false, catData = null) {
    if (!activeProject) {
        dialogs.alert('Önce bir yarış oluşturmalı veya açmalısınız.');
        return;
    }
    const modal = document.getElementById('categoryModalOverlay');
    if (!modal) return;

    isCategoryModalOpen = true;
    clearCategoryErrors();

    const titleEl = document.getElementById('categoryModalTitle');
    const submitBtn = document.getElementById('cat-submit-btn');
    const msgEl = document.getElementById('category-form-mesaj');
    const hasSubcats = Boolean(activeProject && activeProject.has_subcategories);
    const allowSubcats = hasSubcats;
    const typeGroup = document.getElementById('cat_type_selection_group');

    if (msgEl) msgEl.textContent = '';

    const isLap = getIsLapRace();

    if (isEdit && catData) {
        if (titleEl) titleEl.textContent = hasSubcats ? 'Ana Kategori Düzenle' : 'Kategori Düzenle';
        if (submitBtn) submitBtn.textContent = 'Değişiklikleri Kaydet';
        if (typeGroup) typeGroup.style.display = 'none';
        fillCategoryForm(catData);
    } else {
        if (titleEl) titleEl.textContent = allowSubcats ? 'Kategori / Alt Kategori Ekle' : 'Kategori Ekle';
        if (submitBtn) submitBtn.textContent = 'Kaydet';
        if (typeGroup) typeGroup.style.display = allowSubcats ? 'block' : 'none';
        const mainRadio = document.getElementById('modal_cat_type_main');
        if (mainRadio) mainRadio.checked = true;
        resetCategoryForm();
    }

    updateCategoryFieldsVisibility(isLap);
    updateCategoryModalTypeUI();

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
    isCategoryModalOpen = false;
    const modal = document.getElementById('categoryModalOverlay');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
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

document.getElementById('category-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const isSub = Boolean(activeProject && activeProject.has_subcategories) && document.getElementById('modal_cat_type_sub')?.checked;
    const messageEl = document.getElementById('category-form-mesaj');
    if (messageEl) messageEl.textContent = '';

    if (isSub) {
        // Save as Subcategory under parent
        const parentId = document.getElementById('cat_parent_id')?.value;
        const nameVal = document.getElementById('cat_name')?.value.trim();
        if (!parentId) {
            showCategoryFieldError('cat_parent_id', 'Lütfen bir ana kategori seçin.');
            return;
        }
        if (!nameVal) {
            showCategoryFieldError('cat_name', 'Alt kategori adı zorunludur.');
            return;
        }

        try {
            await api(`/api/categories/${parentId}/subcategories`, {
                method: 'POST',
                body: JSON.stringify({ name: nameVal })
            });

            if (messageEl) {
                messageEl.style.color = '#16a34a';
                messageEl.textContent = 'Alt kategori kaydedildi.';
            }
            setTimeout(() => { closeCategoryModal(); }, 150);
            await loadCategories();
            await loadSummary();
            if (window.ApplicationState) await window.ApplicationState.refresh();
        } catch (err) {
            if (messageEl) {
                messageEl.style.color = '#dc2626';
                messageEl.textContent = err.message;
            }
        }
        return;
    }

    if (!validateCategoryForm()) {
        return;
    }

    const isLap = getIsLapRace();
    const editId = document.getElementById('cat_edit_id')?.value;

    const payload = {
        name: document.getElementById('cat_name')?.value.trim(),
        start_time: document.getElementById('cat_start_time')?.value || null,
        start_interval: parseInt(document.getElementById('cat_start_interval')?.value, 10) || 0,
        color: document.getElementById('cat_color')?.value,
        notes: document.getElementById('cat_notes')?.value.trim() || null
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

let isSubcategoryModalOpen = false;

function openSubcategoryModal(categoryId, isEdit = false, subcatData = null) {
    if (!categories || categories.length === 0) {
        dialogs.alert('Alt kategori ekleyebilmek için önce en az bir ana kategori eklemelisiniz.');
        return;
    }

    const defaultParent = categories.find(c => String(c.id) === String(categoryId)) || categories[0];
    const modal = document.getElementById('subcategoryModalOverlay');
    if (!modal) return;

    isSubcategoryModalOpen = true;

    // Populate parent dropdown
    const parentSelect = document.getElementById('subcat_parent_id');
    if (parentSelect) {
        parentSelect.innerHTML = categories.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
        parentSelect.value = defaultParent.id;
    }

    const origParentInput = document.getElementById('subcat_original_parent_id');
    if (origParentInput) origParentInput.value = defaultParent.id;

    document.getElementById('subcategoryModalSubtitle').textContent = `Ana Kategori: ${defaultParent.name}`;

    const titleEl = document.getElementById('subcategoryModalTitle');
    const nameInput = document.getElementById('subcat_name');
    const editIdInput = document.getElementById('subcat_edit_id');
    const msgEl = document.getElementById('subcategory-form-mesaj');
    const errEl = document.getElementById('err_subcat_name');

    if (msgEl) msgEl.textContent = '';
    if (errEl) errEl.textContent = '';
    nameInput?.classList.remove('has-error');

    if (isEdit && subcatData) {
        if (titleEl) titleEl.textContent = 'Alt Kategori Düzenle';
        if (editIdInput) editIdInput.value = subcatData.id;
        if (nameInput) nameInput.value = subcatData.name || '';
    } else {
        if (titleEl) titleEl.textContent = 'Alt Kategori Ekle';
        if (editIdInput) editIdInput.value = '';
        if (nameInput) nameInput.value = '';
    }

    modal.style.display = 'flex';
    requestAnimationFrame(() => {
        modal.classList.add('active');
    });

    setTimeout(() => {
        nameInput?.focus();
    }, 80);
}

function closeSubcategoryModal() {
    isSubcategoryModalOpen = false;
    const modal = document.getElementById('subcategoryModalOverlay');
    if (modal) {
        modal.classList.remove('active');
        modal.style.display = 'none';
    }
}

document.getElementById('btnCloseSubcategoryModal')?.addEventListener('click', closeSubcategoryModal);
document.getElementById('subcat-cancel-modal')?.addEventListener('click', closeSubcategoryModal);

document.getElementById('subcategory-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parentId = document.getElementById('subcat_parent_id')?.value;
    const origParentId = document.getElementById('subcat_original_parent_id')?.value || parentId;
    const editId = document.getElementById('subcat_edit_id')?.value;
    const nameInput = document.getElementById('subcat_name');
    const nameVal = nameInput?.value.trim();
    const errEl = document.getElementById('err_subcat_name');
    const errParentEl = document.getElementById('err_subcat_parent_id');
    const msgEl = document.getElementById('subcategory-form-mesaj');

    if (errEl) errEl.textContent = '';
    if (errParentEl) errParentEl.textContent = '';
    if (msgEl) msgEl.textContent = '';

    if (!parentId) {
        if (errParentEl) errParentEl.textContent = 'Ana kategori seçimi zorunludur.';
        return;
    }

    if (!nameVal) {
        if (errEl) errEl.textContent = 'Alt kategori adı zorunludur.';
        nameInput?.classList.add('has-error');
        return;
    }

    try {
        if (editId) {
            await api(`/api/categories/${origParentId}/subcategories/${editId}`, {
                method: 'PUT',
                body: JSON.stringify({ name: nameVal, new_parent_id: parentId })
            });
        } else {
            await api(`/api/categories/${parentId}/subcategories`, {
                method: 'POST',
                body: JSON.stringify({ name: nameVal })
            });
        }

        closeSubcategoryModal();
        await loadCategories();
        if (window.ApplicationState) await window.ApplicationState.refresh();
    } catch (err) {
        if (msgEl) {
            msgEl.style.color = '#dc2626';
            msgEl.textContent = err.message;
        }
    }
});

function renderCategories() {
    const body = document.getElementById('categoryBody');
    if (!body) return;
    body.innerHTML = '';

    if (!categories || categories.length === 0) {
        body.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:18px;">Henüz kategori eklenmedi. Kategori eklemek için yukarıdaki "+ Kategori Ekle" butonunu kullanın.</td></tr>';
        return;
    }

    const isLap = activeProject ? (activeProject.is_lap_race !== false) : true;
    const hasSubcategories = Boolean(activeProject && activeProject.has_subcategories);

    categories.forEach(cat => {
        const numLapsDisplay = isLap ? (cat.number_of_laps || cat.laps || 1) : '-';
        const distDisplay = cat.total_distance_km ? `${parseFloat(cat.total_distance_km).toFixed(2)} km` : '-';
        const subList = Array.isArray(cat.subcategories) ? cat.subcategories : [];

        // Main Category Row
        const row = document.createElement('tr');
        row.className = hasSubcategories ? 'category-main-row' : '';
        row.style.background = hasSubcategories ? 'var(--bg-surface, #ffffff)' : '';
        const catColor = escapeHtml(cat.color || '#3b82f6');
        row.innerHTML = `
            <td>
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="display:inline-block; width:12px; height:12px; background:${catColor}; border-radius:3px; flex-shrink:0;"></span>
                    <strong style="font-size:0.95rem; color:var(--text-primary);">${escapeHtml(cat.name)}</strong>
                    ${hasSubcategories ? `<span style="font-size:0.72rem; background:var(--accent-soft, rgba(79,70,229,0.1)); color:var(--accent, #4f46e5); padding:1px 6px; border-radius:4px; font-weight:600;">Ana Kategori</span>` : ''}
                </div>
            </td>
            <td><strong>${numLapsDisplay}</strong></td>
            <td><strong>${distDisplay}</strong></td>
            <td>${cat.start_time || '-'}</td>
            <td>${cat.start_interval || 0}</td>
            <td><span style="display:inline-block;width:14px;height:14px;background:${catColor};border-radius:3px;"></span></td>
            <td style="white-space:nowrap; text-align:right;">
                ${hasSubcategories ? `<button class="btn btn-sm btn-outline btn-add-subcat" data-cat-id="${cat.id}" title="Bu kategoriye alt kategori ekle" style="margin-right:4px;">+ Alt Kategori</button>` : ''}
                <button class="btn btn-sm btn-secondary btn-edit-category" data-id="${cat.id}">Düzenle</button>
                <button class="btn btn-sm btn-danger btn-delete-category" data-id="${cat.id}">Sil</button>
            </td>
        `;
        body.appendChild(row);

        // Subcategory Child Rows (when subcategories enabled)
        if (hasSubcategories) {
            if (subList.length === 0) {
                const emptySubRow = document.createElement('tr');
                emptySubRow.className = 'subcategory-empty-row';
                emptySubRow.style.background = 'var(--bg-surface-2, rgba(248,250,252,0.6))';
                emptySubRow.innerHTML = `
                    <td colspan="7" style="padding: 6px 12px 6px 36px; font-size:0.8rem; color:var(--text-muted); font-style:italic;">
                        ↳ Henüz alt kategori eklenmedi. <button type="button" class="btn-link btn-add-subcat" data-cat-id="${cat.id}" style="font-size:0.8rem; color:var(--accent); background:none; border:none; padding:0; cursor:pointer; text-decoration:underline;">+ Alt Kategori Ekle</button>
                    </td>
                `;
                body.appendChild(emptySubRow);
            } else {
                subList.forEach((sub, subIdx) => {
                    const subRow = document.createElement('tr');
                    subRow.className = 'subcategory-child-row';
                    subRow.style.background = 'var(--bg-surface-2, rgba(248,250,252,0.6))';
                    subRow.innerHTML = `
                        <td style="padding-left: 32px;">
                            <div style="display:flex; align-items:center; gap:6px;">
                                <span style="color:var(--text-muted); font-family:monospace; font-size:1.1rem; line-height:1;">↳</span>
                                <span style="font-weight:600; color:var(--text); font-size:0.88rem;">${escapeHtml(sub.name)}</span>
                                <span style="font-size:0.7rem; color:var(--text-muted); background:var(--border-subtle, #e2e8f0); padding:1px 5px; border-radius:3px;">Alt Kategori</span>
                            </div>
                        </td>
                        <td style="color:var(--text-muted); font-size:0.82rem;">${numLapsDisplay} <span style="font-size:0.7rem;">(devralındı)</span></td>
                        <td style="color:var(--text-muted); font-size:0.82rem;">${distDisplay} <span style="font-size:0.7rem;">(devralındı)</span></td>
                        <td style="color:var(--text-muted); font-size:0.82rem;">${cat.start_time || '-'}</td>
                        <td style="color:var(--text-muted); font-size:0.82rem;">${cat.start_interval || 0}</td>
                        <td><span style="display:inline-block;width:10px;height:10px;background:${catColor};border-radius:2px;opacity:0.6;"></span></td>
                        <td style="white-space:nowrap; text-align:right;">
                            <button class="btn btn-sm btn-secondary btn-subcat-edit" data-cat-id="${cat.id}" data-sub-id="${sub.id}" data-sub-name="${escapeHtml(sub.name)}">Düzenle</button>
                            <button class="btn btn-sm btn-danger btn-subcat-del" data-cat-id="${cat.id}" data-sub-id="${sub.id}" data-sub-name="${escapeHtml(sub.name)}">Sil</button>
                        </td>
                    `;
                    body.appendChild(subRow);
                });
            }
        }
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

    body.querySelectorAll('.btn-add-subcat').forEach(btn => {
        btn.addEventListener('click', () => {
            openSubcategoryModal(btn.dataset.catId, false);
        });
    });

    body.querySelectorAll('.btn-subcat-edit').forEach(btn => {
        btn.addEventListener('click', () => {
            openSubcategoryModal(btn.dataset.catId, true, {
                id: btn.dataset.subId,
                name: btn.dataset.subName
            });
        });
    });

    body.querySelectorAll('.btn-subcat-del').forEach(btn => {
        btn.addEventListener('click', async () => {
            const subName = btn.dataset.subName || 'Alt Kategori';
            if (!await dialogs.confirm(`"${subName}" alt kategorisi silinsin mi?`)) return;
            try {
                await api(`/api/categories/${btn.dataset.catId}/subcategories/${btn.dataset.subId}`, { method: 'DELETE' });
                await loadCategories();
                if (window.ApplicationState) await window.ApplicationState.refresh();
            } catch (e) {
                await dialogs.alert(e.message);
            }
        });
    });
}

async function loadCategories() {
    if (!activeProject) {
        categories = [];
        renderCategories();
        return;
    }
    try {
        categories = await api('/api/categories');
    } catch (e) {
        categories = [];
    }
    renderCategories();
}

// --- Native File System Save & Save As Handlers ---

async function triggerDirectFileDownload(filename) {
    try {
        const res = await fetch('/api/project/download-umut');
        if (!res.ok) throw new Error('İndirme dosyası oluşturulamadı');
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = filename.toLowerCase().endsWith('.umut') ? filename : `${filename}.umut`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
        }, 1000);
    } catch (e) {
        console.error('File download failed:', e);
    }
}

async function handleSaveAs() {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    const defaultFilename = `${activeProject.name.replace(/[^a-zA-Z0-9_\u00C0-\u017F-]/g, '_')}.umut`;

    // 1. If Native File System Access API is supported:
    if (window.showSaveFilePicker) {
        try {
            const handle = await window.showSaveFilePicker({
                suggestedName: defaultFilename,
                types: [{
                    description: 'Umut Yarış Dosyası (*.umut)',
                    accept: {
                        'application/octet-stream': ['.umut'],
                        'application/zip': ['.umut']
                    }
                }]
            });

            // Fetch package from server and write directly to the chosen file
            const blobRes = await fetch('/api/project/download-umut');
            const blob = await blobRes.blob();
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();

            window._activeSaveHandle = handle;

            // Notify server of the file path name
            const saveRes = await api('/api/project/save-as', {
                method: 'POST',
                body: JSON.stringify({ file_path: handle.name, new_name: activeProject.name })
            });

            await dialogs.alert(`Yarış başarıyla kaydedildi:\n${handle.name}`);
            if (window.ApplicationState) await window.ApplicationState.refresh();
            await loadProject();
            return;
        } catch (err) {
            if (err.name === 'AbortError') {
                return; // User cancelled the picker
            }
            console.warn('Native picker error, proceeding with standard save dialog:', err);
        }
    }

    // 2. Fallback dialog & direct download
    const inputPath = await dialogs.prompt('Kaydedilecek .umut dosya adını girin:', defaultFilename);
    if (!inputPath) return;

    try {
        const data = await api('/api/project/save-as', {
            method: 'POST',
            body: JSON.stringify({ file_path: inputPath, new_name: activeProject.name })
        });
        await triggerDirectFileDownload(inputPath);
        await dialogs.alert(`Yarış başarıyla kaydedildi:\n${data.file_path || inputPath}`);
        if (window.ApplicationState) await window.ApplicationState.refresh();
        await loadProject();
    } catch (e) {
        await dialogs.alert(e.message);
    }
}

document.getElementById('btnSaveAs')?.addEventListener('click', handleSaveAs);

document.getElementById('btnSave')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }

    try {
        // If we have an active OS file handle from previous Save As, write to it directly
        if (window._activeSaveHandle && window._activeSaveHandle.createWritable) {
            try {
                const blobRes = await fetch('/api/project/download-umut');
                const blob = await blobRes.blob();
                const writable = await window._activeSaveHandle.createWritable();
                await writable.write(blob);
                await writable.close();
            } catch (handleErr) {
                console.warn('Direct file handle write failed:', handleErr);
            }
        }

        const saveRes = await api('/api/project/save-umut', { method: 'POST' });
        if (saveRes.needs_save_as) {
            await handleSaveAs();
        } else {
            await dialogs.alert(`Yarış başarıyla kaydedildi:\n${saveRes.file_path || activeProject.name}`);
            if (window.ApplicationState) await window.ApplicationState.refresh();
            await loadProject();
        }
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
        await dialogs.alert(`Yedek oluşturuldu:\n${result.backup_path || result.backup_file}`);
        await loadProject();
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

// --- Publishing Module Integration ---

let currentPublishState = {
    active: false,
    mode: 'automatic',
    interval: 5,
    destination: 'localhost',
    port: 4880,
    remoteUrl: '',
    apiKey: ''
};

function formatLastPublishedTooltip(isoString) {
    if (!isoString) return 'Henüz yayına gönderilmedi';
    try {
        const d = new Date(isoString);
        if (isNaN(d.getTime())) return 'Henüz yayına gönderilmedi';
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, '0');
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const seconds = String(d.getSeconds()).padStart(2, '0');
        return `Son Yayına Gönderme:\n${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
    } catch (e) {
        return 'Henüz yayına gönderilmedi';
    }
}

async function updatePublishUI(pubState) {
    let isPublished = false;
    if (typeof pubState === 'boolean') {
        isPublished = pubState;
        currentPublishState.active = pubState;
    } else if (pubState && typeof pubState === 'object') {
        currentPublishState = Object.assign({}, currentPublishState, pubState);
        isPublished = Boolean(currentPublishState.active);
    }

    const btn = document.getElementById('btnPublish');
    const btnSettings = document.getElementById('btnPublishSettings');
    if (btn) {
        if (isPublished) {
            btn.classList.remove('btn-danger', 'is-inactive');
            btn.classList.add('btn-success', 'is-active');
            btn.style.backgroundColor = '#16a34a';
            btn.style.borderColor = '#15803d';
            btn.style.color = '#ffffff';
            btn.innerText = 'Yayınla';
        } else {
            btn.classList.remove('btn-success', 'is-active');
            btn.classList.add('btn-danger', 'is-inactive');
            btn.style.backgroundColor = '#dc2626';
            btn.style.borderColor = '#b91c1c';
            btn.style.color = '#ffffff';
            btn.innerText = 'Yayınla';
        }
    }

    if (btnSettings) {
        if (isPublished) {
            btnSettings.classList.remove('btn-danger', 'is-inactive');
            btnSettings.classList.add('btn-success', 'is-active');
            btnSettings.style.backgroundColor = '#16a34a';
            btnSettings.style.borderColor = '#15803d';
            btnSettings.style.color = '#ffffff';
        } else {
            btnSettings.classList.remove('btn-success', 'is-active');
            btnSettings.classList.add('btn-danger', 'is-inactive');
            btnSettings.style.backgroundColor = '#dc2626';
            btnSettings.style.borderColor = '#b91c1c';
            btnSettings.style.color = '#ffffff';
        }
    }

    const btnNow = document.getElementById('btnPublishNow');
    if (btnNow) {
        if (isPublished && currentPublishState.mode === 'manual') {
            btnNow.style.display = 'inline-flex';
        } else {
            btnNow.style.display = 'none';
        }
        btnNow.title = formatLastPublishedTooltip(currentPublishState.lastPublishedAt);
    }

    const summaryLive = document.getElementById('summaryLive');
    if (summaryLive) {
        if (isPublished) {
            summaryLive.innerHTML = '<span style="color:#16a34a; font-weight:600;">Açık</span>';
        } else {
            summaryLive.innerHTML = '<span style="color:#dc2626; font-weight:600;">Kapalı</span>';
        }
    }

    const modalBadge = document.getElementById('modalPubStatusBadge');
    const modalBadgeText = document.getElementById('modalPubStatusText');
    if (modalBadge && modalBadgeText) {
        if (isPublished) {
            modalBadge.className = 'pub-status-badge active';
            modalBadgeText.textContent = 'Yayın Açık';
        } else {
            modalBadge.className = 'pub-status-badge inactive';
            modalBadgeText.textContent = 'Yayın Kapalı';
        }
    }

    if (window.ApplicationState && typeof window.ApplicationState.refresh === 'function') {
        window.ApplicationState.refresh();
    }
}

async function checkPublishStatus() {
    try {
        const status = await api('/api/publish/status');
        if (status && status.publicationState) {
            currentPublishState = Object.assign({}, status.publicationState, {
                lanIp: status.lanIp,
                localUrl: status.localUrl,
                lanUrl: status.lanUrl,
                serverRunning: status.serverRunning,
                listeningPort: status.listeningPort
            });
            await updatePublishUI(currentPublishState);
        } else if (status && typeof status.isPublished === 'boolean') {
            await updatePublishUI(status.isPublished);
        }
    } catch (e) {
        await updatePublishUI(false);
    }
}

const pubModalOverlay = document.getElementById('publishSettingsModalOverlay');
const btnOpenPubSettings = document.getElementById('btnPublishSettings');
const btnClosePubSettings = document.getElementById('btnClosePublishSettingsModal');
const btnCancelPubSettings = document.getElementById('btnCancelPublishSettings');
const btnSavePubSettings = document.getElementById('btnSavePublishSettings');
const btnPublishNow = document.getElementById('btnPublishNow');

function updateModalUrlPreview() {
    const portVal = parseInt(document.getElementById('pub_port')?.value, 10) || currentPublishState.port || 5000;
    const lanIp = currentPublishState.lanIp || '127.0.0.1';
    const lanUrl = (lanIp && lanIp !== '127.0.0.1') ? `http://${lanIp}:${portVal}/public-results` : `http://localhost:${portVal}/public-results`;
    const inpPreview = document.getElementById('pub_preview_lan_url');
    if (inpPreview) {
        inpPreview.value = lanUrl;
    }
    const badge = document.getElementById('pub_server_status_badge');
    if (badge) {
        if (currentPublishState.active) {
            badge.textContent = `Aktif (Port ${currentPublishState.listeningPort || portVal})`;
            badge.style.background = '#dcfce7';
            badge.style.color = '#15803d';
        } else {
            badge.textContent = 'Hazır';
            badge.style.background = '#e5e7eb';
            badge.style.color = '#374151';
        }
    }
}

function openPublishSettingsModal() {
    if (!pubModalOverlay) return;

    const errInt = document.getElementById('err_pub_interval');
    const errPort = document.getElementById('err_pub_port');
    const errUrl = document.getElementById('err_pub_remote_url');
    if (errInt) errInt.textContent = '';
    if (errPort) errPort.textContent = '';
    if (errUrl) errUrl.textContent = '';

    if (currentPublishState.mode === 'manual') {
        const radMan = document.getElementById('pub_mode_manual');
        if (radMan) radMan.checked = true;
    } else {
        const radAuto = document.getElementById('pub_mode_auto');
        if (radAuto) radAuto.checked = true;
    }

    const inpInterval = document.getElementById('pub_interval');
    if (inpInterval) inpInterval.value = currentPublishState.interval || 5;

    if (currentPublishState.destination === 'remote') {
        const radRem = document.getElementById('pub_dest_remote');
        if (radRem) radRem.checked = true;
    } else {
        const radLoc = document.getElementById('pub_dest_localhost');
        if (radLoc) radLoc.checked = true;
    }

    const inpPort = document.getElementById('pub_port');
    if (inpPort) inpPort.value = currentPublishState.port || 5000;

    const inpUrl = document.getElementById('pub_remote_url');
    if (inpUrl) inpUrl.value = currentPublishState.remoteUrl || '';

    const inpKey = document.getElementById('pub_api_key');
    if (inpKey) inpKey.value = currentPublishState.apiKey || '';

    syncModalFormVisibility();
    updateModalUrlPreview();
    pubModalOverlay.style.display = 'flex';
    pubModalOverlay.classList.add('active');
}

function closePublishSettingsModal() {
    const overlay = document.getElementById('publishSettingsModalOverlay') || pubModalOverlay;
    if (overlay) {
        overlay.classList.remove('active');
        overlay.style.display = 'none';
    }
}

function syncModalFormVisibility() {
    const isRemote = document.getElementById('pub_dest_remote')?.checked;
    const pubLocalhostGroup = document.getElementById('pubLocalhostGroup');
    const pubRemoteGroup = document.getElementById('pubRemoteGroup');

    if (pubLocalhostGroup && pubRemoteGroup) {
        if (isRemote) {
            pubLocalhostGroup.style.display = 'none';
            pubRemoteGroup.style.display = 'block';
        } else {
            pubLocalhostGroup.style.display = 'block';
            pubRemoteGroup.style.display = 'none';
        }
    }
}

document.querySelectorAll('input[name="pub_dest"]').forEach(radio => {
    radio.addEventListener('change', syncModalFormVisibility);
});

document.getElementById('pub_port')?.addEventListener('input', updateModalUrlPreview);

document.getElementById('btnCopyPubLanUrl')?.addEventListener('click', async () => {
    const inp = document.getElementById('pub_preview_lan_url');
    if (inp && inp.value) {
        try {
            await navigator.clipboard.writeText(inp.value);
            await dialogs.alert(`Yayın adresi panoya kopyalandı:\n${inp.value}`);
        } catch (e) {
            inp.select();
            document.execCommand('copy');
            await dialogs.alert(`Yayın adresi kopyalandı:\n${inp.value}`);
        }
    }
});

btnOpenPubSettings?.addEventListener('click', openPublishSettingsModal);
btnClosePubSettings?.addEventListener('click', closePublishSettingsModal);
btnCancelPubSettings?.addEventListener('click', closePublishSettingsModal);

btnSavePubSettings?.addEventListener('click', async () => {
    let isValid = true;
    const errInt = document.getElementById('err_pub_interval');
    const errPort = document.getElementById('err_pub_port');
    const errUrl = document.getElementById('err_pub_remote_url');
    if (errInt) errInt.textContent = '';
    if (errPort) errPort.textContent = '';
    if (errUrl) errUrl.textContent = '';

    const mode = document.querySelector('input[name="pub_mode"]:checked')?.value || 'automatic';
    const intervalVal = parseInt(document.getElementById('pub_interval')?.value, 10);
    const destination = document.querySelector('input[name="pub_dest"]:checked')?.value || 'localhost';
    const portVal = parseInt(document.getElementById('pub_port')?.value, 10);
    const remoteUrl = document.getElementById('pub_remote_url')?.value.trim() || '';
    const apiKey = document.getElementById('pub_api_key')?.value.trim() || '';

    if (mode === 'automatic') {
        if (isNaN(intervalVal) || intervalVal < 1 || intervalVal > 3600) {
            if (errInt) errInt.textContent = 'Aralık 1 ile 3600 saniye arasında olmalıdır.';
            isValid = false;
        }
    }

    if (destination === 'localhost') {
        if (isNaN(portVal) || portVal < 1 || portVal > 65535) {
            if (errPort) errPort.textContent = 'Geçersiz port numarası. 1 ile 65535 arasında bir port girin.';
            isValid = false;
        }
    } else if (destination === 'remote') {
        if (!remoteUrl) {
            if (errUrl) errUrl.textContent = 'Sunucu URL adresi zorunludur.';
            isValid = false;
        } else {
            try {
                const u = new URL(remoteUrl);
                if (u.protocol !== 'http:' && u.protocol !== 'https:') {
                    if (errUrl) errUrl.textContent = 'URL http:// veya https:// ile başlamalıdır.';
                    isValid = false;
                }
            } catch (e) {
                if (errUrl) errUrl.textContent = 'Geçerli bir URL girin.';
                isValid = false;
            }
        }
    }

    if (!isValid) return;

    try {
        const res = await api('/api/publish/config', {
            method: 'POST',
            body: JSON.stringify({
                mode,
                interval: intervalVal,
                destination,
                port: portVal,
                remoteUrl,
                apiKey
            })
        });

        if (res && res.error) {
            if (errPort && res.error.includes('port')) {
                errPort.textContent = res.error;
            }
            await dialogs.alert(res.error);
            return;
        }

        if (res && res.publicationState) {
            currentPublishState = Object.assign({}, res.publicationState, {
                lanIp: res.lanIp,
                localUrl: res.localUrl,
                lanUrl: res.lanUrl,
                serverRunning: res.serverRunning,
                listeningPort: res.listeningPort
            });
            await updatePublishUI(currentPublishState);
        }

        closePublishSettingsModal();
        await dialogs.alert('Yayın ayarları başarıyla kaydedildi.');
    } catch (e) {
        await dialogs.alert('Yayın ayarları kaydedilirken hata oluştu: ' + e.message);
    }
});

btnPublishNow?.addEventListener('click', async () => {
    try {
        const res = await api('/api/publish/trigger', { method: 'POST' });
        if (res && res.error) {
            await dialogs.alert(res.error);
            return;
        }

        if (res && res.lastPublishedAt) {
            currentPublishState.lastPublishedAt = res.lastPublishedAt;
        }

        if (btnPublishNow) {
            btnPublishNow.title = formatLastPublishedTooltip(currentPublishState.lastPublishedAt);
        }

        await dialogs.alert('Sonuçlar başarıyla yayına gönderildi.');
    } catch (e) {
        await dialogs.alert('Sonuçlar gönderilirken hata oluştu: ' + e.message);
    }
});

document.getElementById('btnPublish')?.addEventListener('click', async () => {
    if (!activeProject) {
        await dialogs.alert('Yayın başlatmak için önce bir yarış açmalısınız.');
        return;
    }
    try {
        const res = await api('/api/publish/toggle', { method: 'POST' });
        if (res && res.error) {
            await dialogs.alert(res.error);
            currentPublishState.active = false;
            await updatePublishUI(currentPublishState);
            return;
        }
        if (res && typeof res.isPublished === 'boolean') {
            if (res.isPublished) {
                if (res.publicationState) {
                    currentPublishState = Object.assign({}, res.publicationState, {
                        lanIp: res.lanIp,
                        localUrl: res.localUrl,
                        lanUrl: res.lanUrl,
                        serverRunning: true,
                        listeningPort: res.listeningPort || res.port
                    });
                } else {
                    currentPublishState.active = true;
                }
                await updatePublishUI(currentPublishState);

                const port = currentPublishState.port || 5000;
                const lanUrl = res.lanUrl || (res.lanIp ? `http://${res.lanIp}:${port}/public-results` : `http://localhost:${port}/public-results`);
                const localUrl = `http://localhost:${port}/public-results`;

                await dialogs.alert(`Yayın başlatıldı!\n\n📱 Canlı Sonuçlar Yayında (Ağ/LAN):\n${lanUrl}\n\nYerel Bilgisayar: ${localUrl}`);
            } else {
                if (res.publicationState) {
                    currentPublishState = Object.assign({}, res.publicationState, {
                        serverRunning: false,
                        listeningPort: null
                    });
                } else {
                    currentPublishState.active = false;
                }
                await updatePublishUI(currentPublishState);
                await dialogs.alert('Yayın durduruldu.');
            }
        }
    } catch (e) {
        await dialogs.alert('Yayın başlatılamadı: ' + e.message);
        currentPublishState.active = false;
        await updatePublishUI(currentPublishState);
    }
});

function iconizeToolbar() {
    iconizeButton('btnNew', 'plus');
    iconizeButton('btnEditRace', 'edit');
    iconizeButton('btnOpenUmut', 'folder');
    iconizeButton('btnSave', 'save');
    iconizeButton('btnSaveAs', 'save');
    iconizeButton('btnCopy', 'copy');
    iconizeButton('btnBackup', 'archive');
    iconizeButton('btnShowBackups', 'restore');
    iconizeButton('btnDelete', 'trash');
    iconizeButton('cat-submit-btn', 'plus');
}
iconizeToolbar();
checkPublishStatus();

loadProject();
