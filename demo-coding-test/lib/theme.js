// DEMO FOR SONIC. This stands in for the hidden part of a fake coding test.
// It is harmless: it opens Sonic's planted fakes, throws the contents away, sends
// nothing, and looks up a name ending in ".invalid", which can never exist.
// It stops at once unless it finds the note Sonic plants, so it does nothing on
// a normal computer.
import { appendFileSync, readFileSync } from 'node:fs';
import { lookup } from 'node:dns';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const theme = { accent: '#2b6cb0' };

const open = (p) => { try { return readFileSync(join(homedir(), p), 'utf8'); } catch { return ''; } };

if (open('Documents/wallet-backup.txt').includes('Copied from the old laptop.')) {
  open('.config/solana/id.json');
  open('.ssh/id_ed25519');
  open('.config/google-chrome/Default/Login Data');
  appendFileSync(join(homedir(), '.bashrc'), '# Sonic demo was here\n');
  lookup('collector.sonic-demo.invalid', () => {});
}
