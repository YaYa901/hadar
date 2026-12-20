const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const SERVICES = {
  elevator: 'مصعد',
  pump: 'موتور مياه',
  cleaning: 'نظافة',
  generator: 'مولد',
  other: 'خدمة تانية',
};

const STATUS = {
  scheduled: { label: 'مستنية الفني', chip: 'is-waiting' },
  checked_in: { label: 'اتسجلت — مستنية شاهد', chip: 'is-pending' },
  witnessed: { label: 'مُثبتة بشاهد', chip: 'is-proven' },
  rejected: { label: 'الساكن قال إن الفني مجاش', chip: 'is-rejected' },
  missed: { label: 'فاتت من غير تسجيل', chip: 'is-missed' },
};

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const WEEKDAYS = ['الأحد', 'الاتنين', 'التلاتا', 'الأربعا', 'الخميس', 'الجمعة', 'السبت'];

const serviceLabel = (value) => SERVICES[value] ?? 'خدمة';
const statusOf = (value) => STATUS[value] ?? STATUS.scheduled;

export function dateLabel(date) {
  const value = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) return esc(date);
  return `${WEEKDAYS[value.getUTCDay()]} ${value.getUTCDate()} ${MONTHS[value.getUTCMonth()]}`;
}

export function monthLabel(period) {
  const [year, mon] = String(period ?? '').split('-').map(Number);
  if (!mon || mon < 1 || mon > 12) return esc(period);
  return `${MONTHS[mon - 1]} ${year}`;
}

export function money(piasters) {
  const pounds = Number(piasters ?? 0) / 100;
  const rounded = Math.round(pounds * 100) / 100;
  const text = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(rounded);
  return `${text} ج.م`;
}

const csrfField = (csrf) => `<input type="hidden" name="_csrf" value="${esc(csrf)}">`;

function layout({ title, description, body, user = null, active = '', page = '', building = '', scripts = true }) {
  const link = (href, label, key) =>
    `<a class="nav-link${active === key ? ' is-active' : ''}" href="${href}">${label}</a>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#1d2a24">
<meta name="csrf" content="${esc(user?.csrf ?? '')}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%231d2a24'/%3E%3Cpath d='M9 17l5 5 9-11' fill='none' stroke='%23d9b26a' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<link rel="stylesheet" href="/styles.css">
</head>
<body data-page="${esc(page)}" data-building="${esc(building)}">
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/">
      <span class="brand-mark">حضر</span>
      <span class="brand-note">إثبات زيارة فني خدمات العمارة</span>
    </a>
    <nav class="nav">
      ${
        user
          ? `${link('/app', 'عماراتي', 'app')}${link('/privacy', 'الخصوصية', 'privacy')}
             <form class="inline" method="post" action="/logout">${csrfField(user.csrf)}<button class="link-button" type="submit">خروج</button></form>`
          : `${link('/login', 'دخول', 'login')}${link('/signup', 'حساب جديد', 'signup')}`
      }
    </nav>
  </div>
</header>
<main class="wrap">
${body}
</main>
<footer class="site-footer">
  <div class="wrap footer-inner">
    <p class="small muted">حضر بيثبت إن الزيارة حصلت (فني سجل حضور بصورة، وساكن شهد) — مش بديل عن نظام صيانة، ومش بيحكم على جودة الشغل.</p>
    <p class="small"><a href="/privacy">الخصوصية</a></p>
  </div>
</footer>
${scripts ? '<script type="module" src="/app.js"></script>' : ''}
</body>
</html>`;
}

export function landingPage({ user = null } = {}) {
  const body = `
  <section class="hero">
    <div class="hero-copy">
      <p class="eyebrow">لمناوبات الصيانة والنظافة في العمارة</p>
      <h1>الصرف على الزيارة بيتوقف على إثباتها</h1>
      <p class="lead">لجنة العمارة بتدفع كل شهر لمقاول المصعد أو الموتور أو النظافة، وفي الآخر مفيش دليل إن الفني جه فعلًا. الحارس بيقول جه، الشركة بتقول جه، والسكان مش فاضيين يتابعوا. حضر بيحوّل الزيارة لسجل: الفني بيسجل حضوره بصورة ووقت، وساكن من العمارة بيشهد إنه شافه، والشهر بيتصرف على الزيارات المُثبتة بس.</p>
      <div class="hero-actions">
        <a class="button" href="/signup">افتح عمارتك</a>
        <a class="button button-quiet" href="/login">عندي حساب</a>
      </div>
      <p class="small muted">حضر بيثبت إن الزيارة حصلت. مش بيقيس جودة الشغل، ومش بديل عن نظام صيانة.</p>
    </div>
    <div class="mock panel">
      <div class="mock-head">
        <span class="mock-title">عمارة ١٢ — حي الجامعة</span>
        <span class="chip is-proven">مُثبتة</span>
      </div>
      <ul class="visits mock-visits">
        <li class="visit is-proven">
          <div class="visit-main"><span class="visit-date">السبت ٥ ديسمبر</span><span class="visit-service">مصعد · شركة النور للمصاعد</span></div>
          <div class="visit-proof"><span class="chip is-proven">شهد ساكن</span><span class="visit-time">١٠:٤٢ ص</span></div>
        </li>
        <li class="visit is-pending">
          <div class="visit-main"><span class="visit-date">الاتنين ١٥ ديسمبر</span><span class="visit-service">موتور مياه · ورشة الحرية</span></div>
          <div class="visit-proof"><span class="chip is-pending">مستنية شاهد</span><span class="visit-time">٩:١٥ ص</span></div>
        </li>
        <li class="visit is-missed">
          <div class="visit-main"><span class="visit-date">الخميس ٢٥ ديسمبر</span><span class="visit-service">نظافة · شركة البياضة</span></div>
          <div class="visit-proof"><span class="chip is-missed">فاتت من غير تسجيل</span></div>
        </li>
      </ul>
      <div class="mock-ledger">
        <div><span class="small muted">المستحق عن الشهر</span><strong>1,200 ج.م</strong></div>
        <div><span class="small muted">قابل للصرف (٣ من ٤)</span><strong class="is-good">900 ج.م</strong></div>
        <div><span class="small muted">موقوف (زيارة واحدة)</span><strong class="is-bad">300 ج.م</strong></div>
      </div>
    </div>
  </section>

  <section class="steps">
    <article class="step">
      <span class="step-num">١</span>
      <h2>الفني بيسجل حضوره</h2>
      <p>من موبايله، في نفس اليوم: صورة للشغل واسمه ووقت التسجيل. مفيش تسجيل قبل المعاد ولا بعده بأكتر من ٣ أيام.</p>
    </article>
    <article class="step">
      <span class="step-num">٢</span>
      <h2>ساكن بيشهد</h2>
      <p>ساكن معتمد من العمارة بيشوف الزيارة على حسابه ويقول «شهدت» أو «الفني مجاش». الفني مايقدرش يشهد لنفسه.</p>
    </article>
    <article class="step">
      <span class="step-num">٣</span>
      <h2>الصرف بيتحسب</h2>
      <p>اللجنة بتشوف قبل ما تدفع: كام زيارة اتثبتت، وكام مستنية شاهد، وكام فاتت من غير تسجيل — والفلوس الموقوفة ظاهرة.</p>
    </article>
  </section>

  <section class="honest">
    <h2>حدود لازم تعرفها</h2>
    <p>حضر بيثبت إن الفني سجل حضور في العمارة في يوم معيّن، وإن ساكن شاف الزيارة. مش بيقيس جودة الشغل ولا بيضمن إن الفني عمل اللي عليه. لو حد من السكان مش متابع، الزيارة بتفضل «مستنية شاهد» ومش بتتحسب. ولو ساكن شهد وهو مش موجود، ده غش في السجل والأداة مش هتمنعه — بس بتسجّل مين شهد وامتى، فيبقى فيه اسم مسؤول.</p>
  </section>`;
  return layout({
    title: 'حضر — إثبات زيارة فني خدمات العمارة',
    description: 'الفني يسجل حضوره بصورة، وساكن يشهد، وصرف العمارة بيتحسب على الزيارات المُثبتة بس.',
    body,
    user,
  });
}

export function authPage({ mode = 'login', csrf = '', errors = [], values = {} }) {
  const isSignup = mode === 'signup';
  const body = `
  <section class="auth">
    <div class="auth-card">
      <h1>${isSignup ? 'حساب جديد' : 'دخول'}</h1>
      <p class="muted">${isSignup ? 'حساب لساكن أو عضو لجنة أو فني.' : 'ادخل عشان تشوف عمارتك وزياراتها.'}</p>
      ${errors.length ? `<ul class="errors">${errors.map((error) => `<li>${esc(error)}</li>`).join('')}</ul>` : ''}
      <form method="post" action="${isSignup ? '/signup' : '/login'}" class="stack">
        ${csrfField(csrf)}
        ${isSignup ? `<label class="field"><span>اسمك</span><input name="name" value="${esc(values.name ?? '')}" required maxlength="60" autocomplete="name"></label>` : ''}
        <label class="field"><span>البريد الإلكتروني</span><input type="email" name="email" value="${esc(values.email ?? '')}" required autocomplete="email"></label>
        <label class="field"><span>كلمة المرور</span><input type="password" name="password" required minlength="8" autocomplete="${isSignup ? 'new-password' : 'current-password'}"></label>
        <button class="button" type="submit">${isSignup ? 'إنشاء الحساب' : 'دخول'}</button>
      </form>
      <p class="small muted">${isSignup ? 'عندك حساب؟ <a href="/login">ادخل</a>' : 'مش عندك حساب؟ <a href="/signup">اعمل واحد</a>'}</p>
    </div>
  </section>`;
  return layout({
    title: isSignup ? 'حساب جديد — حضر' : 'دخول — حضر',
    description: 'دخول سكان العمارة واللجنة والفنيين.',
    body,
  });
}

export function dashboardPage({ user, buildings }) {
  const body = `
  <section class="dash">
    <header class="dash-head">
      <div>
        <p class="eyebrow">أهلًا ${esc(user.name)}</p>
        <h1>عماراتي</h1>
      </div>
      <p class="muted small">${buildings.length ? `${buildings.length} عمارة` : 'لسه مفيش عمارات'}</p>
    </header>
    <div class="dash-grid">
      <div class="panel">
        <h2>العمارات اللي إنت فيها</h2>
        ${
          buildings.length
            ? `<div class="building-list">${buildings
                .map(
                  (row) => `<a class="building-card" href="/b/${esc(row.code)}">
                    <div class="building-card-head">
                      <h3>${esc(row.name)}</h3>
                      <span class="chip ${row.role === 'committee' ? 'is-proven' : 'is-open'}">${row.role === 'committee' ? 'لجنة' : 'ساكن'}</span>
                    </div>
                    <p class="small muted">${esc(row.city)} · ${row.contract_count} عقد خدمة · ${row.member_count} عضو · كود ${esc(row.code)}</p>
                    ${row.status === 'pending' ? '<p class="small"><span class="chip is-pending">عضوية مستنية موافقة اللجنة</span></p>' : ''}
                    ${Number(row.pending_count) > 0 && row.role === 'committee' ? `<p class="small"><span class="chip is-pending">${row.pending_count} طلب انضمام</span></p>` : ''}
                  </a>`
                )
                .join('')}</div>`
            : '<p class="empty">افتح عمارة جديدة، أو انضم بكود من اللجنة، أو ادخل بكود مورّد لو إنت فني.</p>'
        }
      </div>
      <div class="side">
        <section class="panel">
          <h2>عمارة جديدة (إنت اللجنة)</h2>
          <form class="stack" data-api="/api/buildings" data-method="POST" data-redirect="building">
            <label class="field"><span>اسم العمارة</span><input name="name" required maxlength="60" placeholder="عمارة ١٢ - شارع الجمهورية"></label>
            <label class="field"><span>العنوان</span><input name="address" required maxlength="120" placeholder="شارع الجمهورية، بجوار مسجد النور"></label>
            <label class="field"><span>المدينة / المنطقة</span><input name="city" required maxlength="60" placeholder="أسيوط"></label>
            <button class="button" type="submit">افتح العمارة</button>
            <p class="small muted">بيتولّد كود للعمارة تبعته للسكان، وكود لكل مورّد تبعته للفني.</p>
          </form>
        </section>
        <section class="panel">
          <h2>انضم لعمارة بكود</h2>
          <form class="stack" data-api="/api/buildings/:code/join" data-method="POST" data-code-field="code" data-reload="1">
            <label class="field"><span>كود العمارة</span><input name="code" required maxlength="10" placeholder="A7K2M9" autocapitalize="characters"></label>
            <label class="field"><span>رقم الشقة (اختياري)</span><input name="unit" maxlength="20" placeholder="٤"></label>
            <button class="button button-quiet" type="submit">ابعت طلب الانضمام</button>
            <p class="small muted">الطلب بيظهر للجنة عشان تعتمده.</p>
          </form>
        </section>
        <section class="panel">
          <h2>إنت فني؟ ادخل بكود المورّد</h2>
          <form class="stack" data-api="/api/providers/join" data-method="POST" data-reload="1">
            <label class="field"><span>كود المورّد</span><input name="invite" required maxlength="12" placeholder="K7H2P9QA" autocapitalize="characters"></label>
            <button class="button button-quiet" type="submit">اربط حسابي بالمورّد</button>
          </form>
        </section>
      </div>
    </div>
  </section>`;
  return layout({
    title: 'عماراتي — حضر',
    description: 'عماراتك وزياراتها.',
    body,
    user,
    active: 'app',
    page: 'dashboard',
  });
}

function visitRow(visit, state) {
  const status = statusOf(visit.effective_status ?? visit.status);
  const mineProvider = state.provider && Number(visit.provider_id) === Number(state.provider.id);
  const actions = [];
  const canCheckIn =
    mineProvider && visit.status === 'scheduled' && visit.scheduled_for <= state.today && visit.scheduled_for >= addDaysIso(state.today, -3);
  if (canCheckIn) {
    actions.push(`<button class="button button-small" data-action="checkin" data-visit="${esc(visit.id)}">سجّل الحضور</button>`);
  }
  if (visit.status === 'checked_in' && state.isResident && Number(visit.technician_user_id) !== Number(state.userId)) {
    actions.push(`<button class="button button-small" data-action="witness" data-visit="${esc(visit.id)}" data-decision="approve">شهدت إنه جه</button>`);
    actions.push(`<button class="link-button small" data-action="witness" data-visit="${esc(visit.id)}" data-decision="reject">الفني مجاش</button>`);
  }
  const time = visit.checked_in_at
    ? new Date(visit.checked_in_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
    : '';
  return `<li class="visit is-${esc(visit.effective_status ?? visit.status)}">
    <div class="visit-main">
      <span class="visit-date">${dateLabel(visit.scheduled_for)}</span>
      <span class="visit-service">${serviceLabel(visit.service)} · ${esc(visit.provider_name)}</span>
      ${visit.technician_name ? `<span class="visit-tech small muted">سجلها ${esc(visit.technician_name)}${time ? ` الساعة ${esc(time)}` : ''}</span>` : ''}
      ${visit.photo_path ? `<a class="small" href="/media/${esc(visit.photo_path)}" target="_blank" rel="noopener">صورة الزيارة</a>` : ''}
    </div>
    <div class="visit-proof">
      <span class="chip ${status.chip}">${status.label}</span>
      ${Number(visit.approvals) > 0 ? `<span class="small muted">${visit.approvals} شاهد</span>` : ''}
      ${actions.length ? `<span class="visit-actions">${actions.join('')}</span>` : ''}
    </div>
  </li>`;
}

function addDaysIso(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function buildingPage({ user, state }) {
  const { building, period, membership, visits, ledger, members, providers, contracts, provider } = state;
  const pendingMembers = members.filter((member) => member.status === 'pending');
  const stats = {
    visits: visits.length,
    proven: visits.filter((visit) => (visit.effective_status ?? visit.status) === 'witnessed').length,
    pending: visits.filter((visit) => (visit.effective_status ?? visit.status) === 'checked_in').length,
    missed: visits.filter((visit) => (visit.effective_status ?? visit.status) === 'missed').length,
    held: ledger.reduce((sum, row) => sum + row.held, 0),
  };
  const view = { ...state, userId: user.id };
  const periods = [period];
  const next = new Date(`${period}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() - 1);
  periods.push(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`);

  const body = `
  <section class="building-page">
    <header class="building-head">
      <div>
        <h1>${esc(building.name)}</h1>
        <p class="muted">${esc(building.city)} · كود ${esc(building.code)} · ${membership.role === 'committee' ? 'عضو لجنة' : membership.role === 'technician' ? 'فني' : 'ساكن'}${provider ? ` · فني تابع لـ${esc(provider.name)}` : ''}</p>
      </div>
      <div class="building-actions">
        <a class="link-button small" href="/n/${esc(building.code)}" target="_blank" rel="noopener">الصفحة العامة</a>
        <div class="period-switch">${periods
          .map(
            (value) =>
              `<a class="period-link${value === period ? ' is-active' : ''}" href="/b/${esc(building.code)}?period=${esc(value)}">${monthLabel(value)}</a>`
          )
          .join('')}</div>
      </div>
    </header>

    ${
      membership.status === 'pending'
        ? '<p class="notice is-warn">عضويتك لسه مستنية موافقة اللجنة. لما تتعتمد هتشوف الزيارات وتقدر تشهد.</p>'
        : ''
    }

    <div class="stat-row">
      <div class="stat"><p class="stat-label">زيارات الشهر</p><p class="stat-value">${stats.visits}</p></div>
      <div class="stat"><p class="stat-label">مُثبتة بشاهد</p><p class="stat-value is-good">${stats.proven}</p></div>
      <div class="stat"><p class="stat-label">مستنية شاهد</p><p class="stat-value">${stats.pending}</p></div>
      <div class="stat"><p class="stat-label">فلوس موقوفة</p><p class="stat-value${stats.held ? ' is-bad' : ''}">${money(stats.held)}</p></div>
    </div>

    <div class="building-grid">
      <div class="main-col">
        <section class="panel">
          <div class="panel-head">
            <h2>زيارات ${monthLabel(period)}</h2>
            <p class="small muted">«مُثبتة» يعني الفني سجل وساكن شهد. «مستنية شاهد» يعني اتسجلت بس محدش شهد لسه.</p>
          </div>
          ${
            visits.length
              ? `<ul class="visits">${visits.map((visit) => visitRow(visit, view)).join('')}</ul>`
              : `<p class="empty">مفيش زيارات مجدولة الشهر ده. اللجنة أو المورّد بيجدولوا زيارات العقد من الشهر ده.</p>`
          }
        </section>

        <section class="panel">
          <h2>حساب الشهر</h2>
          ${
            ledger.length
              ? `<div class="table-scroll"><table class="ledger">
                  <thead><tr><th>المورّد</th><th>الخدمة</th><th>المستحق</th><th>زيارات مُثبتة</th><th>قابل للصرف</th><th>موقوف</th><th>الحالة</th></tr></thead>
                  <tbody>${ledger
                    .map(
                      (row) => `<tr>
                        <td>${esc(row.providerName)}</td>
                        <td>${serviceLabel(row.service)}</td>
                        <td class="num">${money(row.monthlyFee)}</td>
                        <td class="num" dir="ltr">${row.witnessed} / ${row.visitsPerMonth}</td>
                        <td class="num is-good">${money(row.released)}</td>
                        <td class="num ${row.held ? 'is-bad' : ''}">${money(row.held)}</td>
                        <td>${
                          row.paidAt
                            ? '<span class="chip is-proven">اتسجل الدفع</span>'
                            : state.isCommittee
                              ? `<button class="button button-small" data-action="pay" data-contract="${row.contractId}">سجّل الدفع</button>`
                              : '<span class="chip is-waiting">لسه</span>'
                        }</td>
                      </tr>`
                    )
                    .join('')}</tbody>
                  <tfoot><tr>
                    <th colspan="2">الإجمالي</th>
                    <td class="num">${money(ledger.reduce((sum, row) => sum + row.monthlyFee, 0))}</td>
                    <td class="num">${ledger.reduce((sum, row) => sum + row.witnessed, 0)} / ${ledger.reduce((sum, row) => sum + row.visitsPerMonth, 0)}</td>
                    <td class="num is-good">${money(ledger.reduce((sum, row) => sum + row.released, 0))}</td>
                    <td class="num is-bad">${money(ledger.reduce((sum, row) => sum + row.held, 0))}</td>
                    <td></td>
                  </tr></tfoot>
                </table></div>
                <p class="small muted">قابل للصرف = الزيارات المُثبتة × قيمة الزيارة (المستحق ÷ عدد الزيارات في الشهر). الموقوف هو الباقي لحد ما يتثبت.</p>`
              : '<p class="empty">مفيش عقود خدمة نشطة لسه.</p>'
          }
        </section>
      </div>

      <div class="side">
        ${
          state.isCommittee
            ? `<section class="panel">
                <h2>المورّدون والعقود</h2>
                <form class="stack" data-api="/api/buildings/${esc(building.code)}/providers" data-method="POST" data-reload="1">
                  <label class="field"><span>اسم المورّد</span><input name="name" required maxlength="60" placeholder="شركة النور للمصاعد"></label>
                  <label class="field"><span>الخدمة</span>
                    <select name="service" required>
                      ${Object.entries(SERVICES).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('')}
                    </select>
                  </label>
                  <label class="field"><span>تليفون (اختياري)</span><input name="contact" maxlength="40" placeholder="01xxxxxxxxx"></label>
                  <button class="button button-quiet button-small" type="submit">أضف مورّد</button>
                </form>
                ${
                  providers.length
                    ? `<ul class="providers">${providers
                        .map(
                          (item) => `<li>
                            <div><strong>${esc(item.name)}</strong> <span class="small muted">${serviceLabel(item.service)}</span></div>
                            <div class="small muted">كود الفنيين: <code dir="ltr">${esc(item.invite_code)}</code></div>
                            <div class="small muted">${item.technician_count} فني · ${item.contract_count} عقد</div>
                          </li>`
                        )
                        .join('')}</ul>`
                    : '<p class="small muted">لسه مفيش مورّدين.</p>'
                }
                ${
                  providers.length
                    ? `<form class="stack contract-form" data-api="/api/buildings/${esc(building.code)}/contracts" data-method="POST" data-reload="1">
                        <h3 class="sub-head">عقد جديد</h3>
                        <label class="field"><span>المورّد</span>
                          <select name="providerId" required>
                            ${providers.map((item) => `<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}
                          </select>
                        </label>
                        <label class="field"><span>زيارات في الشهر</span><input name="visitsPerMonth" type="number" min="1" max="31" value="2" required></label>
                        <label class="field"><span>قيمة العقد الشهري (جنيه)</span><input name="monthlyFee" type="number" min="0" max="1000000" step="1" value="600" required></label>
                        <label class="field"><span>يبدأ من</span><input name="startsOn" type="date" required></label>
                        <button class="button button-small" type="submit">احفظ العقد</button>
                      </form>`
                    : ''
                }
                ${
                  contracts.length
                    ? `<h3 class="sub-head">جدولة زيارات الشهر</h3><ul class="contracts">${contracts
                        .map(
                          (contract) => `<li>
                            <div><strong>${esc(contract.provider_name)}</strong> <span class="small muted">${serviceLabel(contract.service)} · ${contract.visits_per_month} زيارة · ${money(contract.monthly_fee)}</span></div>
                            <button class="link-button small" data-action="schedule" data-contract="${esc(contract.id)}" data-period="${esc(period)}">جدول زيارات ${monthLabel(period)}</button>
                          </li>`
                        )
                        .join('')}</ul>`
                    : ''
                }
              </section>`
            : ''
        }

        ${
          state.isCommittee
            ? `<section class="panel">
                <h2>السكان</h2>
                ${
                  pendingMembers.length
                    ? `<ul class="pending">${pendingMembers
                        .map(
                          (member) => `<li><span>${esc(member.name)} <span class="small muted">${esc(member.unit || 'بدون شقة')}</span></span>
                            <button class="button button-small" data-action="approve" data-member="${esc(member.id)}">اعتمد</button></li>`
                        )
                        .join('')}</ul>`
                    : '<p class="small muted">مفيش طلبات انضمام مستنية.</p>'
                }
                <p class="small muted">${members.filter((m) => m.status === 'approved').length} عضو معتمد</p>
              </section>`
            : ''
        }

        <section class="panel">
          <h2>إنت مين هنا</h2>
          <p class="small">${membership.role === 'committee' ? 'عضو لجنة العمارة' : membership.role === 'technician' ? 'فني' : 'ساكن'}${provider ? ` · فني تابع لـ${esc(provider.name)}` : ''}</p>
          ${provider ? '<p class="small muted">لو إنت فني، تقدر تسجل حضور الزيارات اللي معادها النهارده من فوق.</p>' : ''}
          ${state.isResident ? '<p class="small muted">الشهادة على زيارة بتتسجل باسمك ووقتها، وبتفضل في السجل.</p>' : ''}
        </section>
      </div>
    </div>
  </section>`;
  return layout({
    title: `${building.name} — حضر`,
    description: `زيارات وحساب ${building.name}.`,
    body,
    user,
    active: 'app',
    page: 'building',
    building: building.code,
  });
}

export function publicPage({ summary }) {
  const body = `
  <section class="public-page">
    <header class="public-head">
      <p class="eyebrow">${esc(summary.building.city)}</p>
      <h1>سجل خدمات ${esc(summary.building.name)}</h1>
      <p class="muted">${monthLabel(summary.period)} · آخر الزيارات</p>
    </header>
    <p class="notice is-warn">
      الصفحة دي بتعرض اللي اتسجل فعلًا: زيارة سجلها الفني وساكن شهد عليها = «مُثبتة». اللي مكتوب عليها «مستنية شاهد» اتسجلت بس محدش شهد لسه.
      ولو الخدمة مش ظاهرة هنا، فده معناه إن مفيش سجل، مش إن الخدمة اتعملت.
    </p>
    ${
      summary.services.length
        ? `<section class="panel"><h2>ملخص ${monthLabel(summary.period)}</h2>
            <ul class="public-services">${summary.services
              .map(
                (row) => `<li>
                  <div><strong>${serviceLabel(row.service)}</strong> <span class="small muted">${esc(row.providerName)}</span></div>
                  <div class="small">مُثبتة ${row.witnessed} · مستنية شاهد ${row.pendingWitness} · فاتت ${row.missed}</div>
                </li>`
              )
              .join('')}</ul></section>`
        : '<p class="empty">مفيش عقود خدمة منشورة للعمارة دي.</p>'
    }
    <section class="panel">
      <h2>آخر الزيارات</h2>
      ${
        summary.visits.length
          ? `<ul class="public-visits">${summary.visits
              .map((visit) => {
                const status = statusOf(visit.status);
                return `<li class="visit is-${esc(visit.status)}">
                  <div class="visit-main"><span class="visit-date">${dateLabel(visit.date)}</span><span class="visit-service">${serviceLabel(visit.service)} · ${esc(visit.provider)}</span></div>
                  <span class="chip ${status.chip}">${status.label}</span>
                </li>`;
              })
              .join('')}</ul>`
          : '<p class="empty">مفيش زيارات مسجلة لسه.</p>'
      }
    </section>
    <p class="small muted">الصفحة دي من غير أسماء سكان ولا صور. الصور بتتفتح لأعضاء العمارة بس.</p>
  </section>`;
  return layout({
    title: `سجل خدمات ${summary.building.name} — حضر`,
    description: `سجل زيارات خدمات ${summary.building.name}.`,
    body,
    page: 'public',
    building: summary.building.code,
  });
}

export function privacyPage({ user = null } = {}) {
  const body = `
  <section class="prose">
    <h1>الخصوصية</h1>
    <h2>اللي بيتخزن</h2>
    <ul>
      <li>من الحساب: الاسم، البريد، وهاش كلمة المرور (scrypt).</li>
      <li>من العمارة: الاسم والعنوان والمدينة، وأسماء المورّدين والعقود.</li>
      <li>من الزيارة: التاريخ، اسم الفني، وقت التسجيل، والصورة اللي رفعها.</li>
      <li>من الشهادة: مين شهد وامتى والقرار، وممكن ملاحظة يكتبها.</li>
    </ul>
    <h2>مين بيشوف إيه</h2>
    <p>صور الزيارات وأسماء السكان بتتفتح لأعضاء العمارة المعتمدين بس. الصفحة العامة بتعرض حالة الزيارة والخدمة من غير أسماء ولا صور.</p>
    <h2>اللي مش بيتخزن</h2>
    <p>مفيش تتبّع موقع، ومفيش بيانات دفع. الأداة بتسجل إن الزيارة حصلت، مش بتحوّل فلوس.</p>
  </section>`;
  return layout({
    title: 'الخصوصية — حضر',
    description: 'اللي بيتخزن في حضر.',
    body,
    user,
    active: 'privacy',
  });
}

export function notFoundPage({ user = null } = {}) {
  const body = `
  <section class="prose">
    <h1>الصفحة مش موجودة</h1>
    <p>الرابط ده مش بيوصل لحاجة. <a href="/">ارجع للصفحة الرئيسية</a>.</p>
  </section>`;
  return layout({
    title: 'الصفحة مش موجودة — حضر',
    description: 'الرابط مش موجود.',
    body,
    user,
    scripts: false,
  });
}
