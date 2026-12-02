import 'dotenv/config';
import readline from 'readline';
import { validatePasswordStrength } from './auth.ts';
import { db, hashPasswordSync, initDatabase } from './db.ts';

function askQuestion(rl: readline.Interface, prompt: string): Promise<string> {
  return new Promise((resolve) => rl.question(prompt, (ans) => resolve(ans.trim())));
}

async function run() {
  initDatabase();

  const existing = db.prepare("SELECT id, email, username FROM users WHERE role = 'admin' LIMIT 1").get() as
    | { id: number; email: string; username: string | null }
    | undefined;

  if (existing) {
    console.log(`Admin account already initialized (${existing.email}). Exiting without changes.`);
    process.exit(0);
  }

  let email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  let username = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
  let name = (process.env.ADMIN_NAME || 'Karnataka State Health Admin').trim();
  let password = (process.env.ADMIN_INITIAL_PASSWORD || '').trim();

  if (!email || !password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (!name) name = (await askQuestion(rl, 'Admin Full Name [Karnataka State Health Admin]: ')) || 'Karnataka State Health Admin';
      if (!username) username = (await askQuestion(rl, 'Admin Username [admin]: ')) || 'admin';
      if (!email) email = (await askQuestion(rl, 'Admin Email: ')).toLowerCase();
      if (!password) password = await askQuestion(rl, 'Admin Password (8+ chars, upper/lower/digit/symbol): ');
    } finally {
      rl.close();
    }
  }

  if (!email || !password) {
    console.error('Error: Admin email and password are required.');
    process.exit(1);
  }

  const strengthErr = validatePasswordStrength(password);
  if (strengthErr) {
    console.error(`Error: ${strengthErr}`);
    process.exit(1);
  }

  const hash = hashPasswordSync(password);
  db.prepare(`
    INSERT INTO users (name, username, email, phone, address, district, role, password_hash)
    VALUES (?, ?, ?, '+91 80 2225 8900', 'Arogya Soudha, Bengaluru', 'Bengaluru Urban', 'admin', ?)
  `).run(name, username, email, hash);

  console.log(`Initial administrator account created for ${email} (username: ${username}).`);
}

run().catch((err) => {
  console.error('Failed to initialize admin:', err);
  process.exit(1);
});
