
function call_theme() {
    const saved = localStorage.getItem('appSettings');
    if (saved) {
        try {
            const s = JSON.parse(saved);
            const r = document.documentElement;
            if (s.font) r.style.setProperty('--main-font', s.font);
            if (s.fontSize) r.style.setProperty('--font-size-base', s.fontSize);

            const applyTheme = () => {
                if (!document.body) return;

                document.body.classList.remove(
                    'theme-dark',
                    'theme-light',
                    'theme-forest',
                    'theme-pastel', 
                    'theme-classic',
                    'theme-pastel-mint'
                );
               
               
                if (s.theme && s.theme !== 'theme-dark') {
                    document.body.classList.add(s.theme);
                }
            };

            if (document.body) {
                applyTheme();
            } else {
                window.addEventListener('DOMContentLoaded', applyTheme);
            }
        } catch(e) { 
            console.warn('appSettings illeggibile, uso i default:', e); 
        }
    }
}

call_theme();