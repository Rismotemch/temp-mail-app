const fs = require('fs');
const path = require('path');

const publicDir = path.join(__dirname, 'public');
const files = [
    { name: 'index.html', url: '', title: 'Временная почта (TempMail) | Без регистрации | Repozis', desc: 'Защитите свой основной ящик от спама с нашей безопасной временной почтой. Доступ на 10 недель без регистраций и СМС.' },
    { name: 'how-it-works.html', url: 'how-it-works.html', title: 'Как создать временную почту: инструкция | Repozis TempMail', desc: 'Пошаговая инструкция использования временного почтового ящика. Как создать, скопировать и получать письма.' },
    { name: 'protect-from-spam.html', url: 'protect-from-spam.html', title: 'Как защитить основную почту от спама | Repozis', desc: 'Полезные советы по защите вашего основного ящика от спама и нежелательных рассылок.' },
    { name: 'faq.html', url: 'faq.html', title: 'Частые вопросы | Repozis TempMail', desc: 'Все частые вопросы и ответы о работе сервиса временной почты Repozis.' },
    { name: 'why-anonymity.html', url: 'why-anonymity.html', title: 'Почему важна анонимность | Repozis TempMail', desc: 'Статья о том, почему важна цифровая анонимность и безопасность в интернете.' },
    { name: 'privacy.html', url: 'privacy.html', title: 'Политика конфиденциальности | Repozis TempMail', desc: 'Политика конфиденциальности сервиса временной почты Repozis TempMail.' },
    { name: 'terms.html', url: 'terms.html', title: 'Отказ от ответственности | Repozis TempMail', desc: 'Правила использования и отказ от ответственности при использовании временной почты.' },
    { name: 'contacts.html', url: 'contacts.html', title: 'Контакты | Repozis TempMail', desc: 'Свяжитесь с поддержкой сервиса Repozis TempMail по любым вопросам.' }
];

const baseSchema = `
    <!-- SEO Technical Tags -->
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
    <meta name="yandex-verification" content="">
    <meta name="google-site-verification" content="">
    <link rel="author" href="/humans.txt">
`;

files.forEach(f => {
    const isError = false;
    const filePath = path.join(publicDir, f.name);
    let content = fs.readFileSync(filePath, 'utf8');

    const fullUrl = `https://temp.repozis.ru/${f.url}`;
    
    // Breadcrumbs Schema for all pages
    const breadcrumbSchema = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": 1,
                "name": "Главная",
                "item": "https://temp.repozis.ru/"
            }
        ]
    };
    if (f.url) {
        breadcrumbSchema.itemListElement.push({
            "@type": "ListItem",
            "position": 2,
            "name": f.title.split('|')[0].trim(),
            "item": fullUrl
        });
    }

    let extraSchemas = [];
    if (f.name === 'index.html') {
        extraSchemas.push({
            "@context": "https://schema.org",
            "@type": "WebSite",
            "name": "Repozis TempMail",
            "url": "https://temp.repozis.ru/",
            "description": f.desc,
            "publisher": {
                "@type": "Organization",
                "name": "Repozis"
            }
        });
        extraSchemas.push({
            "@context": "https://schema.org",
            "@type": "Service",
            "name": "Генератор временной почты",
            "serviceType": "Disposable Email",
            "provider": {
                "@type": "Organization",
                "name": "Repozis"
            }
        });
    }

    if (f.name === 'faq.html') {
        extraSchemas.push({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {
                    "@type": "Question",
                    "name": "Что такое временная почта?",
                    "acceptedAnswer": {
                        "@type": "Answer",
                        "text": "Временная электронная почта (Temp mail) — это анонимный бесплатный сервис, позволяющий создать ящик, который не требует регистрации и удаляется через установленное время."
                    }
                },
                {
                    "@type": "Question",
                    "name": "Сколько времени живет мой ящик?",
                    "acceptedAnswer": {
                        "@type": "Answer",
                        "text": "Ваш ящик будет активен до 10 недель. Этого достаточно, чтобы пользоваться сервисами с пробным периодом."
                    }
                }
            ]
        });
    }

    const schemasHtml = [breadcrumbSchema, ...extraSchemas].map(
        s => `<script type="application/ld+json">\n${JSON.stringify(s, null, 2)}\n</script>`
    ).join('\n    ');

    const extraTags = `
    <link rel="canonical" href="${fullUrl}">
    <link rel="alternate" hreflang="ru" href="${fullUrl}">
    <link rel="alternate" hreflang="x-default" href="${fullUrl}">
    <meta property="og:url" content="${fullUrl}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${f.title}">
    <meta property="og:description" content="${f.desc}">
    <meta property="og:site_name" content="Repozis TempMail">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${f.title}">
    <meta name="twitter:description" content="${f.desc}">
    ${baseSchema}
    ${schemasHtml}
`;

    // Insert into <head>
    // We'll replace the existing <title> and <meta name="description"> with the new ones plus the extra tags
    const titleRe = /<title>.*?<\/title>/s;
    const descRe = /<meta name="description"[\s\S]*?>/s; // modified to catch the multiline description

    if (titleRe.test(content)) {
        content = content.replace(titleRe, `<title>${f.title}</title>`);
    } else {
        content = content.replace('<head>', `<head>\n    <title>${f.title}</title>`);
    }

    if (descRe.test(content)) {
        content = content.replace(descRe, `<meta name="description" content="${f.desc}">\n${extraTags}`);
    } else {
        content = content.replace('</title>', `</title>\n    <meta name="description" content="${f.desc}">\n${extraTags}`);
    }

    // Now adding footer links
    const footerLinksRe = /<div class="footer-links">([\s\S]*?)<\/div>/;
    const match = content.match(footerLinksRe);
    if (match && !match[1].includes('sitemap.xml')) {
        const newLinksData = match[1] + `\n                <a href="/sitemap.xml">Sitemap</a>\n                <a href="/robots.txt">Robots</a>`;
        content = content.replace(footerLinksRe, `<div class="footer-links">${newLinksData}</div>`);
    }

    fs.writeFileSync(filePath, content);
    console.log(`Updated ${f.name}`);
});

