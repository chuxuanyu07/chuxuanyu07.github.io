'use strict';

// Apply the blog preference before paint, independently of the paper session.
(() => {
    const key = 'cxy-blog-theme';
    const root = document.documentElement;
    const normalize = value => value === 'dark' || value === 'light' ? value : 'dia';
    try { root.dataset.theme = normalize(localStorage.getItem(key)); } catch {}

    document.addEventListener('DOMContentLoaded', () => {
        const picker = document.querySelector('.theme-picker');
        const button = picker.querySelector('#theme');
        const panel = picker.querySelector('#themes');
        const options = Array.from(panel.querySelectorAll('[data-choice]'));

        function apply(value) {
            root.dataset.theme = normalize(value);
            for (const option of options) {
                const selected = option.dataset.choice === root.dataset.theme;
                option.setAttribute('aria-pressed', String(selected));
                if (selected) {
                    button.title = '切换主题，当前为' + option.textContent.trim();
                    button.setAttribute('aria-label', button.title);
                }
            }
        }
        function show(open) {
            panel.hidden = !open;
            button.setAttribute('aria-expanded', String(open));
            if (open) panel.querySelector('[aria-pressed="true"]').focus();
        }
        apply(root.dataset.theme);
        button.onclick = () => show(panel.hidden);
        for (const option of options) {
            option.onclick = () => {
                apply(option.dataset.choice);
                try { localStorage.setItem(key, root.dataset.theme); } catch {}
                show(false);
                button.focus({preventScroll:true});
            };
        }
        picker.addEventListener('keydown', e => {
            if (panel.hidden) return;
            if (e.key === 'Escape') {
                e.stopPropagation();
                show(false);
                button.focus();
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const index = options.indexOf(document.activeElement);
                const step = e.key === 'ArrowDown' ? 1 : -1;
                options[(index + step + options.length) % options.length].focus();
            }
        });
        for (const type of ['pointerdown', 'focusin']) {
            document.addEventListener(type, e => {
                if (!panel.hidden && !picker.contains(e.target)) show(false);
            });
        }
        window.addEventListener('storage', e => {
            if (e.key === key) apply(e.newValue);
        });
    });
})();
