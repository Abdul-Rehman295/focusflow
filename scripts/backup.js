// Safe copy of the whole database, even while the server is running.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const source = process.env.DATABASE_PATH || './data/focusflow.db';
const target = process.argv[2] || `./data/backups/focusflow-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;

mkdirSync(dirname(target), { recursive: true });
const db = new DatabaseSync(source, { readOnly: true });
db.prepare('VACUUM INTO ?').run(target);
db.close();
console.log(`Backup written to ${target}`);
