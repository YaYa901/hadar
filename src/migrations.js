const MIGRATIONS = [
  {
    version: '001-core',
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        public_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
      `CREATE TABLE IF NOT EXISTS buildings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        city TEXT NOT NULL,
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS memberships (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('committee','resident')),
        unit TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('pending','approved','removed')) DEFAULT 'pending',
        created_at TEXT NOT NULL,
        UNIQUE (building_id, user_id)
      )`,
      `CREATE INDEX IF NOT EXISTS memberships_building ON memberships(building_id, status)`,
      `CREATE TABLE IF NOT EXISTS providers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        service TEXT NOT NULL CHECK (service IN ('elevator','pump','cleaning','generator','other')),
        contact TEXT NOT NULL DEFAULT '',
        invite_code TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS providers_building ON providers(building_id)`,
      `CREATE TABLE IF NOT EXISTS provider_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE (provider_id, user_id)
      )`,
      `CREATE TABLE IF NOT EXISTS contracts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
        provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
        visits_per_month INTEGER NOT NULL CHECK (visits_per_month BETWEEN 1 AND 31),
        monthly_fee INTEGER NOT NULL CHECK (monthly_fee >= 0),
        starts_on TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS contracts_building ON contracts(building_id, active)`,
      `CREATE TABLE IF NOT EXISTS visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
        building_id INTEGER NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
        period TEXT NOT NULL,
        scheduled_for TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('scheduled','checked_in','witnessed','rejected','missed')) DEFAULT 'scheduled',
        technician_user_id INTEGER REFERENCES users(id),
        technician_name TEXT NOT NULL DEFAULT '',
        checked_in_at TEXT,
        photo_path TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS visits_building ON visits(building_id, scheduled_for)`,
      `CREATE INDEX IF NOT EXISTS visits_contract ON visits(contract_id, period)`,
      `CREATE TABLE IF NOT EXISTS witness_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visit_id INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        decision TEXT NOT NULL CHECK (decision IN ('approve','reject')),
        note TEXT NOT NULL DEFAULT '',
        decided_at TEXT NOT NULL,
        UNIQUE (visit_id, user_id)
      )`,
      `CREATE TABLE IF NOT EXISTS payouts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
        period TEXT NOT NULL,
        amount_due INTEGER NOT NULL,
        amount_released INTEGER NOT NULL,
        paid_at TEXT,
        paid_by INTEGER REFERENCES users(id),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        UNIQUE (contract_id, period)
      )`,
    ],
  },
];

export async function migrate(client, { log } = {}) {
  await client.execute({
    sql: 'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)',
    args: [],
  });
  const applied = await client.execute('SELECT version FROM schema_migrations');
  const done = new Set(applied.rows.map((row) => row.version));
  for (const migration of MIGRATIONS) {
    if (done.has(migration.version)) continue;
    for (const statement of migration.statements) {
      await client.execute(statement);
    }
    await client.execute({
      sql: 'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)',
      args: [migration.version, new Date().toISOString()],
    });
    if (log) log(`migration applied: ${migration.version}`);
  }
  return MIGRATIONS.map((migration) => migration.version);
}

export { MIGRATIONS };
