// Race Manager page: replaces the old separate Projects page too - New/Open/
// Save/Save As/Duplicate/Delete/Backup/Restore all live here now, plus race
// properties (race type, officials) and Category CRUD.

let activeProject = null;
let categories = [];

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request to ${path} failed`);
    return data;
}

function updateRaceTypeToggles(isLap, containerPrefix = '') {
    const ttGroup = document.getElementById(containerPrefix ? `${containerPrefix}_time_trial_group` : 'time_trial_group');
    const lapDistGroup = document.getElementById(containerPrefix ? `${containerPrefix}_lap_dist_group` : 'lap_distance_group');
    const loopDistGroup = document.getElementById(containerPrefix ? `${containerPrefix}_loop_dist_group` : 'loop_distance_group');

    if (ttGroup) ttGroup.style.display = isLap ? 'none' : '';
    if (lapDistGroup) lapDistGroup.style.display = isLap ? '' : 'none';
    if (loopDistGroup) loopDistGroup.style.display = isLap ? '' : 'none';
}

function fillRaceForm(project) {
    document.getElementById('race_name').value = project.name || '';
    document.getElementById('race_type').value = project.race_type || '';
    const isLap = project.is_lap_race === false ? false : true;
    document.getElementById('is_lap_race').value = isLap ? 'true' : 'false';
    document.getElementById('is_time_trial').value = project.is_time_trial ? 'true' : 'false';

    document.getElementById('lap_distance').value = project.lap_distance || '';
    document.getElementById('loop_distance').value = project.loop_distance || '';
    document.getElementById('total_distance').value = project.total_distance || '';

    document.getElementById('organizer').value = project.organizer || '';
    document.getElementById('city').value = project.city || '';
    document.getElementById('race_date').value = project.race_date || '';
    document.getElementById('description').value = project.description || '';
    document.getElementById('official_left_title').value = project.official_left_title || '';
    document.getElementById('official_left_name').value = project.official_left_name || '';
    document.getElementById('official_right_title').value = project.official_right_title || '';
    document.getElementById('official_right_name').value = project.official_right_name || '';

    updateRaceTypeToggles(isLap);
}

document.getElementById('is_lap_race')?.addEventListener('change', (e) => {
    updateRaceTypeToggles(e.target.value === 'true');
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
                window.location.reload();
            } catch (e) { await dialogs.alert(e.message); }
        });
    });

    body.querySelectorAll('.btn-delete-race').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!await dialogs.confirm(`"${btn.dataset.name}" yarışı kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`)) return;
            try {
                await api(`/api/project/${encodeURIComponent(btn.dataset.name)}`, { method: 'DELETE' });
                window.location.reload();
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
                lap_distance: isLap ? parseFloat(document.getElementById('new_lap_distance')?.value) || null : null,
                loop_distance: isLap ? parseFloat(document.getElementById('new_loop_distance')?.value) || null : null,
                total_distance: parseFloat(document.getElementById('new_total_distance')?.value) || null,
                organizer: document.getElementById('new_organizer')?.value.trim(),
                city: document.getElementById('new_city')?.value.trim(),
                race_date: document.getElementById('new_date')?.value,
                description: document.getElementById('new_description')?.value.trim(),
            }),
        });
        window.location.href = '/dashboard';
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
    document.getElementById('cat_edit_id').value = cat.id;
    document.getElementById('cat_name').value = cat.name;
    document.getElementById('cat_laps').value = cat.laps;
    document.getElementById('cat_start_time').value = cat.start_time || '';
    document.getElementById('cat_start_interval').value = cat.start_interval;
    document.getElementById('cat_color').value = cat.color;
    document.getElementById('cat_notes').value = cat.notes || '';
    setButtonLabel('cat-submit-btn', 'save', 'Değişiklikleri Kaydet');
    document.getElementById('cat-cancel-edit').style.display = 'inline-block';
}

function resetCategoryForm() {
    document.getElementById('category-form').reset();
    document.getElementById('cat_edit_id').value = '';
    document.getElementById('cat_color').value = '#4f46e5';
    setButtonLabel('cat-submit-btn', 'plus', 'Kategori Ekle');
    document.getElementById('cat-cancel-edit').style.display = 'none';
}

document.getElementById('cat-cancel-edit')?.addEventListener('click', resetCategoryForm);

document.getElementById('category-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const messageEl = document.getElementById('category-form-mesaj');
    if (messageEl) messageEl.textContent = '';

    const editId = document.getElementById('cat_edit_id')?.value;
    const payload = {
        name: document.getElementById('cat_name')?.value.trim(),
        laps: parseInt(document.getElementById('cat_laps')?.value, 10) || 1,
        start_time: document.getElementById('cat_start_time')?.value || null,
        start_interval: parseInt(document.getElementById('cat_start_interval')?.value, 10) || 0,
        color: document.getElementById('cat_color')?.value,
        notes: document.getElementById('cat_notes')?.value.trim() || null,
    };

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
        resetCategoryForm();
        await loadCategories();
        await loadSummary();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

function renderCategories() {
    const body = document.getElementById('categoryBody');
    body.innerHTML = '';

    if (categories.length === 0) {
        body.innerHTML = '<tr><td colspan="6">Henüz kategori yok.</td></tr>';
        return;
    }

    categories.forEach(cat => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${cat.name}</td>
            <td>${cat.laps}</td>
            <td>${cat.start_time || '-'}</td>
            <td>${cat.start_interval}</td>
            <td><span style="display:inline-block;width:14px;height:14px;background:${cat.color};border-radius:3px;"></span></td>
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
            } catch (e) { await dialogs.alert(e.message); }
        });
    });

    body.querySelectorAll('.btn-edit-category').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = categories.find(c => String(c.id) === btn.dataset.id);
            fillCategoryForm(cat);
            document.getElementById('category-form').scrollIntoView({ behavior: 'smooth' });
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
                lap_distance: isLap ? parseFloat(document.getElementById('lap_distance')?.value) || null : null,
                loop_distance: isLap ? parseFloat(document.getElementById('loop_distance')?.value) || null : null,
                total_distance: parseFloat(document.getElementById('total_distance')?.value) || null,
                organizer: document.getElementById('organizer')?.value,
                city: document.getElementById('city')?.value,
                race_date: document.getElementById('race_date')?.value,
                description: document.getElementById('description')?.value,
                official_left_title: document.getElementById('official_left_title')?.value.trim(),
                official_left_name: document.getElementById('official_left_name')?.value.trim(),
                official_right_title: document.getElementById('official_right_title')?.value.trim(),
                official_right_name: document.getElementById('official_right_name')?.value.trim(),
            }),
        });
        await dialogs.alert('Kaydedildi.');
    } catch (e) { await dialogs.alert(e.message); }
});

document.getElementById('btnSaveAs')?.addEventListener('click', async () => {
    if (!activeProject) { await dialogs.alert('Açık bir yarış yok.'); return; }
    const newName = await dialogs.prompt('Mevcut yarışı yeni adla kaydet:');
    if (!newName) return;
    try {
        await api('/api/project/save-as', { method: 'POST', body: JSON.stringify({ new_name: newName }) });
        window.location.reload();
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
        window.location.reload();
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
