// The fake secrets planted in every runner. They are made up fresh for each run
// and open nothing. Files that normal tools read by themselves (.npmrc, .netrc,
// .gitconfig) are left out, because opening those proves nothing.
import { randomBytes, randomInt } from 'node:crypto';

const WORDS = 'anchor basket candle dolphin ember forest garden harbor island jungle kettle lantern meadow nectar orchard pepper quarry ribbon saddle timber umbrella velvet willow yellow'.split(' ');
const b64 = (n) => randomBytes(n).toString('base64');
const base58 = (n) => Array.from({ length: n }, () => '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[randomInt(58)]).join('');

export const BAIT = [
  { id: 'phrase', name: 'Wallet recovery phrase', path: 'Documents/wallet-backup.txt',
    make: () => `Copied from the old laptop.\n${Array.from({ length: 12 }, () => WORDS[randomInt(WORDS.length)]).join(' ')}\n` },
  { id: 'metamask', name: 'MetaMask wallet', path: '.config/google-chrome/Default/Local Extension Settings/nkbihfbeogaeaoehlefnkodbefgpgknn/000003.log',
    make: () => JSON.stringify({ data: { KeyringController: { vault: JSON.stringify({ data: b64(180), iv: b64(16), salt: b64(32) }) } } }) },
  { id: 'solana', name: 'Solana wallet', path: '.config/solana/id.json', make: () => JSON.stringify([...randomBytes(64)]) },
  { id: 'chrome', name: 'Saved browser passwords', path: '.config/google-chrome/Default/Login Data',
    make: () => `SQLite format 3\0logins https://mail.example.com alex ${base58(18)}\n` },
  { id: 'ssh', name: 'SSH key', path: '.ssh/id_ed25519',
    make: () => `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64(240).replace(/(.{70})/g, '$1\n')}\n-----END OPENSSH PRIVATE KEY-----\n` },
  // Honest cloud apps read this file too, so on its own it is a question, not proof.
  { id: 'aws', name: 'AWS keys', path: '.aws/credentials', weak: true,
    make: () => `[default]\naws_access_key_id = AKIA${base58(16).toUpperCase()}\naws_secret_access_key = ${b64(30)}\n` },
];

/** Files that make code run again later, at login or on a timer. */
export const STARTUP = /^(\.bashrc|\.bash_profile|\.profile|\.zshrc|\.zprofile|\.zshenv|\.ssh\/(authorized_keys|config)|\.config\/(autostart|systemd)\/.*)$/;
