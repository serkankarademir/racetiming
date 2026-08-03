// kayit.js - Athlete Manager

let categories = [];
let currentAthletes = [];
let editingId = null;
let table;

async function api(path, options = {}) {
    const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request to ${path} failed`);
    return data;
}

async function loadCategories() {
    categories = await api('/api/categories');

    const formSelect = document.getElementById('category_id');
    const filterSelect = document.getElementById('filter-category');
    formSelect.innerHTML = '<option value="">Kategorisiz</option>';
    filterSelect.innerHTML = '<option value="">Tüm Kategoriler</option>';

    categories.forEach(cat => {
        formSelect.insertAdjacentHTML('beforeend', `<option value="${cat.id}">${cat.name}</option>`);
        filterSelect.insertAdjacentHTML('beforeend', `<option value="${cat.id}">${cat.name}</option>`);
    });
}

function setupTable() {
    table = createDataTable(document.getElementById('athlete-table'), {
        columns: [
            { key: '_row', label: '#', width: 45, render: (row, index) => index + 1 },
            { key: 'bib_number', label: 'Numara', width: 70 },
            { key: 'first_name', label: 'Ad', width: 130 },
            { key: 'last_name', label: 'Soyad', width: 130 },
            { key: 'license_number', label: 'Lisans No', width: 110 },
            { key: 'team', label: 'Takım', width: 130 },
            { key: 'birth_year', label: 'Doğum Yılı', width: 90 },
            { key: 'athlete_start_time', label: 'Çıkış Saati', width: 100, render: (row) => row.athlete_start_time || '-' },
            { key: 'chip_number', label: 'Çip No', width: 90 },
            { key: 'chip_id', label: 'Çip ID', width: 100 },
        ],
        getRows: () => currentAthletes,
        rowClass: (row) => row.has_activity ? 'row-touched' : '',
        rowActions: (row) => `
            <button class="btn-edit btn btn-sm" data-id="${row.id}">Düzenle</button>
            <button class="btn-danger btn-sil btn btn-sm" data-id="${row.id}">Sil</button>
        `,
    });
    table.render();

    document.getElementById('athlete-table')?.addEventListener('click', (e) => {
        if (e.target.classList.contains('btn-sil')) {
            deleteAthlete(e.target.dataset.id);
        } else if (e.target.classList.contains('btn-edit')) {
            const athlete = currentAthletes.find(a => String(a.id) === e.target.dataset.id);
            if (athlete) startEdit(athlete);
        }
    });
}

async function loadAthletes() {
    const search = document.getElementById('search-box').value.trim();
    const categoryId = document.getElementById('filter-category').value;

    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (categoryId) params.append('category_id', categoryId);

    currentAthletes = await api(`/api/athletes?${params.toString()}`);
    table.render();
    updateExportLinks();
}

function updateExportLinks() {
    const categoryId = document.getElementById('filter-category').value;
    const suffix = categoryId ? `?category_id=${categoryId}&format=` : '?format=';
    document.getElementById('link-export-xlsx').href = `/api/athletes/export${suffix}xlsx`;
    document.getElementById('link-export-pdf').href = `/api/athletes/export${suffix}pdf`;
}

async function deleteAthlete(id) {
    if (!await dialogs.confirm('Bu sporcu silinsin mi?')) return;
    await api(`/api/athletes/${id}`, { method: 'DELETE' });
    loadAthletes();
}

function openAthleteModal(title = 'Yeni Sporcu Ekle') {
    document.getElementById('athleteModalTitle').textContent = title;
    document.getElementById('form-mesaj').textContent = '';
    document.getElementById('athleteModalOverlay').style.display = 'flex';
}

function closeAthleteModal() {
    document.getElementById('athleteModalOverlay').style.display = 'none';
    resetForm();
}

function startEdit(athlete) {
    editingId = athlete.id;
    document.getElementById('bib_number').value = athlete.bib_number;
    document.getElementById('first_name').value = athlete.first_name;
    document.getElementById('last_name').value = athlete.last_name;
    document.getElementById('license_number').value = athlete.license_number || '';
    document.getElementById('team').value = athlete.team || '';
    document.getElementById('birth_year').value = athlete.birth_year || '';
    document.getElementById('athlete_start_time').value = athlete.athlete_start_time || '';
    document.getElementById('chip_number').value = athlete.chip_number || '';
    document.getElementById('chip_id').value = athlete.chip_id || '';
    document.getElementById('category_id').value = athlete.category_id || '';
    document.getElementById('submit-btn').textContent = 'Değişiklikleri Kaydet';
    openAthleteModal(`Sporcu Düzenle: #${athlete.bib_number}`);
}

function resetForm() {
    editingId = null;
    document.getElementById('kayit-form').reset();
    document.getElementById('submit-btn').textContent = 'Kaydet';
}

document.getElementById('btn-open-add-modal')?.addEventListener('click', () => {
    resetForm();
    openAthleteModal('Yeni Sporcu Ekle');
});

document.getElementById('btnCloseAthleteModal')?.addEventListener('click', closeAthleteModal);
document.getElementById('cancel-edit')?.addEventListener('click', closeAthleteModal);

document.getElementById('kayit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const messageEl = document.getElementById('form-mesaj');
    if (messageEl) messageEl.textContent = '';

    const payload = {
        bib_number: document.getElementById('bib_number')?.value,
        first_name: document.getElementById('first_name')?.value.trim(),
        last_name: document.getElementById('last_name')?.value.trim(),
        license_number: document.getElementById('license_number')?.value.trim() || null,
        team: document.getElementById('team')?.value.trim() || null,
        birth_year: document.getElementById('birth_year')?.value || null,
        athlete_start_time: document.getElementById('athlete_start_time')?.value.trim() || null,
        chip_number: document.getElementById('chip_number')?.value.trim() || null,
        chip_id: document.getElementById('chip_id')?.value.trim() || null,
        category_id: document.getElementById('category_id')?.value || null,
    };

    try {
        if (editingId) {
            await api(`/api/athletes/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        } else {
            await api('/api/athletes', { method: 'POST', body: JSON.stringify(payload) });
        }
        closeAthleteModal();
        loadAthletes();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

const fileTriggerBtn = document.getElementById('btn-trigger-file');
const fileInput = document.getElementById('xlsx-file');

if (fileTriggerBtn && fileInput) {
    fileTriggerBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
        if (fileInput.files.length) {
            fileTriggerBtn.textContent = fileInput.files[0].name;
        }
    });
}

document.getElementById('btn-import')?.addEventListener('click', async () => {
    const messageEl = document.getElementById('import-message');
    if (messageEl) messageEl.textContent = '';

    if (!fileInput || !fileInput.files || !fileInput.files.length) {
        if (messageEl) messageEl.textContent = 'Önce bir .xlsx dosyası seçin.';
        return;
    }

    const formData = new FormData();
    formData.append('file', fileInput.files[0]);

    try {
        const res = await fetch('/api/athletes/import-xlsx', { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'İçe aktarma başarısız oldu');

        if (messageEl) {
            messageEl.style.color = data.errors.length ? '#dc2626' : '#16a34a';
            messageEl.textContent = `${data.imported} sporcu içe aktarıldı.` +
                (data.errors.length ? ` ${data.errors.length} satırda hata var: ${data.errors.join('; ')}` : '');
        }
        loadAthletes();
    } catch (err) {
        if (messageEl) {
            messageEl.style.color = '#dc2626';
            messageEl.textContent = err.message;
        }
    }
});

document.getElementById('search-box')?.addEventListener('input', () => {
    clearTimeout(window._searchTimer);
    window._searchTimer = setTimeout(loadAthletes, 250);
});
document.getElementById('filter-category')?.addEventListener('change', loadAthletes);

(async function init() {
    await loadCategories();
    setupTable();
    await loadAthletes();
})();
