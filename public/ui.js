document.addEventListener('DOMContentLoaded', () => {
    const menuToggle = document.querySelector('.menu-toggle');
    const headerNav = document.querySelector('.header-nav');
    
    if (menuToggle && headerNav) {
        menuToggle.addEventListener('click', () => {
            const isOpen = headerNav.classList.toggle('active');
            menuToggle.classList.toggle('active');
            menuToggle.setAttribute('aria-expanded', isOpen);
            document.body.classList.toggle('no-scroll');
        });

        // Close menu when clicking outside
        document.addEventListener('click', (e) => {
            if (!headerNav.contains(e.target) && !menuToggle.contains(e.target) && headerNav.classList.contains('active')) {
                menuToggle.classList.remove('active');
                headerNav.classList.remove('active');
                menuToggle.setAttribute('aria-expanded', 'false');
                document.body.classList.remove('no-scroll');
            }
        });

        // Close menu on Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && headerNav.classList.contains('active')) {
                menuToggle.classList.remove('active');
                headerNav.classList.remove('active');
                menuToggle.setAttribute('aria-expanded', 'false');
                document.body.classList.remove('no-scroll');
                menuToggle.focus();
            }
        });
    }

    // Cookie Banner Logic
    initCookieBanner();
});

function initCookieBanner() {
    const consent = localStorage.getItem('repozis-cookie-consent');
    if (consent) return;

    const bannerHtml = `
        <div class="cookie-banner" id="cookie-banner" role="alert">
            <div class="cookie-text">
                Мы используем файлы cookie, чтобы сделать работу с сайтом удобнее. Продолжая использовать сайт, вы соглашаетесь с нашей <a href="/privacy.html">Политикой конфиденциальности</a>.
            </div>
            <div class="cookie-actions">
                <button class="btn btn-primary" id="btn-accept-cookies">Принять</button>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', bannerHtml);

    const btnAccept = document.getElementById('btn-accept-cookies');
    const banner = document.getElementById('cookie-banner');

    if (btnAccept && banner) {
        btnAccept.addEventListener('click', () => {
            localStorage.setItem('repozis-cookie-consent', 'true');
            banner.style.transition = 'all 0.4s ease';
            banner.style.opacity = '0';
            banner.style.transform = 'translateY(20px)';
            setTimeout(() => {
                banner.remove();
            }, 400);
        });
    }
}
