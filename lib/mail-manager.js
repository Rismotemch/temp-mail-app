const fs = require('fs-extra');
const { execSync } = require('child_process');
const path = require('path');

const VMAILBOX_PATH = '/etc/postfix/vmailbox';
const DOVECOT_USERS_PATH = '/etc/dovecot/users';
const DOMAIN = 'repozis.ru';
const DUMMY_HASH = '{SHA512-CRYPT}$6$l.eXcfhc1aQtK5N9$PMtljPpKsAf6zuDfZ7diEdNZB9pPIYR857NMEVBUiXymu9M5gbNrzUVzXQ9ctHs1vrr1x0eo9BoqL08UR5lCz0';

function validateUsername(username) {
  if (!username || typeof username !== 'string' || !/^tmp_[a-z0-9]{5,15}$/.test(username)) {
    throw new Error('Invalid username format');
  }
}

async function addMailbox(username) {
  validateUsername(username);
  const fullEmail = `${username}@${DOMAIN}`;
  
  // 1. Update Postfix vmailbox
  let vmailbox = await fs.readFile(VMAILBOX_PATH, 'utf8');
  if (!vmailbox.includes(fullEmail)) {
    vmailbox += `\n${fullEmail} OK`;
    await fs.writeFile(VMAILBOX_PATH, vmailbox);
    execSync(`postmap ${VMAILBOX_PATH}`);
  }

  // 2. Update Dovecot users
  let dovecotUsers = await fs.readFile(DOVECOT_USERS_PATH, 'utf8');
  if (!dovecotUsers.includes(fullEmail)) {
    // Format: user@domain:hash:::::
    dovecotUsers += `\n${fullEmail}:${DUMMY_HASH}:::::`;
    await fs.writeFile(DOVECOT_USERS_PATH, dovecotUsers);
  }
}

async function removeMailbox(username) {
  validateUsername(username);
  const fullEmail = `${username}@${DOMAIN}`;
  
  // 1. Remove from vmailbox
  let vmailbox = await fs.readFile(VMAILBOX_PATH, 'utf8');
  const vLines = vmailbox.split('\n').filter(line => !line.startsWith(fullEmail));
  await fs.writeFile(VMAILBOX_PATH, vLines.join('\n'));
  execSync(`postmap ${VMAILBOX_PATH}`);

  // 2. Remove from dovecot users
  let dovecotUsers = await fs.readFile(DOVECOT_USERS_PATH, 'utf8');
  const dLines = dovecotUsers.split('\n').filter(line => !line.startsWith(fullEmail));
  await fs.writeFile(DOVECOT_USERS_PATH, dLines.join('\n'));

  // 3. Delete maildir
  const maildir = `/var/vmail/${DOMAIN}/${username}`;
  if (await fs.pathExists(maildir)) {
    await fs.remove(maildir);
  }
}

module.exports = { addMailbox, removeMailbox };
