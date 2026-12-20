import { createClient } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { migrate } from './migrations.js';

const now = () => new Date().toISOString();
export const newPublicId = () => randomBytes(8).toString('hex');
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = (length) => {
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
};

export const buildingCode = () => code(6);
export const inviteCode = () => code(8);
export const todayIso = () => new Date().toISOString().slice(0, 10);
export const currentPeriod = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

export function monthDates(period) {
  const [year, mon] = String(period).split('-').map(Number);
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => `${period}-${String(index + 1).padStart(2, '0')}`);
}

export function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export async function openDb({ url, authToken, log } = {}) {
  const target = url ?? process.env.DATABASE_URL ?? 'file:data/hadar.db';
  if (target.startsWith('file:')) {
    const path = target.slice('file:'.length);
    if (path && !path.startsWith(':memory:')) mkdirSync(dirname(path), { recursive: true });
  }
  const client = createClient({ url: target, authToken: authToken ?? process.env.TURSO_AUTH_TOKEN });
  await migrate(client, { log });
  return client;
}

// المستخدمون والجلسات -----------------------------------------------------

export async function createUser(client, { name, email, passwordHash }) {
  await client.execute({
    sql: 'INSERT INTO users (public_id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    args: [newPublicId(), name, email, passwordHash, now()],
  });
  return findUserByEmail(client, email);
}

export async function findUserByEmail(client, email) {
  const result = await client.execute({ sql: 'SELECT * FROM users WHERE email = ?', args: [email] });
  return result.rows[0] ?? null;
}

export const createSession = (client, userId, token, ttlDays = 30) =>
  client.execute({
    sql: 'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    args: [token, userId, now(), new Date(Date.now() + ttlDays * 86400000).toISOString()],
  });

export const findSessionUser = (client, token) =>
  client
    .execute({
      sql: `SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
            WHERE sessions.token = ? AND sessions.expires_at > ?`,
      args: [token, now()],
    })
    .then((result) => result.rows[0] ?? null);

export const deleteSession = (client, token) =>
  client.execute({ sql: 'DELETE FROM sessions WHERE token = ?', args: [token] });

// العمارات والعضوية -------------------------------------------------------

export async function createBuilding(client, { userId, name, address, city }) {
  let value = buildingCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await client.execute({ sql: 'SELECT 1 FROM buildings WHERE code = ?', args: [value] });
    if (clash.rows.length === 0) break;
    value = buildingCode();
  }
  await client.execute({
    sql: 'INSERT INTO buildings (code, name, address, city, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    args: [value, name, address, city, userId, now()],
  });
  const building = await findBuildingByCode(client, value);
  await client.execute({
    sql: `INSERT INTO memberships (building_id, user_id, role, unit, status, created_at)
          VALUES (?, ?, 'committee', '', 'approved', ?)`,
    args: [building.id, userId, now()],
  });
  return building;
}

export const findBuildingByCode = (client, value) =>
  client
    .execute({ sql: 'SELECT * FROM buildings WHERE code = ?', args: [String(value ?? '').trim().toUpperCase()] })
    .then((result) => result.rows[0] ?? null);

export const findBuilding = (client, id) =>
  client.execute({ sql: 'SELECT * FROM buildings WHERE id = ?', args: [id] }).then((r) => r.rows[0] ?? null);

export const membershipOf = (client, buildingId, userId) =>
  client
    .execute({
      sql: 'SELECT * FROM memberships WHERE building_id = ? AND user_id = ?',
      args: [buildingId, userId],
    })
    .then((result) => result.rows[0] ?? null);

export async function listMyBuildings(client, userId) {
  const result = await client.execute({
    sql: `SELECT b.*, m.role, m.status,
                 (SELECT COUNT(*) FROM memberships x WHERE x.building_id = b.id AND x.status = 'approved') AS member_count,
                 (SELECT COUNT(*) FROM memberships x WHERE x.building_id = b.id AND x.status = 'pending') AS pending_count,
                 (SELECT COUNT(*) FROM contracts c WHERE c.building_id = b.id AND c.active = 1) AS contract_count
          FROM buildings b JOIN memberships m ON m.building_id = b.id
          WHERE m.user_id = ? AND m.status IN ('approved','pending')
          ORDER BY b.created_at DESC`,
    args: [userId],
  });
  return result.rows;
}

export async function requestMembership(client, { buildingId, userId, role = 'resident', unit = '' }) {
  const existing = await membershipOf(client, buildingId, userId);
  if (existing) return { error: 'already_member' };
  await client.execute({
    sql: `INSERT INTO memberships (building_id, user_id, role, unit, status, created_at)
          VALUES (?, ?, ?, ?, 'pending', ?)`,
    args: [buildingId, userId, role === 'committee' ? 'resident' : 'resident', unit, now()],
  });
  return { ok: true };
}

export const approveMember = (client, membershipId, buildingId) =>
  client.execute({
    sql: "UPDATE memberships SET status = 'approved' WHERE id = ? AND building_id = ? AND status = 'pending'",
    args: [membershipId, buildingId],
  });

export const removeMember = (client, membershipId, buildingId) =>
  client.execute({
    sql: "UPDATE memberships SET status = 'removed' WHERE id = ? AND building_id = ?",
    args: [membershipId, buildingId],
  });

export async function listMembers(client, buildingId) {
  const result = await client.execute({
    sql: `SELECT m.*, u.name, u.email FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.building_id = ? AND m.status <> 'removed' ORDER BY m.status, m.role DESC, m.created_at`,
    args: [buildingId],
  });
  return result.rows;
}

// المورّدون والفنيون -------------------------------------------------------

export async function createProvider(client, { buildingId, name, service, contact = '' }) {
  let value = inviteCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await client.execute({ sql: 'SELECT 1 FROM providers WHERE invite_code = ?', args: [value] });
    if (clash.rows.length === 0) break;
    value = inviteCode();
  }
  await client.execute({
    sql: 'INSERT INTO providers (building_id, name, service, contact, invite_code, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    args: [buildingId, name, service, contact, value, now()],
  });
  const result = await client.execute({ sql: 'SELECT * FROM providers WHERE invite_code = ?', args: [value] });
  return result.rows[0];
}

export async function listProviders(client, buildingId) {
  const result = await client.execute({
    sql: `SELECT p.*, (SELECT COUNT(*) FROM provider_users pu WHERE pu.provider_id = p.id) AS technician_count,
                 (SELECT COUNT(*) FROM contracts c WHERE c.provider_id = p.id AND c.active = 1) AS contract_count
          FROM providers p WHERE p.building_id = ? ORDER BY p.created_at`,
    args: [buildingId],
  });
  return result.rows;
}

export async function joinProvider(client, { invite, userId }) {
  const provider = await client.execute({
    sql: 'SELECT * FROM providers WHERE invite_code = ?',
    args: [String(invite ?? '').trim().toUpperCase()],
  });
  const row = provider.rows[0];
  if (!row) return { error: 'not_found' };
  const existing = await client.execute({
    sql: 'SELECT 1 FROM provider_users WHERE provider_id = ? AND user_id = ?',
    args: [row.id, userId],
  });
  if (existing.rows.length) return { error: 'already_joined' };
  await client.execute({
    sql: 'INSERT INTO provider_users (provider_id, user_id, created_at) VALUES (?, ?, ?)',
    args: [row.id, userId, now()],
  });
  return { ok: true, provider: row };
}

export const providersForUser = (client, userId, buildingId) =>
  client
    .execute({
      sql: `SELECT p.* FROM providers p JOIN provider_users pu ON pu.provider_id = p.id
            WHERE pu.user_id = ? AND p.building_id = ?`,
      args: [userId, buildingId],
    })
    .then((result) => result.rows);

// العقود والزيارات -------------------------------------------------------

export async function createContract(client, { buildingId, providerId, visitsPerMonth, monthlyFee, startsOn }) {
  const provider = await client.execute({
    sql: 'SELECT * FROM providers WHERE id = ? AND building_id = ?',
    args: [providerId, buildingId],
  });
  if (!provider.rows[0]) return { error: 'provider_not_found' };
  await client.execute({
    sql: `INSERT INTO contracts (building_id, provider_id, visits_per_month, monthly_fee, starts_on, active, created_at)
          VALUES (?, ?, ?, ?, ?, 1, ?)`,
    args: [buildingId, providerId, visitsPerMonth, monthlyFee, startsOn, now()],
  });
  const result = await client.execute({
    sql: 'SELECT * FROM contracts WHERE building_id = ? ORDER BY id DESC LIMIT 1',
    args: [buildingId],
  });
  return { ok: true, contract: result.rows[0] };
}

export async function listContracts(client, buildingId) {
  const result = await client.execute({
    sql: `SELECT c.*, p.name AS provider_name, p.service, p.invite_code,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id) AS visit_count
          FROM contracts c JOIN providers p ON p.id = c.provider_id
          WHERE c.building_id = ? ORDER BY c.active DESC, c.created_at`,
    args: [buildingId],
  });
  return result.rows;
}

// التوزيع على أيام الشهر: زيارة كل (أيام/عدد الزيارات) يوم، وباقي الأيام بتتوزع بالتساوي.
export function scheduleDates(period, visitsPerMonth) {
  const dates = monthDates(period);
  const count = Math.min(visitsPerMonth, dates.length);
  const step = dates.length / count;
  const out = [];
  for (let index = 0; index < count; index += 1) {
    out.push(dates[Math.min(dates.length - 1, Math.floor(index * step) + 1)]);
  }
  return out;
}

export async function generateVisits(client, { contract, period }) {
  const existing = await client.execute({
    sql: 'SELECT COUNT(*) AS total FROM visits WHERE contract_id = ? AND period = ?',
    args: [contract.id, period],
  });
  if (Number(existing.rows[0].total) > 0) return { error: 'already_generated' };
  const dates = scheduleDates(period, Number(contract.visits_per_month));
  const tx = await client.transaction('write');
  try {
    for (const date of dates) {
      await tx.execute({
        sql: `INSERT INTO visits (contract_id, building_id, period, scheduled_for, status, created_at)
              VALUES (?, ?, ?, ?, 'scheduled', ?)`,
        args: [contract.id, contract.building_id, period, date, now()],
      });
    }
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
  return { ok: true, created: dates.length };
}

const VISIT_SELECT = `
  SELECT v.*, c.visits_per_month, c.monthly_fee, c.provider_id,
         p.name AS provider_name, p.service,
         CASE WHEN v.status = 'scheduled' AND date(v.scheduled_for) < date('now', '-3 days') THEN 'missed'
              ELSE v.status END AS effective_status,
         (SELECT COUNT(*) FROM witness_records w WHERE w.visit_id = v.id AND w.decision = 'approve') AS approvals,
         (SELECT COUNT(*) FROM witness_records w WHERE w.visit_id = v.id AND w.decision = 'reject') AS rejections
  FROM visits v
  JOIN contracts c ON c.id = v.contract_id
  JOIN providers p ON p.id = c.provider_id`;

export async function listVisits(client, buildingId, { period } = {}) {
  const args = [buildingId];
  let where = 'WHERE v.building_id = ?';
  if (period) {
    where += ' AND v.period = ?';
    args.push(period);
  }
  const result = await client.execute({
    sql: `${VISIT_SELECT} ${where} ORDER BY v.scheduled_for DESC, v.id DESC LIMIT 200`,
    args,
  });
  return result.rows;
}

export const findVisit = (client, visitId, buildingId) =>
  client
    .execute({ sql: `${VISIT_SELECT} WHERE v.id = ? AND v.building_id = ?`, args: [visitId, buildingId] })
    .then((result) => result.rows[0] ?? null);

export async function checkIn(client, { visit, userId, technicianName, photoPath, note = '' }) {
  if (visit.status !== 'scheduled') return { error: 'not_scheduled' };
  const today = todayIso();
  if (visit.scheduled_for > today) return { error: 'too_early' };
  if (visit.scheduled_for < addDays(today, -3)) return { error: 'expired' };
  const provider = await client.execute({
    sql: 'SELECT 1 FROM provider_users WHERE provider_id = ? AND user_id = ?',
    args: [visit.provider_id, userId],
  });
  if (!provider.rows.length) return { error: 'forbidden' };
  await client.execute({
    sql: `UPDATE visits SET status = 'checked_in', technician_user_id = ?, technician_name = ?,
          checked_in_at = ?, photo_path = ?, note = ? WHERE id = ? AND status = 'scheduled'`,
    args: [userId, technicianName, now(), photoPath, note, visit.id],
  });
  return { ok: true };
}

export async function witnessVisit(client, { visit, userId, decision, note = '' }) {
  if (visit.status !== 'checked_in') return { error: 'not_checked_in' };
  if (Number(visit.technician_user_id) === Number(userId)) return { error: 'self_witness' };
  const existing = await client.execute({
    sql: 'SELECT 1 FROM witness_records WHERE visit_id = ? AND user_id = ?',
    args: [visit.id, userId],
  });
  if (existing.rows.length) return { error: 'already_witnessed' };
  const tx = await client.transaction('write');
  try {
    await tx.execute({
      sql: 'INSERT INTO witness_records (visit_id, user_id, decision, note, decided_at) VALUES (?, ?, ?, ?, ?)',
      args: [visit.id, userId, decision, note, now()],
    });
    const status = decision === 'approve' ? 'witnessed' : 'rejected';
    await tx.execute({ sql: 'UPDATE visits SET status = ? WHERE id = ?', args: [status, visit.id] });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
  return { ok: true };
}

// الدفعات: الصرف بيتحسب على السيرفر من الزيارات المُثبتة بس.
export function visitFee(contract) {
  return Math.round(Number(contract.monthly_fee) / Number(contract.visits_per_month));
}

export async function ledger(client, buildingId, period) {
  const contracts = await client.execute({
    sql: `SELECT c.*, p.name AS provider_name, p.service,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id AND v.period = ?) AS scheduled,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id AND v.period = ? AND v.status = 'witnessed') AS witnessed,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id AND v.period = ? AND v.status = 'checked_in') AS pending_witness,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id AND v.period = ? AND v.status = 'rejected') AS rejected,
                 (SELECT COUNT(*) FROM visits v WHERE v.contract_id = c.id AND v.period = ?
                    AND v.status = 'scheduled' AND date(v.scheduled_for) < date('now', '-3 days')) AS missed,
                 (SELECT paid_at FROM payouts po WHERE po.contract_id = c.id AND po.period = ?) AS paid_at
          FROM contracts c JOIN providers p ON p.id = c.provider_id
          WHERE c.building_id = ? AND c.active = 1 ORDER BY c.created_at`,
    args: [period, period, period, period, period, period, buildingId],
  });
  const rows = contracts.rows.map((row) => {
    const fee = Math.round(Number(row.monthly_fee) / Number(row.visits_per_month));
    const witnessed = Number(row.witnessed);
    const due = Number(row.monthly_fee);
    return {
      contractId: Number(row.id),
      providerName: row.provider_name,
      service: row.service,
      visitsPerMonth: Number(row.visits_per_month),
      monthlyFee: due,
      feePerVisit: fee,
      scheduled: Number(row.scheduled),
      witnessed,
      pendingWitness: Number(row.pending_witness),
      rejected: Number(row.rejected),
      missed: Number(row.missed),
      released: witnessed * fee,
      held: due - witnessed * fee,
      paidAt: row.paid_at ?? null,
    };
  });
  return rows;
}

export async function markPaid(client, { contractId, buildingId, period, userId, note = '' }) {
  const rows = await ledger(client, buildingId, period);
  const row = rows.find((item) => item.contractId === Number(contractId));
  if (!row) return { error: 'not_found' };
  const existing = await client.execute({
    sql: 'SELECT paid_at FROM payouts WHERE contract_id = ? AND period = ?',
    args: [contractId, period],
  });
  if (existing.rows[0]?.paid_at) return { error: 'already_paid' };
  await client.execute({
    sql: `INSERT INTO payouts (contract_id, period, amount_due, amount_released, paid_at, paid_by, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(contract_id, period) DO UPDATE SET
            amount_due = excluded.amount_due, amount_released = excluded.amount_released,
            paid_at = excluded.paid_at, paid_by = excluded.paid_by, note = excluded.note`,
    args: [contractId, period, row.monthlyFee, row.released, now(), userId, note, now()],
  });
  return { ok: true, released: row.released, held: row.held };
}

// الملخص العام: من غير أسماء ولا صور.
export async function publicSummary(client, building) {
  const period = currentPeriod();
  const rows = await ledger(client, building.id, period);
  const visits = await client.execute({
    sql: `${VISIT_SELECT} WHERE v.building_id = ? ORDER BY v.scheduled_for DESC LIMIT 12`,
    args: [building.id],
  });
  return {
    building: { code: building.code, name: building.name, city: building.city },
    period,
    services: rows.map((row) => ({
      service: row.service,
      providerName: row.providerName,
      scheduled: row.scheduled,
      witnessed: row.witnessed,
      pendingWitness: row.pendingWitness,
      missed: row.missed,
      rejected: row.rejected,
    })),
    visits: visits.rows.map((visit) => ({
      date: visit.scheduled_for,
      service: visit.service,
      provider: visit.provider_name,
      status: visit.effective_status,
      checkedInAt: visit.checked_in_at,
    })),
  };
}
