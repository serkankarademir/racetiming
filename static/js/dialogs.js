// dialogs.js - Dark-themed replacements for the browser's native alert(),
// confirm(), and prompt() (which can't be restyled and look completely out
// of place in a themed desktop app). Each returns a Promise so call sites
// just `await dialogs.confirm(...)` instead of the synchronous native call.
//
// Injects its own DOM on first use - no template markup required, so any
// page can call `dialogs.alert(...)` etc. simply by including this script.

const dialogs = (() => {
    let root = null;

    function ensureRoot() {
        if (root) return root;
        root = document.createElement('div');
        root.id = 'dialogsRoot';
        document.body.appendChild(root);
        return root;
    }

    function build(iconName, title, message, buttonsHtml) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay dialog-overlay active';
        overlay.innerHTML = `
            <div class="modal-box dialog-box">
                <div class="dialog-header">
                    <span class="icon dialog-icon">${ICONS[iconName] || ''}</span>
                    <h3>${title}</h3>
                </div>
                <div class="dialog-body">${message}</div>
                <div class="dialog-actions">${buttonsHtml}</div>
            </div>
        `;
        return overlay;
    }

    function alertDialog(message, title) {
        return new Promise((resolve) => {
            const overlay = build('check', title || 'Bilgi', message,
                '<button class="btn btn-primary" data-action="ok">Tamam</button>');
            ensureRoot().appendChild(overlay);

            const close = () => { overlay.remove(); resolve(); };
            overlay.querySelector('[data-action="ok"]').addEventListener('click', close);
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        });
    }

    function confirmDialog(message, title, okText = 'Onayla', cancelText = 'İptal', isDanger = false) {
        return new Promise((resolve) => {
            const btnClass = isDanger ? 'btn btn-danger' : 'btn btn-primary';
            const overlay = build('alertTriangle', title || 'Onay Gerekiyor', message, `
                <button class="btn" data-action="cancel">${cancelText}</button>
                <button class="${btnClass}" data-action="ok">${okText}</button>
            `);
            ensureRoot().appendChild(overlay);

            const finish = (result) => { overlay.remove(); resolve(result); };
            overlay.querySelector('[data-action="ok"]').addEventListener('click', () => finish(true));
            overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(false));
            overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(false); });
        });
    }

    function promptDialog(message, defaultValue, title) {
        return new Promise((resolve) => {
            const overlay = build('edit', title || 'Değer Girin', message, `
                <button class="btn" data-action="cancel">İptal</button>
                <button class="btn btn-primary" data-action="ok">Tamam</button>
            `);
            const body = overlay.querySelector('.dialog-body');
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'dialog-input';
            input.value = defaultValue || '';
            body.appendChild(input);

            ensureRoot().appendChild(overlay);
            input.focus();
            input.select();

            const finish = (result) => { overlay.remove(); resolve(result); };
            overlay.querySelector('[data-action="ok"]').addEventListener('click', () => finish(input.value.trim() || null));
            overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => finish(null));
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') finish(input.value.trim() || null);
                if (e.key === 'Escape') finish(null);
            });
            overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(null); });
        });
    }

    return { alert: alertDialog, confirm: confirmDialog, prompt: promptDialog };
})();
