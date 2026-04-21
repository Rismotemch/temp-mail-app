const express = require('express');
const compression = require('compression');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');
const cron = require('node-cron');
const http = require('http');
const { Server } = require('socket.io');
const chokidar = require('chokidar');
const rateLimit = require('express-rate-limit');
const { addMailbox, removeMailbox } = require('./lib/mail-manager');
const { getMessages } = require('./lib/maildir-reader');

const TURNSTILE_SECRET = '0x4AAAAAAC_wntHdb92Gi3b2Lgc9j32Ea-g';

async function verifyTurnstileToken(token, ip) {
    if (!token) return false;
    const formData = new URLSearchParams();
    formData.append('secret', TURNSTILE_SECRET);
    formData.append('response', token);
    if (ip) formData.append('remoteip', ip);

    try {
        const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            body: formData
        });
        const outcome = await result.json();
        return outcome.success;
    } catch (e) {
        console.error('Turnstile error:', e);
        return false;
    }
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = 3333;
const DB_PATH = path.join(__dirname, 'data', 'temp-mail.db');
const VMAIL_ROOT = '/var/vmail/repozis.ru';

// Security & SEO Headers Middleware (Moved to top for reliability)
app.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN'); 
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    
    const csp = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://yandex.ru https://*.yandex.ru https://*.yandex.com https://*.yandex.md https://*.yandex.by https://*.yandex.kz https://yastatic.net https://*.yastatic.net https://*.adfox.ru https://*.yandexadexchange.net https://challenges.cloudflare.com https://unpkg.com https://cdnjs.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "img-src 'self' data: https://yandex.ru https://*.yandex.ru https://*.yandex.com https://*.yandex.md https://*.yandex.by https://*.yandex.kz https://avatars.mds.yandex.net https://yastatic.net https://*.yastatic.net https://*.yandex.net https://*.yandexadexchange.net https://*.onelink.me https://*.adriver.ru",
        "connect-src 'self' https://yandex.ru https://*.yandex.ru https://*.yandex.com https://*.yandex.md https://*.yandex.by https://*.yandex.kz wss://*.yandex.ru wss://*.yandex.com wss://*.yandex.md wss://*.yandex.by wss://*.yandex.kz https://*.adfox.ru wss://temp.repozis.ru https://challenges.cloudflare.com https://*.yandex.net https://*.yastatic.net https://*.yandexadexchange.net",
        "frame-src 'self' https://yandex.ru https://*.yandex.ru https://*.yandex.com https://*.yandex.md https://*.yandex.by https://*.yandex.kz https://*.adfox.ru https://challenges.cloudflare.com https://yastatic.net https://*.yastatic.net",
        "font-src 'self' https://fonts.gstatic.com https://yastatic.net https://*.yastatic.net",
        "media-src 'self' data: https://*.yandex.ru https://*.yastatic.net https://*.strm.yandex.net",
        "upgrade-insecure-requests"
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);

    res.setHeader('X-Robots-Tag', 'index, follow, max-image-preview:large, max-snippet:-1, max-snippet:-1, max-video-preview:-1');
    res.setHeader('Link', '<https://temp.repozis.ru/sitemap.xml>; rel="sitemap"');
    next();
});

app.use(express.json());
app.use(compression());

// Static files with 7-day caching for assets
app.use(express.static(path.join(__dirname, 'public'), {
    maxAge: '7d',
    setHeaders: (res, path) => {
        if (path.endsWith('.html')) {
            // Lower cache for HTML to allow quick updates
            res.setHeader('Cache-Control', 'public, max-age=3600');
        }
    }
}));

// DB Setup
const db = new sqlite3.Database(DB_PATH);
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS addresses (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME,
    webhook_url TEXT,
    webhook_status TEXT
  )`);
});

// SSRF Protection Helper
function isSafeUrl(urlString) {
    try {
        const url = new URL(urlString);
        const protocol = url.protocol;
        if (protocol !== 'http:' && protocol !== 'https:') return false;
        
        const hostname = url.hostname;
        // Block private networks and localhost
        const privateRanges = [
            /^127\./, /^10\./, /^172\.(1[6-9]|2[0-9]|3[0-1])\./, /^192\.168\./,
            /^localhost$/, /^0\.0\.0\.0$/
        ];
        return !privateRanges.some(regex => regex.test(hostname));
    } catch (e) {
        return false;
    }
}

// Socket.io
io.on('connection', (socket) => {
  socket.on('join', (data) => {
    const { username, id } = data || {};
    if (!username || !id) return;
    
    db.get('SELECT id FROM addresses WHERE username = ?', [username], (err, row) => {
      if (err || !row || row.id !== id) {
        console.log(`Unauthorized socket join attempt for ${username}`);
        return;
      }
      socket.join(username);
      console.log(`Socket ${socket.id} joined room: ${username}`);
    });
  });
});

// FS Watcher for Real-time Mail
const watcher = chokidar.watch(VMAIL_ROOT, {
  ignored: /(^|[\/\\])\../,
  persistent: true,
  depth: 2
});

watcher.on('add', (filePath) => {
  // Check if it's in a 'new' folder: /var/vmail/repozis.ru/username/new/file
  if (filePath.includes('/new/')) {
    const parts = filePath.split('/');
    const usernameIndex = parts.indexOf('repozis.ru') + 1;
    if (usernameIndex > 0 && usernameIndex < parts.length) {
      const username = parts[usernameIndex];
      console.log(`New mail detected for ${username}, notifying sockets...`);
      io.to(username).emit('new_mail');
    }
  }
});

// API Routes
const createLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // Limit each IP to 5 create requests per `window` (here, per minute)
  message: { error: 'Too many requests to create an address. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// --- REST API v1 ---

const apiV1Limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'API rate limit exceeded' },
  standardHeaders: true,
  legacyHeaders: false,
});

// GET /api/v1/generate
app.get('/api/v1/generate', apiV1Limiter, async (req, res) => {
  try {
    const username = `tmp_${crypto.randomBytes(6).toString('hex')}`;
    const id = crypto.randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 70);

    await addMailbox(username);

    db.run(
      'INSERT INTO addresses (id, username, expires_at) VALUES (?, ?, ?)',
      [id, username, expiresAt.toISOString()],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ 
          status: 'success',
          email: `${username}@repozis.ru`, 
          session_id: id,
          expires_at: expiresAt 
        });
      }
    );
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate email' });
  }
});

// GET /api/v1/messages?email={email}
app.get('/api/v1/messages', apiV1Limiter, async (req, res) => {
  try {
    const { email } = req.query;
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email parameter is required' });
    }

    const username = email.split('@')[0];

    db.get('SELECT id FROM addresses WHERE username = ?', [username], async (err, row) => {
      if (err) return res.status(500).json({ error: 'Database error' });
      if (!row) return res.status(404).json({ error: 'Mailbox not found' });
      
      try {
        const messages = await getMessages(username);
        messages.forEach(msg => {
          if (msg.attachments) {
            msg.attachments.forEach(att => delete att.content);
          }
        });
        res.json({ status: 'success', messages });
      } catch (err) {
        res.status(500).json({ error: 'Failed to fetch messages' });
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// --- Existing API Routes ---

app.post('/api/create', createLimiter, async (req, res) => {
  try {
    const { turnstileToken } = req.body;
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    
    const isValid = await verifyTurnstileToken(turnstileToken, ip);
    if (!isValid) {
      return res.status(403).json({ error: 'Turnstile check failed' });
    }

    const username = `tmp_${crypto.randomBytes(6).toString('hex')}`;
    const id = crypto.randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 70); // 10 weeks = 70 days

    await addMailbox(username);

    db.run(
      'INSERT INTO addresses (id, username, expires_at) VALUES (?, ?, ?)',
      [id, username, expiresAt.toISOString()],
      (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id, username, email: `${username}@repozis.ru`, expiresAt });
      }
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create mailbox' });
  }
});

app.get('/api/messages/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const sessionId = req.headers['x-session-id'];

    if (!sessionId) {
      return res.status(401).json({ error: 'Unauthorized: Missing session ID' });
    }

    db.get('SELECT id FROM addresses WHERE username = ?', [username], async (err, row) => {
      if (err || !row || row.id !== sessionId) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      
      try {
        const messages = await getMessages(username);
        messages.forEach(msg => {
          if (msg.attachments) {
            msg.attachments.forEach(att => delete att.content);
          }
        });
        res.json(messages);
      } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch messages' });
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/mailbox/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const sessionId = req.headers['x-session-id'];

    if (!sessionId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    db.get('SELECT id FROM addresses WHERE username = ?', [username], async (err, row) => {
      if (err || !row || row.id !== sessionId) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      try {
        console.log(`Immediate mailbox deletion requested for: ${username}`);
        await removeMailbox(username);
        db.run('DELETE FROM addresses WHERE username = ?', [username]);
        res.json({ status: 'success' });
      } catch (err) {
        console.error(`Deletion failed for ${username}:`, err);
        res.status(500).json({ error: 'Failed to delete mailbox' });
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Download Attachment
app.get('/api/attachment/:username/:messageId/:index', async (req, res) => {
  try {
    const { username, messageId, index } = req.params;
    const sessionId = req.headers['x-session-id'] || req.query.token;
    const download = req.query.download === '1';

    if (!sessionId) return res.status(401).json({ error: 'Unauthorized' });

    db.get('SELECT id FROM addresses WHERE username = ?', [username], async (err, row) => {
      if (err || !row || row.id !== sessionId) return res.status(403).json({ error: 'Forbidden' });

      try {
        const messages = await getMessages(username);
        const msg = messages.find(m => m.id === messageId);
        if (!msg || !msg.attachments || !msg.attachments[index]) {
          return res.status(404).json({ error: 'Attachment not found' });
        }

        const attachment = msg.attachments[index];
        const content = attachment.content; // Buffer
        
        // Security & Proxy Headers
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-cache, no-transform'); // Strict no-transform
        
        const fileNameEncoded = encodeURIComponent(attachment.filename).replace(/['()]/g, escape).replace(/\*/g, '%2A');
        
        if (download) {
            // Force download via octet-stream and RFC 5987 header
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="${fileNameEncoded}"; filename*=UTF-8''${fileNameEncoded}`);
        } else {
            // Inline preview (e.g. for images or HTML sandbox)
            res.setHeader('Content-Type', attachment.contentType || 'application/octet-stream');
            res.setHeader('Content-Disposition', `inline; filename="${fileNameEncoded}"; filename*=UTF-8''${fileNameEncoded}`);
        }

        res.send(content);
      } catch (err) {
        res.status(500).json({ error: 'Error fetching attachment' });
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Internal server error' });
  }
});



// Cleanup Job (Daily at midnight)
cron.schedule('0 0 * * *', async () => {
  console.log('Running cleanup job...');
  db.all('SELECT username FROM addresses WHERE expires_at < CURRENT_TIMESTAMP', [], async (err, rows) => {
    if (err) return console.error(err);
    for (const row of rows) {
      console.log(`Deleting expired mailbox: ${row.username}`);
      try {
        await removeMailbox(row.username);
        db.run('DELETE FROM addresses WHERE username = ?', [row.username]);
      } catch (e) {
        console.error(`Failed to delete ${row.username}:`, e);
      }
    }
  });
});

// 404 Handler — must be last route
app.use((req, res) => {
    res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

server.listen(PORT, () => {
  console.log(`TempMail Backend listening on port ${PORT}`);
});
