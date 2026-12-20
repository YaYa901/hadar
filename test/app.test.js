import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeClient, createBuilding, addProvider, addContract, buildingState, tinyPngDataUrl } from './helpers.js';

let app;
let counter = 0;
const email = () => `user${++counter}@example.com`;
const today = () => new Date().toISOString().slice(0, 10);

before(async () => {
  app = await startApp();
});

after(async () => {
  await app.close();
});

async function newUser(name = 'ساكن') {
  const client = makeClient(app.base);
  const address = email();
  const response = await client.signup(name, address);
  assert.equal(response.status, 303);
  return { client, email: address };
}

async function providerId(invite) {
  const row = await app.db.execute({ sql: 'SELECT id FROM providers WHERE invite_code = ?', args: [invite] });
  return Number(row.rows[0].id);
}

async function buildingWithContract() {
  const committee = await newUser('لجنة');
  const code = await createBuilding(committee.client);
  const invite = await addProvider(committee.client, code);
  const id = await providerId(invite);
  const contractId = await addContract(committee.client, code, id, { visitsPerMonth: 2, monthlyFee: 1200 });
  return { committee, code, invite, providerId: id, contractId };
}

async function scheduleAndPick(code, contractId, committeeClient) {
  const response = await committeeClient.post(`/api/buildings/${code}/contracts/${contractId}/visits`, {});
  assert.equal(response.status, 201);
  const state = await buildingState(committeeClient, code);
  const visit = state.visits[0];
  await app.db.execute({ sql: 'UPDATE visits SET scheduled_for = ? WHERE id = ?', args: [today(), visit.id] });
  const fresh = await buildingState(committeeClient, code);
  return fresh.visits.find((item) => item.id === visit.id);
}

test('signup, logout and login keep the session working', async () => {
  const { client, email: address } = await newUser('منة');
  const dashboard = await client.get('/app');
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /عماراتي/);
  await client.request('/logout', { method: 'POST', form: {} });
  assert.equal((await client.get('/app')).status, 303);
  assert.equal((await client.login(address)).status, 303);
  assert.equal((await client.get('/app')).status, 200);
});

test('state changing requests need the CSRF token', async () => {
  const { client } = await newUser();
  const response = await client.request('/api/buildings', {
    method: 'POST',
    json: { name: 'عمارة', address: 'شارع', city: 'أسيوط' },
    csrf: 'x'.repeat(64),
  });
  assert.equal(response.status, 403);
});

test('a building is invisible to people outside it', async () => {
  const committee = await newUser();
  const code = await createBuilding(committee.client);
  const stranger = await newUser();
  assert.equal((await stranger.client.get(`/api/buildings/${code}`)).status, 404);
  assert.equal((await stranger.client.get(`/b/${code}`)).status, 404);
});

test('residents join only after the committee approves', async () => {
  const committee = await newUser();
  const code = await createBuilding(committee.client);
  const resident = await newUser('ساكن ٤');
  const join = await resident.client.post(`/api/buildings/${code}/join`, { unit: '٤' });
  assert.equal(join.status, 201);

  const state = await buildingState(committee.client, code);
  assert.equal(state.visits.length, 0);
  const page = await (await committee.client.get(`/b/${code}`)).text();
  assert.match(page, /ساكن ٤/);
  assert.match(page, /اعتمد/);

  const members = await app.db.execute({
    sql: "SELECT m.id FROM memberships m JOIN buildings b ON b.id = m.building_id WHERE m.status = 'pending' AND b.code = ?",
    args: [code],
  });
  const pendingId = members.rows.at(-1).id;
  const selfApprove = await resident.client.post(`/api/buildings/${code}/members/${pendingId}/approve`, {});
  assert.equal(selfApprove.status, 403);
  const approve = await committee.client.post(`/api/buildings/${code}/members/${pendingId}/approve`, {});
  assert.equal(approve.status, 200);

  const after = await resident.client.get(`/api/buildings/${code}`);
  assert.equal(after.status, 200);
});

test('providers and contracts are committee-only and validated', async () => {
  const committee = await newUser();
  const code = await createBuilding(committee.client);
  const resident = await newUser();
  await resident.client.post(`/api/buildings/${code}/join`, {});
  const members = await app.db.execute({
    sql: "SELECT m.id FROM memberships m JOIN buildings b ON b.id = m.building_id WHERE m.status = 'pending' AND b.code = ?",
    args: [code],
  });
  await committee.client.post(`/api/buildings/${code}/members/${members.rows.at(-1).id}/approve`, {});

  const forbidden = await resident.client.post(`/api/buildings/${code}/providers`, { name: 'مورّد', service: 'elevator' });
  assert.equal(forbidden.status, 403);

  const badService = await committee.client.post(`/api/buildings/${code}/providers`, { name: 'مورّد', service: 'hacking' });
  assert.equal(badService.status, 400);

  const invite = await addProvider(committee.client, code);
  const id = await providerId(invite);

  const zeroVisits = await committee.client.post(`/api/buildings/${code}/contracts`, {
    providerId: id, visitsPerMonth: 0, monthlyFee: 100, startsOn: today(),
  });
  assert.equal(zeroVisits.status, 400);
  const negativeFee = await committee.client.post(`/api/buildings/${code}/contracts`, {
    providerId: id, visitsPerMonth: 2, monthlyFee: -5, startsOn: today(),
  });
  assert.equal(negativeFee.status, 400);
  const floatFee = await committee.client.post(`/api/buildings/${code}/contracts`, {
    providerId: id, visitsPerMonth: 2, monthlyFee: 12.5, startsOn: today(),
  });
  assert.equal(floatFee.status, 400);
  const badDate = await committee.client.post(`/api/buildings/${code}/contracts`, {
    providerId: id, visitsPerMonth: 2, monthlyFee: 100, startsOn: '2026-13-40',
  });
  assert.equal(badDate.status, 400);

  const residentContract = await resident.client.post(`/api/buildings/${code}/contracts`, {
    providerId: id, visitsPerMonth: 2, monthlyFee: 100, startsOn: today(),
  });
  assert.equal(residentContract.status, 403);
});

test('a technician joins with the provider invite code', async () => {
  const { committee, code, invite } = await buildingWithContract();
  const technician = await newUser('فني');
  const bad = await technician.client.post('/api/providers/join', { invite: 'WRONGCODE' });
  assert.equal(bad.status, 404);
  const joined = await technician.client.post('/api/providers/join', { invite });
  assert.equal(joined.status, 201);
  const again = await technician.client.post('/api/providers/join', { invite });
  assert.equal(again.status, 409);

  const state = await buildingState(technician.client, code);
  assert.equal(state.isTechnician, true);
  assert.ok(committee);
});

test('visits are scheduled by the committee or the provider, once per month', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const resident = await newUser('ساكن');
  await resident.client.post(`/api/buildings/${code}/join`, {});
  const pending = await app.db.execute({
    sql: "SELECT m.id FROM memberships m JOIN buildings b ON b.id = m.building_id WHERE m.status = 'pending' AND b.code = ?",
    args: [code],
  });
  await committee.client.post(`/api/buildings/${code}/members/${pending.rows.at(-1).id}/approve`, {});

  const forbidden = await resident.client.post(`/api/buildings/${code}/contracts/${contractId}/visits`, {});
  assert.equal(forbidden.status, 403);

  const created = await technician.client.post(`/api/buildings/${code}/contracts/${contractId}/visits`, {});
  assert.equal(created.status, 201);
  assert.equal((await created.json()).created, 2);

  const twice = await committee.client.post(`/api/buildings/${code}/contracts/${contractId}/visits`, {});
  assert.equal(twice.status, 409);

  const state = await buildingState(committee.client, code);
  assert.equal(state.visits.length, 2);
});

test('only the provider technician can check in, with a photo, on the visit day', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);

  const early = await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  assert.equal(early.status, 403);

  const noPhoto = await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, { technicianName: 'محمود' });
  assert.equal(noPhoto.status, 400);

  const badPhoto = await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: 'data:image/png;base64,AAAA',
  });
  assert.equal(badPhoto.status, 400);

  const ok = await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود',
    photo: tinyPngDataUrl(),
    note: 'غير زيت الموتور',
  });
  assert.equal(ok.status, 200);

  const state = await buildingState(technician.client, code);
  const checked = state.visits.find((item) => item.id === visit.id);
  assert.equal(checked.status, 'checked_in');
  assert.ok(checked.checked_in_at);
  assert.ok(checked.photo_path);

  const twice = await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  assert.equal(twice.status, 409);
});

test('a resident witnesses the visit, the technician cannot witness his own', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });

  const selfWitness = await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });
  assert.equal(selfWitness.status, 403);

  const stranger = await newUser('غريب');
  assert.equal((await stranger.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' })).status, 404);

  const approved = await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });
  assert.equal(approved.status, 200);

  const duplicate = await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });
  assert.equal(duplicate.status, 409);

  const state = await buildingState(committee.client, code);
  const witnessed = state.visits.find((item) => item.id === visit.id);
  assert.equal(witnessed.status, 'witnessed');
  assert.equal(Number(witnessed.approvals), 1);
});

test('a rejected visit is not counted as proof', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  const rejected = await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, {
    decision: 'reject',
    note: 'محدش شافه',
  });
  assert.equal(rejected.status, 200);
  const state = await buildingState(committee.client, code);
  const row = state.ledger[0];
  assert.equal(row.witnessed, 0);
  assert.equal(row.rejected, 1);
  assert.equal(row.released, 0);
});

test('the ledger releases money only for witnessed visits', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });

  const state = await buildingState(committee.client, code);
  const row = state.ledger[0];
  assert.equal(row.monthlyFee, 120000);
  assert.equal(row.feePerVisit, 60000);
  assert.equal(row.witnessed, 1);
  assert.equal(row.released, 60000);
  assert.equal(row.held, 60000);
});

test('paying is committee-only, uses the server-computed amount, and happens once', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });

  const forbidden = await technician.client.post(`/api/buildings/${code}/contracts/${contractId}/pay`, {});
  assert.equal(forbidden.status, 403);

  const paid = await committee.client.post(`/api/buildings/${code}/contracts/${contractId}/pay`, {});
  assert.equal(paid.status, 200);
  const body = await paid.json();
  assert.equal(body.released, 60000);
  assert.equal(body.held, 60000);

  const twice = await committee.client.post(`/api/buildings/${code}/contracts/${contractId}/pay`, {});
  assert.equal(twice.status, 409);

  const state = await buildingState(committee.client, code);
  assert.ok(state.ledger[0].paidAt);
});

test('a scheduled visit older than three days shows as missed', async () => {
  const { committee, code, contractId } = await buildingWithContract();
  await committee.client.post(`/api/buildings/${code}/contracts/${contractId}/visits`, {});
  const state = await buildingState(committee.client, code);
  const visit = state.visits[0];
  const old = new Date();
  old.setUTCDate(old.getUTCDate() - 6);
  await app.db.execute({ sql: 'UPDATE visits SET scheduled_for = ? WHERE id = ?', args: [old.toISOString().slice(0, 10), visit.id] });
  const after = await buildingState(committee.client, code);
  const row = after.visits.find((item) => item.id === visit.id);
  assert.equal(row.effective_status, 'missed');
});

test('the public page shows proof states without resident data', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  await committee.client.post(`/api/buildings/${code}/visits/${visit.id}/witness`, { decision: 'approve' });

  const anonymous = makeClient(app.base);
  const page = await (await anonymous.get(`/n/${code}`)).text();
  assert.match(page, /مُثبتة/);
  assert.ok(!page.includes(committee.email), 'committee email leaked');
  assert.match(page, /مش بديل عن نظام صيانة/);
  const json = await (await anonymous.get(`/api/n/${code}`)).json();
  assert.equal(json.ok, true);
  assert.ok(json.services.length >= 1);
});

test('provider names are escaped in the pages', async () => {
  const committee = await newUser();
  const code = await createBuilding(committee.client);
  const response = await committee.client.post(`/api/buildings/${code}/providers`, { name: '<script>alert(1)</script>', service: 'cleaning' });
  assert.equal(response.status, 201);
  const page = await (await committee.client.get(`/b/${code}`)).text();
  assert.ok(!page.includes('<script>alert(1)</script>'));
  assert.match(page, /&lt;script&gt;/);
});

test('a visit photo is only served to approved members', async () => {
  const { committee, code, invite, contractId } = await buildingWithContract();
  const technician = await newUser('فني');
  await technician.client.post('/api/providers/join', { invite });
  const visit = await scheduleAndPick(code, contractId, committee.client);
  await technician.client.post(`/api/buildings/${code}/visits/${visit.id}/checkin`, {
    technicianName: 'محمود', photo: tinyPngDataUrl(),
  });
  const state = await buildingState(committee.client, code);
  const photo = state.visits.find((item) => item.id === visit.id).photo_path;
  assert.ok(photo);
  assert.equal((await committee.client.get(`/media/${photo}`)).status, 200);
  const outsider = await newUser('غريب');
  assert.equal((await outsider.client.get(`/media/${photo}`)).status, 404);
});

test('health check and unknown routes behave', async () => {
  const client = makeClient(app.base);
  assert.deepEqual(await (await client.get('/healthz')).json(), { ok: true });
  assert.equal((await client.get('/api/nope')).status, 404);
  assert.equal((await client.get('/no-such-page')).status, 404);
});
