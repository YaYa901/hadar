import express from 'express';
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as store from './src/db.js';
import {
  hashPassword,
  verifyPassword,
  newToken,
  parseCookies,
  sessionCookie,
  clearCookie,
  validateSignup,
} from './src/auth.js';
import { landingPage, authPage, dashboardPage, buildingPage, publicPage, privacyPage, notFoundPage } from './src/views.js';

const here = dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = join(here, 'data', 'uploads');
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/;
const SERVICES = ['elevator', 'pump', 'cleaning', 'generator', 'other'];

function limiter({ limit = 60, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const key = req.ip || 'unknown';
    const stamp = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || stamp - bucket.start > windowMs) {
      buckets.set(key, { start: stamp, count: 1 });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(429).json({ ok: false, error: 'rate_limited', message: 'حاول تاني بعد شوية.' });
      } else {
        res.status(429).type('text').send('حاول تاني بعد شوية.');
      }
      return;
    }
    next();
  };
}

export function validateBuildingInput({ name, address, city }) {
  const errors = [];
  const clean = (value) => String(value ?? '').trim();
  const values = { name: clean(name), address: clean(address), city: clean(city) };
  if (values.name.length < 2) errors.push('اسم العمارة لازم يكون حرفين على الأقل.');
  if (values.name.length > 60) errors.push('اسم العمارة طويل أوي.');
  if (values.address.length < 3) errors.push('اكتب عنوان العمارة.');
  if (values.address.length > 120) errors.push('العنوان طويل أوي.');
  if (values.city.length < 2) errors.push('اكتب المدينة أو المنطقة.');
  if (values.city.length > 60) errors.push('اسم المدينة طويل أوي.');
  return { errors, value: values };
}

export function validateProviderInput({ name, service, contact }) {
  const errors = [];
  const values = { name: String(name ?? '').trim(), service: String(service ?? '').trim(), contact: String(contact ?? '').trim() };
  if (values.name.length < 2) errors.push('اسم المورّد لازم يكون حرفين على الأقل.');
  if (values.name.length > 60) errors.push('اسم المورّد طويل أوي.');
  if (!SERVICES.includes(values.service)) errors.push('اختار نوع الخدمة من القائمة.');
  if (values.contact.length > 40) errors.push('بيانات الاتصال طويلة أوي.');
  return { errors, value: values };
}

export function validateContractInput({ providerId, visitsPerMonth, monthlyFee, startsOn }) {
  const errors = [];
  const visits = Number(visitsPerMonth);
  const fee = Number(monthlyFee);
  const start = String(startsOn ?? '').trim();
  const provider = Number(providerId);
  if (!Number.isInteger(provider) || provider <= 0) errors.push('اختار المورّد.');
  if (!Number.isInteger(visits) || visits < 1 || visits > 31) errors.push('عدد الزيارات في الشهر من 1 لـ31.');
  if (!Number.isInteger(fee) || fee < 0 || fee > 1_000_000) errors.push('قيمة العقد لازم تكون رقم صحيح بالجنيه.');
  if (!DATE_PATTERN.test(start)) errors.push('تاريخ البداية لازم يكون سنة-شهر-يوم.');
  return { errors, value: { providerId: provider, visitsPerMonth: visits, monthlyFee: fee * 100, startsOn: start } };
}

function decodePhoto(dataUrl) {
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!match) return { error: 'invalid_photo' };
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 200) return { error: 'photo_too_small' };
  if (buffer.length > 1_600_000) return { error: 'photo_too_large' };
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  if (!isPng && !isJpeg) return { error: 'invalid_photo' };
  return { buffer, ext: isPng ? 'png' : 'jpg' };
}

export async function createApp(options = {}) {
  const db = await store.openDb({ url: options.dbUrl, authToken: options.dbToken, log: options.log });
  const limits = { signup: 15, login: 20, api: 300, ...(options.limits ?? {}) };
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(express.json({ limit: '3mb' }));
  app.use(express.static(join(here, 'public'), { maxAge: '1h' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    );
    next();
  });

  app.use(async (req, res, next) => {
    try {
      const cookies = parseCookies(req.headers.cookie || '');
      req.sessionToken = cookies.sid;
      req.user = cookies.sid ? await store.findSessionUser(db, cookies.sid) : null;
      const existing = /^[a-f0-9]{64}$/.test(cookies.csrf || '') ? cookies.csrf : '';
      req.csrfToken = existing || newToken();
      if (!existing) {
        res.append('Set-Cookie', `csrf=${req.csrfToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  const sameToken = (a, b) => {
    const left = Buffer.from(String(a ?? ''));
    const right = Buffer.from(String(b ?? ''));
    return left.length === right.length && timingSafeEqual(left, right);
  };

  app.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const sent = req.get('x-csrf-token') ?? req.body?._csrf;
    if (sameToken(sent, req.csrfToken)) return next();
    if (req.originalUrl.startsWith('/api/')) {
      res.status(403).json({ ok: false, error: 'csrf', message: 'الطلب مرفوض. حدّث الصفحة وجرب تاني.' });
      return;
    }
    res.status(403).type('html').send(notFoundPage({ user: req.user }));
  });

  const requireUser = (req, res, next) => {
    if (!req.user) {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(401).json({ ok: false, error: 'unauthenticated', message: 'لازم تدخل الأول.' });
        return;
      }
      res.redirect(303, '/login');
      return;
    }
    next();
  };

  const withUser = (req) => ({ ...req.user, csrf: req.csrfToken });

  const memberBuilding = async (req, res) => {
    const building = await store.findBuildingByCode(db, req.params.code);
    if (!building) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'العمارة مش موجودة.' });
      return null;
    }
    const membership = await store.membershipOf(db, building.id, req.user.id);
    const providers = await store.providersForUser(db, req.user.id, building.id);
    const removed = !membership || membership.status === 'removed';
    if (removed && providers.length === 0) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'العمارة مش موجودة.' });
      return null;
    }
    const role = membership && !removed ? membership.role : 'technician';
    return {
      building,
      membership: { ...(membership ?? {}), role, status: membership && !removed ? membership.status : 'approved' },
      isCommittee: role === 'committee' && membership.status === 'approved',
      isResident: Boolean(membership) && !removed && membership.status === 'approved',
      provider: providers[0] ?? null,
    };
  };

  const requireCommittee = (ctx, res) => {
    if (!ctx.isCommittee) {
      res.status(403).json({ ok: false, error: 'forbidden', message: 'ده من حق لجنة العمارة.' });
      return false;
    }
    return true;
  };

  const signIn = async (res, userId) => {
    const token = newToken();
    await store.createSession(db, userId, token);
    res.setHeader('Set-Cookie', sessionCookie(token, { secure: process.env.NODE_ENV === 'production' }));
  };

  // الصفحات ---------------------------------------------------------------

  app.get('/', (req, res) => res.type('html').send(landingPage({ user: req.user ? withUser(req) : null })));
  app.get('/privacy', (req, res) => res.type('html').send(privacyPage({ user: req.user ? withUser(req) : null })));
  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/signup', (req, res) => {
    if (req.user) return res.redirect(303, '/app');
    res.type('html').send(authPage({ mode: 'signup', csrf: req.csrfToken }));
  });

  app.post('/signup', limiter({ limit: limits.signup }), async (req, res, next) => {
    try {
      const { name, email, password } = req.body ?? {};
      const errors = validateSignup({ name, email, password });
      const cleanEmail = String(email ?? '').trim().toLowerCase();
      if (!errors.length && (await store.findUserByEmail(db, cleanEmail))) errors.push('البريد ده مسجل عندنا بالفعل. جرّب تدخل.');
      if (errors.length) {
        res.status(400).type('html').send(authPage({ mode: 'signup', csrf: req.csrfToken, errors, values: { name, email } }));
        return;
      }
      const user = await store.createUser(db, { name: String(name).trim(), email: cleanEmail, passwordHash: hashPassword(password) });
      await signIn(res, user.id);
      res.redirect(303, '/app');
    } catch (error) {
      next(error);
    }
  });

  app.get('/login', (req, res) => {
    if (req.user) return res.redirect(303, '/app');
    res.type('html').send(authPage({ mode: 'login', csrf: req.csrfToken }));
  });

  app.post('/login', limiter({ limit: limits.login }), async (req, res, next) => {
    try {
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const user = await store.findUserByEmail(db, email);
      if (!user || !verifyPassword(String(req.body?.password ?? ''), user.password_hash)) {
        res.status(401).type('html').send(authPage({ mode: 'login', csrf: req.csrfToken, errors: ['البريد أو كلمة المرور مش صح.'], values: { email } }));
        return;
      }
      await signIn(res, user.id);
      res.redirect(303, '/app');
    } catch (error) {
      next(error);
    }
  });

  app.post('/logout', async (req, res, next) => {
    try {
      if (req.sessionToken) await store.deleteSession(db, req.sessionToken);
      res.setHeader('Set-Cookie', clearCookie());
      res.redirect(303, '/');
    } catch (error) {
      next(error);
    }
  });

  app.get('/app', requireUser, async (req, res, next) => {
    try {
      const buildings = await store.listMyBuildings(db, req.user.id);
      res.type('html').send(dashboardPage({ user: withUser(req), buildings }));
    } catch (error) {
      next(error);
    }
  });

  app.get('/b/:code', requireUser, async (req, res, next) => {
    try {
      const building = await store.findBuildingByCode(db, req.params.code);
      const membership = building ? await store.membershipOf(db, building.id, req.user.id) : null;
      const providers = building ? await store.providersForUser(db, req.user.id, building.id) : [];
      const removed = !membership || membership.status === 'removed';
      if (!building || (removed && providers.length === 0)) {
        res.status(404).type('html').send(notFoundPage({ user: withUser(req) }));
        return;
      }
      const period = PERIOD_PATTERN.test(String(req.query.period ?? '')) ? String(req.query.period) : store.currentPeriod();
      const approved = Boolean(membership) && !removed && membership.status === 'approved';
      const state = {
        building,
        period,
        membership: { ...(membership ?? {}), role: approved ? membership.role : 'technician', status: approved ? 'approved' : 'pending' },
        isCommittee: approved && membership.role === 'committee',
        isResident: approved,
        provider: providers[0] ?? null,
        visits: await (async () => {
          if (approved) return store.listVisits(db, building.id, { period });
          const provider = providers[0];
          if (!provider) return [];
          const all = await store.listVisits(db, building.id, { period });
          return all.filter((visit) => Number(visit.provider_id) === Number(provider.id));
        })(),
        ledger: approved ? await store.ledger(db, building.id, period) : [],
        members: approved ? await store.listMembers(db, building.id) : [],
        providers: approved ? await store.listProviders(db, building.id) : [],
        contracts: approved ? await store.listContracts(db, building.id) : [],
        today: store.todayIso(),
      };
      res.type('html').send(buildingPage({ user: withUser(req), state }));
    } catch (error) {
      next(error);
    }
  });

  app.get('/n/:code', async (req, res, next) => {
    try {
      const building = await store.findBuildingByCode(db, req.params.code);
      if (!building) {
        res.status(404).type('html').send(notFoundPage({ user: req.user ? withUser(req) : null }));
        return;
      }
      res.type('html').send(publicPage({ summary: await store.publicSummary(db, building) }));
    } catch (error) {
      next(error);
    }
  });

  app.get('/media/:file', requireUser, async (req, res, next) => {
    try {
      const name = String(req.params.file ?? '');
      if (!/^\d+-[a-f0-9]+\.(png|jpg)$/.test(name)) {
        res.status(404).type('text').send('مش موجود.');
        return;
      }
      const buildingId = Number(name.split('-')[0]);
      const membership = await store.membershipOf(db, buildingId, req.user.id);
      if (!membership || membership.status !== 'approved') {
        res.status(404).type('text').send('مش موجود.');
        return;
      }
      res.sendFile(join(UPLOAD_DIR, name));
    } catch (error) {
      next(error);
    }
  });

  // الـ API ---------------------------------------------------------------

  const api = express.Router();
  api.use(limiter({ limit: limits.api }));

  api.get('/buildings', requireUser, async (req, res, next) => {
    try {
      const buildings = await store.listMyBuildings(db, req.user.id);
      res.json({
        ok: true,
        buildings: buildings.map((row) => ({
          code: row.code,
          name: row.name,
          city: row.city,
          role: row.role,
          status: row.status,
          members: Number(row.member_count),
          pending: Number(row.pending_count),
          contracts: Number(row.contract_count),
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings', requireUser, async (req, res, next) => {
    try {
      const { errors, value } = validateBuildingInput(req.body ?? {});
      if (errors.length) {
        res.status(400).json({ ok: false, error: 'invalid', message: errors[0], errors });
        return;
      }
      const building = await store.createBuilding(db, { userId: req.user.id, ...value });
      res.status(201).json({ ok: true, code: building.code });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/join', requireUser, async (req, res, next) => {
    try {
      const building = await store.findBuildingByCode(db, req.params.code);
      if (!building) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'العمارة مش موجودة.' });
        return;
      }
      const unit = String(req.body?.unit ?? '').trim();
      if (unit.length > 20) {
        res.status(400).json({ ok: false, error: 'invalid', message: 'رقم الشقة طويل أوي.' });
        return;
      }
      const result = await store.requestMembership(db, { buildingId: building.id, userId: req.user.id, unit });
      if (result.error === 'already_member') {
        res.status(409).json({ ok: false, error: 'already', message: 'إنت مسجل في العمارة دي بالفعل.' });
        return;
      }
      res.status(201).json({ ok: true, status: 'pending' });
    } catch (error) {
      next(error);
    }
  });

  api.get('/buildings/:code', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx) return;
      const period = PERIOD_PATTERN.test(String(req.query.period ?? '')) ? String(req.query.period) : store.currentPeriod();
      res.json({
        ok: true,
        period,
        building: { code: ctx.building.code, name: ctx.building.name, city: ctx.building.city },
        role: ctx.membership.role,
        status: ctx.membership.status,
        isCommittee: ctx.isCommittee,
        isTechnician: Boolean(ctx.provider),
        visits: await (async () => {
          if (ctx.isResident) return store.listVisits(db, ctx.building.id, { period });
          if (!ctx.provider) return [];
          const all = await store.listVisits(db, ctx.building.id, { period });
          return all.filter((visit) => Number(visit.provider_id) === Number(ctx.provider.id));
        })(),
        ledger: ctx.isResident ? await store.ledger(db, ctx.building.id, period) : [],
      });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/members/:id/approve', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx || !requireCommittee(ctx, res)) return;
      await store.approveMember(db, Number(req.params.id), ctx.building.id);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/providers', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx || !requireCommittee(ctx, res)) return;
      const { errors, value } = validateProviderInput(req.body ?? {});
      if (errors.length) {
        res.status(400).json({ ok: false, error: 'invalid', message: errors[0], errors });
        return;
      }
      const provider = await store.createProvider(db, { buildingId: ctx.building.id, ...value });
      res.status(201).json({ ok: true, invite: provider.invite_code });
    } catch (error) {
      next(error);
    }
  });

  api.post('/providers/join', requireUser, async (req, res, next) => {
    try {
      const result = await store.joinProvider(db, { invite: req.body?.invite, userId: req.user.id });
      if (result.error === 'not_found') {
        res.status(404).json({ ok: false, error: 'not_found', message: 'كود المورّد مش صح.' });
        return;
      }
      if (result.error === 'already_joined') {
        res.status(409).json({ ok: false, error: 'already', message: 'إنت مسجل مع المورّد ده بالفعل.' });
        return;
      }
      res.status(201).json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/contracts', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx || !requireCommittee(ctx, res)) return;
      const { errors, value } = validateContractInput(req.body ?? {});
      if (errors.length) {
        res.status(400).json({ ok: false, error: 'invalid', message: errors[0], errors });
        return;
      }
      const result = await store.createContract(db, { buildingId: ctx.building.id, ...value });
      if (result.error) {
        res.status(400).json({ ok: false, error: result.error, message: 'المورّد مش في العمارة دي.' });
        return;
      }
      res.status(201).json({ ok: true, contractId: Number(result.contract.id) });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/contracts/:id/visits', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx) return;
      const contracts = await store.listContracts(db, ctx.building.id);
      const contract = contracts.find((item) => Number(item.id) === Number(req.params.id));
      if (!contract) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'العقد مش موجود.' });
        return;
      }
      const mine = ctx.provider && Number(ctx.provider.id) === Number(contract.provider_id);
      if (!ctx.isCommittee && !mine) {
        res.status(403).json({ ok: false, error: 'forbidden', message: 'جدولة الزيارات من حق اللجنة أو المورّد.' });
        return;
      }
      const period = PERIOD_PATTERN.test(String(req.body?.period ?? '')) ? String(req.body.period) : store.currentPeriod();
      const result = await store.generateVisits(db, { contract, period });
      if (result.error === 'already_generated') {
        res.status(409).json({ ok: false, error: 'already', message: 'زيارات الشهر ده اتجدولت خلاص.' });
        return;
      }
      res.status(201).json({ ok: true, created: result.created });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/visits/:id/checkin', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx) return;
      const visit = await store.findVisit(db, Number(req.params.id), ctx.building.id);
      if (!visit) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'الزيارة مش موجودة.' });
        return;
      }
      const technicianName = String(req.body?.technicianName ?? '').trim();
      if (technicianName.length < 2 || technicianName.length > 60) {
        res.status(400).json({ ok: false, error: 'invalid', message: 'اكتب اسم الفني (حرفين على الأقل).' });
        return;
      }
      const photo = decodePhoto(req.body?.photo);
      if (photo.error) {
        const messages = {
          invalid_photo: 'الصورة لازم تكون JPG أو PNG.',
          photo_too_small: 'الصورة صغيرة أوي.',
          photo_too_large: 'الصورة أكبر من ١.٥ ميجا.',
        };
        res.status(400).json({ ok: false, error: photo.error, message: messages[photo.error] });
        return;
      }
      mkdirSync(UPLOAD_DIR, { recursive: true });
      const fileName = `${ctx.building.id}-${randomBytes(8).toString('hex')}.${photo.ext}`;
      writeFileSync(join(UPLOAD_DIR, fileName), photo.buffer);
      const result = await store.checkIn(db, {
        visit,
        userId: req.user.id,
        technicianName,
        photoPath: fileName,
        note: String(req.body?.note ?? '').trim().slice(0, 300),
      });
      if (result.error) {
        const messages = {
          forbidden: 'التسجيل من حق فني تابع للمورّد اللي عليه العقد.',
          too_early: 'الزيارة دي معادها لسه مجاش.',
          expired: 'فات ٣ أيام على معاد الزيارة، مينفعش تتسجل.',
          not_scheduled: 'الزيارة دي اتسجلت خلاص.',
        };
        res.status(result.error === 'forbidden' ? 403 : 409).json({ ok: false, error: result.error, message: messages[result.error] });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/visits/:id/witness', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx) return;
      if (!ctx.isResident) {
        res.status(403).json({ ok: false, error: 'forbidden', message: 'الشهادة من حق سكان العمارة المعتمدين.' });
        return;
      }
      const visit = await store.findVisit(db, Number(req.params.id), ctx.building.id);
      if (!visit) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'الزيارة مش موجودة.' });
        return;
      }
      const decision = req.body?.decision === 'reject' ? 'reject' : req.body?.decision === 'approve' ? 'approve' : null;
      if (!decision) {
        res.status(400).json({ ok: false, error: 'invalid', message: 'اختار شهدت ولا رفضت.' });
        return;
      }
      const result = await store.witnessVisit(db, {
        visit,
        userId: req.user.id,
        decision,
        note: String(req.body?.note ?? '').trim().slice(0, 300),
      });
      if (result.error) {
        const messages = {
          not_checked_in: 'الزيارة لسه متسجلتش من الفني.',
          self_witness: 'مينفعش تشهد على زيارتك.',
          already_witnessed: 'إنت سجلت رأيك في الزيارة دي بالفعل.',
        };
        res.status(409).json({ ok: false, error: result.error, message: messages[result.error] });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/buildings/:code/contracts/:id/pay', requireUser, async (req, res, next) => {
    try {
      const ctx = await memberBuilding(req, res);
      if (!ctx || !requireCommittee(ctx, res)) return;
      const period = PERIOD_PATTERN.test(String(req.body?.period ?? '')) ? String(req.body.period) : store.currentPeriod();
      const result = await store.markPaid(db, {
        contractId: Number(req.params.id),
        buildingId: ctx.building.id,
        period,
        userId: req.user.id,
        note: String(req.body?.note ?? '').trim().slice(0, 200),
      });
      if (result.error === 'already_paid') {
        res.status(409).json({ ok: false, error: 'already', message: 'الشهر ده مسجل مدفوع خلاص.' });
        return;
      }
      if (result.error) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'العقد مش موجود.' });
        return;
      }
      res.json({ ok: true, released: result.released, held: result.held });
    } catch (error) {
      next(error);
    }
  });

  api.get('/n/:code', async (req, res, next) => {
    try {
      const building = await store.findBuildingByCode(db, req.params.code);
      if (!building) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'العمارة مش موجودة.' });
        return;
      }
      res.json({ ok: true, ...(await store.publicSummary(db, building)) });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', api);

  app.use((req, res) => {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'المسار مش موجود.' });
      return;
    }
    res.status(404).type('html').send(notFoundPage({ user: req.user ? withUser(req) : null }));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (req.originalUrl.startsWith('/api/')) {
      res.status(500).json({ ok: false, error: 'server', message: 'حصل خطأ عندنا. جرّب تاني.' });
      return;
    }
    res.status(500).type('text').send('حصل خطأ عندنا. جرّب تاني.');
  });

  app.locals.db = db;
  return app;
}

if (process.env.NODE_ENV !== 'test' && process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const app = await createApp({});
  app.listen(port, () => {
    console.log(`حضر شغال على http://localhost:${port}`);
  });
}
