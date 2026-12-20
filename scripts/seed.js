// بيانات تجربة محلية فقط. بيرفض يشتغل في الإنتاج عن قصد.
import { openDb, createUser, createBuilding, createProvider, createContract, generateVisits, checkIn, witnessVisit, findBuildingByCode, currentPeriod, todayIso, listVisits, joinProvider, requestMembership, approveMember, membershipOf } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

if (process.env.NODE_ENV === 'production') {
  console.error('مش بيشتغل في الإنتاج: ده سكربت بيانات تجربة محلية بس.');
  process.exit(1);
}

const password = process.env.SEED_PASSWORD ?? 'hadar-demo-2026';
const db = await openDb({ url: process.env.DATABASE_URL ?? 'file:data/hadar.db' });

const existing = await db.execute({ sql: 'SELECT id FROM users WHERE email = ?', args: ['mona@example.com'] });
if (existing.rows.length) {
  console.log('البيانات التجريبية موجودة بالفعل. امسح data/hadar.db لو عايز تعيدها.');
  process.exit(0);
}

const committee = await createUser(db, { name: 'منة عبد الرحمن', email: 'mona@example.com', passwordHash: hashPassword(password) });
const building = await createBuilding(db, { userId: committee.id, name: 'عمارة ١٢ - الجمهورية', address: 'شارع الجمهورية، بجوار مسجد النور', city: 'أسيوط' });

const residents = [];
for (const [index, entry] of [
  { name: 'أحمد النور', email: 'ahmed@example.com' },
  { name: 'هدى الشفا', email: 'hoda@example.com' },
  { name: 'كريم الرحمة', email: 'karim@example.com' },
].entries()) {
  const user = await createUser(db, { name: entry.name, email: entry.email, passwordHash: hashPassword(password) });
  await requestMembership(db, { buildingId: building.id, userId: user.id, unit: String(index + 1) });
  const membership = await membershipOf(db, building.id, user.id);
  await approveMember(db, membership.id, building.id);
  residents.push(user);
}

const elevatorProvider = await createProvider(db, { buildingId: building.id, name: 'شركة النور للمصاعد', service: 'elevator', contact: '0100000001' });
const pumpProvider = await createProvider(db, { buildingId: building.id, name: 'ورشة الحرية للموتورات', service: 'pump', contact: '0100000002' });
const cleaningProvider = await createProvider(db, { buildingId: building.id, name: 'شركة البياضة للنظافة', service: 'cleaning', contact: '0100000003' });

const technician = await createUser(db, { name: 'محمود الفني', email: 'fanni@example.com', passwordHash: hashPassword(password) });
await joinProvider(db, { invite: elevatorProvider.invite_code, userId: technician.id });

const elevatorContract = (await createContract(db, {
  buildingId: building.id,
  providerId: elevatorProvider.id,
  visitsPerMonth: 2,
  monthlyFee: 120000,
  startsOn: todayIso(),
})).contract;
const pumpContract = (await createContract(db, {
  buildingId: building.id,
  providerId: pumpProvider.id,
  visitsPerMonth: 1,
  monthlyFee: 60000,
  startsOn: todayIso(),
})).contract;
const cleaningContract = (await createContract(db, {
  buildingId: building.id,
  providerId: cleaningProvider.id,
  visitsPerMonth: 2,
  monthlyFee: 80000,
  startsOn: todayIso(),
})).contract;

const period = currentPeriod();
for (const contract of [elevatorContract, pumpContract, cleaningContract]) {
  await generateVisits(db, { contract, period });
}

const visits = await listVisits(db, building.id, { period });
const today = todayIso();

// زيارة المصعد النهارده: سجلها الفني وشهد عليها ساكن → مُثبتة
const elevatorVisit = visits.find((visit) => Number(visit.provider_id) === Number(elevatorProvider.id));
if (elevatorVisit) {
  await db.execute({ sql: 'UPDATE visits SET scheduled_for = ? WHERE id = ?', args: [today, elevatorVisit.id] });
  const fresh = (await listVisits(db, building.id, { period })).find((visit) => visit.id === elevatorVisit.id);
  await checkIn(db, {
    visit: fresh,
    userId: technician.id,
    technicianName: 'محمود سيد',
    photoPath: null,
    note: 'صيانة شهرية وتزييت الباب',
  });
  const checked = (await listVisits(db, building.id, { period })).find((visit) => visit.id === elevatorVisit.id);
  await witnessVisit(db, { visit: checked, userId: residents[0].id, decision: 'approve', note: 'شفت الفني الساعة ١٠' });
}

// زيارة الموتور النهارده: اتسجلت ومستنية شاهد
const pumpVisit = visits.find((visit) => Number(visit.provider_id) === Number(pumpProvider.id));
if (pumpVisit) {
  await db.execute({ sql: 'UPDATE visits SET scheduled_for = ? WHERE id = ?', args: [today, pumpVisit.id] });
  const fresh = (await listVisits(db, building.id, { period })).find((visit) => visit.id === pumpVisit.id);
  await db.execute({
    sql: "UPDATE visits SET status = 'checked_in', technician_name = ?, checked_in_at = ?, note = ? WHERE id = ?",
    args: ['سيد الفني', new Date().toISOString(), 'غيّر سير الموتور', pumpVisit.id],
  });
  void fresh;
}

const fresh = await findBuildingByCode(db, building.code);
console.log(`العمارة: ${fresh.name} (${fresh.code})`);
console.log(`اللجنة: mona@example.com · ساكن: ahmed@example.com · فني: fanni@example.com`);
console.log(`كلمة المرور للتلاتة: ${password}`);
console.log(`كود الفنيين لشركة المصاعد: ${elevatorProvider.invite_code}`);
console.log(`الصفحة العامة: /n/${fresh.code}`);
