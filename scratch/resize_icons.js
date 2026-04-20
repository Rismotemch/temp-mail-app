const fs = require('fs');
const https = require('https');

// Since I can't easily install jimp, I'll try to use a simple PNG resizer if available
// or just use sharp if I can get the right command.
// Actually, let's try to use sharp-cli correctly.
// Usage: sharp -i input.png -o output.png resize 120 120

const spawn = require('child_process').spawnSync;

const input = '/root/.gemini/antigravity/brain/1b381d92-52c6-4294-a460-bc6dbd972618/tempmail_logo_base_1776661886465.png';

const resizes = [
    { name: 'favicon.png', size: 120 },
    { name: 'favicon-32x32.png', size: 32 },
    { name: 'favicon-16x16.png', size: 16 }
];

resizes.forEach(r => {
    console.log(`Resizing to ${r.size}...`);
    const result = spawn('npx', ['-y', 'sharp-cli', '-i', input, '-o', `/root/temp-mail-app/public/${r.name}`, 'resize', String(r.size), String(r.size)]);
    if (result.status !== 0) {
        console.error(`Error resizing to ${r.size}:`, result.stderr.toString());
    } else {
        console.log(`Done: ${r.name}`);
    }
});
