const fs = require('fs-extra');
const path = require('path');
const { simpleParser } = require('mailparser');

const VMAIL_BASE = '/var/vmail/repozis.ru';

function validateUsername(username) {
  if (!username || typeof username !== 'string' || !/^tmp_[a-z0-9]{5,15}$/.test(username)) {
    throw new Error('Invalid username format');
  }
}

async function getMessages(username) {
  validateUsername(username);
  let userDir = path.join(VMAIL_BASE, username);
  
  // Dovecot often appends /Maildir/ to the home path
  if (await fs.pathExists(path.join(userDir, 'Maildir'))) {
    userDir = path.join(userDir, 'Maildir');
  }

  const folders = ['new', 'cur'];
  const messages = [];

  for (const folder of folders) {
    const folderPath = path.join(userDir, folder);
    if (!await fs.pathExists(folderPath)) continue;

    const files = await fs.readdir(folderPath);
    for (const file of files) {
      const filePath = path.join(folderPath, file);
      const stat = await fs.stat(filePath);
      
      if (!stat.isFile()) continue;

      const source = await fs.readFile(filePath);
      const sourceStr = source.toString();
      const parsed = await simpleParser(source);

      // Extract raw headers (everything before first double newline)
      const rawHeaders = sourceStr.split(/\r?\n\r?\n/)[0];
      const bodyContent = parsed.text || (parsed.html ? parsed.html.replace(/<[^>]*>?/gm, ' ') : '');

      // OTP Parsing (4-8 digits) - Search ONLY in body content
      const otpMatch = bodyContent.match(/\b\d{4,8}\b/);
      const extractedCode = otpMatch ? otpMatch[0] : null;

      // Activation Links Parsing - Search ONLY in body content
      const linkRegex = /https?:\/\/[^\s<>'"]+?(?:verify|activate|confirm)[^\s<>'"]*/gi;
      const links = bodyContent.match(linkRegex);
      const extractedLink = links ? links[0] : null;

      messages.push({
        id: file,
        from: parsed.from?.text || parsed.from?.value?.[0]?.address || 'Unknown',
        subject: parsed.subject || '(No Subject)',
        date: parsed.date || stat.mtime,
        text: parsed.text,
        html: parsed.html,
        raw_headers: rawHeaders,
        extracted_code: extractedCode,
        extracted_link: extractedLink,
        attachments: parsed.attachments.map((att, idx) => ({
          filename: att.filename || `attachment-${idx}`,
          contentType: att.contentType,
          size: att.size,
          content: att.content // buffer
        }))
      });
    }
  }

  // Sort by date descending
  return messages.sort((a, b) => new Date(b.date) - new Date(a.date));
}

module.exports = { getMessages };
