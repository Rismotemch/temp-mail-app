document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const appContainer = document.getElementById('app');
    const stateCreate = document.getElementById('state-create');
    const stateMailbox = document.getElementById('state-mailbox');
    
    // Create view elements
    const btnCreate = document.getElementById('btn-create');
    
    // Mailbox view elements
    const currentEmail = document.getElementById('current-email');
    const btnCopy = document.getElementById('btn-copy');
    const btnChange = document.getElementById('btn-change');
    const btnRefresh = document.getElementById('btn-refresh') || btnChange;
    const messageCount = document.getElementById('message-count');
    const emptyState = document.getElementById('empty-state');
    const messagesList = document.getElementById('messages-list');
    
    // Webhook and Preview elements
    const previewModal = document.getElementById('preview-modal');
    const previewFilename = document.getElementById('preview-filename');
    const btnCloseModal = document.getElementById('btn-close-modal');
    const previewBody = document.getElementById('preview-body');
    
    // State
    let session = null;
    let messages = [];
    let socket = null;
    let expandedId = null;
    let pollInterval = null;
    let turnstileWidgetId = null;
    let notificationsEnabled = false;
    let timerInterval = null;
    let originalTitle = document.title;
    
    function copyToClipboard(text, callback) {
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(callback);
        } else {
            const textArea = document.createElement("textarea");
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            try {
                document.execCommand('copy');
                callback();
            } catch (err) {
                console.error('Copy failed');
            }
            document.body.removeChild(textArea);
        }
    }

    // Initialize App
    function init() {
        // Show app container (it was hidden to prevent flash of content)
        appContainer.style.display = 'block';

        const saved = localStorage.getItem('temp_mail_session');
        if (saved) {
            try {
                session = JSON.parse(saved);
                showMailboxView();
                initSocket();
                fetchMessages();
                
                pollInterval = setInterval(fetchMessages, 5000);
            } catch (e) {
                console.error("Invalid session data", e);
                localStorage.removeItem('temp_mail_session');
                showCreateView();
            }
        } else {
            showCreateView();
        }
        
        bindEvents();
    }

    function bindEvents() {
        btnCreate.addEventListener('click', handleCreateMailClick);
        btnCopy.addEventListener('click', handleCopyEmail);
        btnChange.addEventListener('click', handleClearSession);
        btnRefresh.addEventListener('click', fetchMessages);
        btnCloseModal.addEventListener('click', closeModal);
        window.addEventListener('click', (e) => {
            if (e.target === previewModal) closeModal();
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && previewModal.style.display !== 'none') closeModal();
        });
    }

    function showCreateView() {
        stateCreate.style.display = 'block';
        stateMailbox.style.display = 'none';
        
        if (socket) {
            socket.disconnect();
            socket = null;
        }
        if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
        }
        
        if (turnstileWidgetId !== null && window.turnstile) {
            try {
                turnstile.remove(turnstileWidgetId);
            } catch (e) {}
            turnstileWidgetId = null;
        }
        
        const tsContainer = document.getElementById('turnstile-container');
        if (tsContainer) tsContainer.classList.remove('active');
        
        btnCreate.disabled = false;
        btnCreate.textContent = 'Получить защищенный адрес';
    }

    function showMailboxView() {
        stateCreate.style.display = 'none';
        stateMailbox.style.display = 'block';
        currentEmail.textContent = session.email;
        renderMessages();
        renderExpirationTimer();
    }

    function renderExpirationTimer() {
        if (!session || !session.expiresAt) return;
        
        // Remove existing timer if any
        const existingTimer = document.getElementById('expiration-timer');
        if (existingTimer) existingTimer.remove();
        if (timerInterval) clearInterval(timerInterval);

        const timerDiv = document.createElement('div');
        timerDiv.id = 'expiration-timer';
        timerDiv.className = 'expiration-timer';
        
        const emailDisplay = document.querySelector('.email-display');
        if (emailDisplay) {
            emailDisplay.parentNode.insertBefore(timerDiv, emailDisplay.nextSibling);
        }

        function updateTimer() {
            const now = new Date();
            const expires = new Date(session.expiresAt);
            const diff = expires - now;

            if (diff <= 0) {
                timerDiv.innerHTML = '<span class="timer-icon">⚠️</span> <span>Ящик истёк</span>';
                timerDiv.classList.add('expired');
                clearInterval(timerInterval);
                return;
            }

            const days = Math.floor(diff / (1000 * 60 * 60 * 24));
            const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

            let timeText;
            if (days > 7) {
                const weeks = Math.floor(days / 7);
                const remainDays = days % 7;
                timeText = `${weeks} нед. ${remainDays} дн.`;
            } else if (days > 0) {
                timeText = `${days} дн. ${hours} ч.`;
            } else {
                timeText = `${hours} ч. ${minutes} мин.`;
            }

            timerDiv.innerHTML = `<span class="timer-icon">⏳</span> <span>Ящик активен ещё <strong>${timeText}</strong></span>`;

            if (days <= 3) {
                timerDiv.classList.add('warning');
            }
        }

        updateTimer();
        timerInterval = setInterval(updateTimer, 60000); // Update every minute
    }

    function requestNotificationPermission() {
        if (!('Notification' in window)) return;
        
        if (Notification.permission === 'granted') {
            notificationsEnabled = true;
            return;
        }
        
        if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(permission => {
                notificationsEnabled = (permission === 'granted');
            });
        }
    }

    function showNewMailNotification(count) {
        // Sound notification (subtle beep)
        try {
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.frequency.value = 880;
            osc.type = 'sine';
            gain.gain.value = 0.1;
            osc.start();
            osc.stop(audioCtx.currentTime + 0.15);
        } catch (e) {}

        // Browser notification
        if (notificationsEnabled && document.hidden) {
            const notification = new Notification('Repozis TempMail', {
                body: `Новое письмо в ${session.email}`,
                icon: '/favicon.png',
                tag: 'new-mail'
            });
            notification.onclick = () => {
                window.focus();
                notification.close();
            };
        }

        // Tab title blink
        if (document.hidden) {
            let blinkOn = true;
            const blinkInterval = setInterval(() => {
                document.title = blinkOn ? '📬 Новое письмо!' : originalTitle;
                blinkOn = !blinkOn;
            }, 1000);
            
            const stopBlink = () => {
                clearInterval(blinkInterval);
                document.title = originalTitle;
                document.removeEventListener('visibilitychange', stopBlink);
            };
            document.addEventListener('visibilitychange', stopBlink);
        }
    }

    async function handleCreateMailClick() {
        if (!window.turnstile) {
            alert('Скрипт защиты еще не загрузился. Попробуйте через пару секунд.');
            return;
        }

        if (turnstileWidgetId === null) {
            btnCreate.disabled = true;
            btnCreate.setAttribute('aria-busy', 'true');
            btnCreate.textContent = 'Проверка безопасности...';

            const tsContainer = document.getElementById('turnstile-container');
            tsContainer.classList.add('active');

            try {
                turnstileWidgetId = turnstile.render('#turnstile-container', {
                    sitekey: "0x4AAAAAAC_wnvbLD0oC1nKV",
                    callback: function(token) {
                        createMailWithToken(token);
                    },
                    "error-callback": function(errorCode) {
                        console.error("Turnstile error:", errorCode);
                        alert("Не удалось пройти проверку. Попробуйте ещё раз.");
                        btnCreate.disabled = false;
                        btnCreate.removeAttribute('aria-busy');
                        btnCreate.textContent = 'Получить защищенный адрес';
                        turnstile.reset(turnstileWidgetId);
                        document.getElementById('turnstile-container').classList.remove('active');
                    }
                });
            } catch (e) {
                console.error("Turnstile render err:", e);
                alert("Ошибка загрузки проверки на бота.");
                btnCreate.disabled = false;
                btnCreate.removeAttribute('aria-busy');
                btnCreate.textContent = 'Получить защищенный адрес';
                turnstileWidgetId = null;
                document.getElementById('turnstile-container').classList.remove('active');
            }
        }
    }

    async function createMailWithToken(token) {
        btnCreate.textContent = 'Создаем...';
        
        try {
            const res = await fetch('/api/create', { 
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ turnstileToken: token })
            });
            
            if (!res.ok) {
                if (res.status === 403) {
                    throw new Error('Проверка безопасности не пройдена. Ваш IP подозревается в автоматизированных действиях.');
                }
                throw new Error('API Error');
            }
            const data = await res.json();
            
            session = data;
            localStorage.setItem('temp_mail_session', JSON.stringify(data));
            
            // Cleanup turnstile
            if (turnstileWidgetId !== null) {
                try { turnstile.remove(turnstileWidgetId); } catch(e){}
                turnstileWidgetId = null;
            }
            document.getElementById('turnstile-container').classList.remove('active');
            
            showMailboxView();
            initSocket();
            fetchMessages();
            requestNotificationPermission();
            
            pollInterval = setInterval(fetchMessages, 5000);
        } catch (e) {
            alert(e.message || 'Ошибка при создании почты. Пожалуйста, попробуйте позже.');
            btnCreate.disabled = false;
            btnCreate.removeAttribute('aria-busy');
            btnCreate.textContent = 'Получить защищенный адрес';
            if (turnstileWidgetId !== null && window.turnstile) {
                turnstile.reset(turnstileWidgetId);
            }
        }
    }

    function initSocket() {
        if (!session) return;
        
        socket = io();
        socket.on('connect', () => {
             socket.emit('join', { username: session.username, id: session.id });
        });
        
        socket.on('new_mail', () => {
            console.log('Real-time notification: New mail arrived!');
            showNewMailNotification();
            fetchMessages();
        });
    }

    async function fetchMessages() {
        if (!session) return;

        try {
            const res = await fetch(`/api/messages/${session.username}`, {
                headers: { 'X-Session-ID': session.id }
            });
            
            if (res.ok) {
                const data = await res.json();
                messages = data;
                renderMessages();
            } else if (res.status === 403 || res.status === 401) {
                // Session expired or invalid
                console.warn('Session expired from API');
                handleClearSession(true);
            }
        } catch (e) {
            console.error('Fetch error:', e);
        }
    }

    function renderMessages() {
        messageCount.textContent = messages.length;
        
        if (messages.length === 0) {
            emptyState.style.display = 'block';
            messagesList.innerHTML = '';
        } else {
            emptyState.style.display = 'none';
            messagesList.innerHTML = '';
            
            messages.forEach(msg => {
                const isExpanded = expandedId === msg.id;
                
                const itemDiv = document.createElement('div');
                itemDiv.className = `message-item ${isExpanded ? 'expanded' : ''}`;
                itemDiv.dataset.id = msg.id;
                
                // Summary part
                const summaryDiv = document.createElement('div');
                summaryDiv.className = 'message-summary';
                
                const metaDiv = document.createElement('div');
                metaDiv.className = 'message-meta';
                
                const fromDiv = document.createElement('div');
                fromDiv.className = 'from';
                fromDiv.textContent = msg.from || 'Неизвестный отправитель';
                
                const dateSpan = document.createElement('span');
                dateSpan.className = 'date';
                dateSpan.textContent = new Date(msg.date).toLocaleTimeString();
                
                metaDiv.appendChild(fromDiv);
                metaDiv.appendChild(dateSpan);
                
                const subDiv = document.createElement('div');
                subDiv.className = 'subject';
                subDiv.textContent = msg.subject || 'Без темы';
                
                summaryDiv.appendChild(metaDiv);
                summaryDiv.appendChild(subDiv);
                itemDiv.appendChild(summaryDiv);
                
                // Toggle event
                itemDiv.addEventListener('click', () => {
                    expandedId = isExpanded ? null : msg.id;
                    renderMessages();
                });
                
                // Content part
                if (isExpanded) {
                    const contentDiv = document.createElement('div');
                    contentDiv.className = 'message-content';
                    contentDiv.addEventListener('click', e => e.stopPropagation());
                    
                    // Extracted Data Area
                    if (msg.extracted_code || msg.extracted_link) {
                        const extractedDiv = document.createElement('div');
                        extractedDiv.className = 'extracted-data';
                        
                        if (msg.extracted_code) {
                            const codeBlock = document.createElement('div');
                            codeBlock.className = 'otp-block';
                            codeBlock.innerHTML = `
                                <span>Код подтверждения: <strong>${msg.extracted_code}</strong></span>
                                <button class="btn btn-sm btn-primary btn-copy-otp">Копировать</button>
                            `;
                            codeBlock.querySelector('.btn-copy-otp').onclick = () => {
                                copyToClipboard(msg.extracted_code, () => {
                                    codeBlock.querySelector('.btn-copy-otp').textContent = '✓';
                                    setTimeout(() => codeBlock.querySelector('.btn-copy-otp').textContent = 'Копировать', 2000);
                                });
                            };
                            extractedDiv.appendChild(codeBlock);
                        }

                        if (msg.extracted_link) {
                            const linkBlock = document.createElement('div');
                            linkBlock.className = 'link-block';
                            const shortLink = msg.extracted_link.length > 50 ? msg.extracted_link.substring(0, 47) + '...' : msg.extracted_link;
                            linkBlock.innerHTML = `
                                <span>Ссылка для активации:</span>
                                <a href="${msg.extracted_link}" target="_blank" class="activation-link">${shortLink}</a>
                            `;
                            extractedDiv.appendChild(linkBlock);
                        }
                        
                        contentDiv.appendChild(extractedDiv);
                    }

                    // Display Attachments
                    if (msg.attachments && msg.attachments.length > 0) {
                        const attachmentsDiv = document.createElement('div');
                        attachmentsDiv.className = 'attachments-section';
                        attachmentsDiv.innerHTML = '<h5>Вложения:</h5>';
                        
                        const list = document.createElement('div');
                        list.className = 'attachments-list';
                        
                        msg.attachments.forEach((att, idx) => {
                            const attItem = document.createElement('div');
                            attItem.className = 'attachment-item';
                            
                            const nameSpan = document.createElement('span');
                            nameSpan.className = 'att-name';
                            nameSpan.textContent = att.filename;
                            
                            const actions = document.createElement('div');
                            actions.className = 'att-actions';
                            
                            const btnDownload = document.createElement('a');
                            btnDownload.className = 'btn btn-sm btn-outline';
                            btnDownload.textContent = '💾 Скачать';
                            btnDownload.href = `/api/attachment/${session.username}/${msg.id}/${idx}?token=${session.id}&download=1`;
                            btnDownload.setAttribute('download', att.filename);
                            // Add session header via a trick usually (though for simple GET it's hard without blob)
                            // We will use a special approach in the backend to allow this or just pass as query but for security header is better.
                            // For simplicity here, let's assume we use query or rely on browser fetch. 
                            // Since it's a link, we can't easily add headers. I'll make the backend allow this via query for attachments if needed or use token.
                            
                            const btnPreview = document.createElement('button');
                            btnPreview.className = 'btn btn-sm btn-ghost';
                            btnPreview.textContent = '👁️ Просмотр';
                            btnPreview.onclick = () => previewAttachment(msg.id, idx, att);
                            
                            actions.appendChild(btnPreview);
                            actions.appendChild(btnDownload);
                            
                            attItem.appendChild(nameSpan);
                            attItem.appendChild(actions);
                            list.appendChild(attItem);
                        });
                        
                        attachmentsDiv.appendChild(list);
                        contentDiv.appendChild(attachmentsDiv);
                    }

                    const bodyDiv = document.createElement('div');
                    bodyDiv.className = 'message-body';
                    bodyDiv.innerHTML = DOMPurify.sanitize(msg.html || msg.text || 'Нет содержимого');
                    
                    contentDiv.appendChild(bodyDiv);
                    itemDiv.appendChild(contentDiv);
                }
                
                messagesList.appendChild(itemDiv);
            });
        }
    }

    function handleCopyEmail() {
        const text = session.email;
        
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(showCopiedState);
        } else {
            // Fallback
            const textArea = document.createElement("textarea");
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            try {
                document.execCommand('copy');
                showCopiedState();
            } catch (err) {
                alert('Не удалось скопировать. Пожалуйста, выделите текст вручную.');
            }
            document.body.removeChild(textArea);
        }
    }

    function showCopiedState() {
        btnCopy.textContent = '✓ Скопировано!';
        btnCopy.classList.add('btn-success');
        setTimeout(() => {
            btnCopy.textContent = 'Копировать';
            btnCopy.classList.remove('btn-success');
        }, 2000);
    }

    function previewAttachment(msgId, idx, att) {
        previewFilename.textContent = att.filename;
        previewBody.innerHTML = 'Загрузка...';
        previewModal.style.display = 'flex';

        const url = `/api/attachment/${session.username}/${msgId}/${idx}?token=${session.id}`;
        
        if (att.contentType.startsWith('image/')) {
            previewBody.innerHTML = `<img src="${url}" style="max-width: 100%; max-height: 70vh; border-radius: 8px;">`;
        } else if (att.contentType === 'text/html') {
            previewBody.innerHTML = `<iframe src="${url}" sandbox="allow-popups" style="width: 100%; height: 60vh; min-height: 300px; border: none; background: white; border-radius: 8px;"></iframe>`;
        } else if (att.contentType.startsWith('text/') || att.filename.endsWith('.js') || att.filename.endsWith('.py')) {
            // For text files, fetch and display
            fetch(url, { headers: { 'X-Session-ID': session.id }})
                .then(r => r.text())
                .then(text => {
                    previewBody.innerHTML = `<pre style="background: #f8f9fa; padding: 15px; border-radius: 8px; overflow: auto; max-height: 500px; text-align: left; font-size: 14px;"><code>${DOMPurify.sanitize(text)}</code></pre>`;
                });
        } else {
            previewBody.innerHTML = `<div class="text-center p-5">Предпросмотр недоступен для этого типа файла.<br><br><a href="${url}&download=1" class="btn btn-primary">Скачать файл</a></div>`;
        }
    }

    function closeModal() {
        previewModal.style.display = 'none';
        previewBody.innerHTML = '';
    }

    async function handleClearSession(force = false) {
        if (force || confirm('Вы уверены? Доступ к текущему адресу будет потерян.')) {
            // Inform server about deletion if session exists
            if (session) {
                try {
                    await fetch(`/api/mailbox/${session.username}`, {
                        method: 'DELETE',
                        headers: { 'X-Session-ID': session.id }
                    });
                } catch (e) {
                    console.error('Failed to notify server about deletion:', e);
                }
            }
            
            localStorage.removeItem('temp_mail_session');
            session = null;
            messages = [];
            expandedId = null;
            showCreateView();
        }
    }

    // Start everything
    init();
});
