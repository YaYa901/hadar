const meta = document.querySelector('meta[name="csrf"]');
const csrf = meta?.content ?? '';
const page = document.body.dataset.page;
const buildingCode = document.body.dataset.building;

function toast(message, kind = 'error') {
  let node = document.querySelector('.toast');
  if (!node) {
    node = document.createElement('div');
    node.className = 'toast';
    document.body.append(node);
  }
  node.textContent = message;
  node.dataset.kind = kind;
  node.classList.add('is-visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('is-visible'), 4200);
}

async function call(url, { method = 'POST', body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? 'حصل خطأ، جرّب تاني.');
  return data;
}

function formBody(form) {
  const data = {};
  for (const [key, value] of new FormData(form).entries()) {
    if (key === '_csrf') continue;
    data[key] = value;
  }
  return data;
}

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-api]');
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    const body = formBody(form);
    let url = form.dataset.api;
    const codeField = form.dataset.codeField;
    if (codeField) {
      const code = String(body[codeField] ?? '').trim().toUpperCase();
      delete body[codeField];
      if (!code) throw new Error('اكتب الكود.');
      url = url.replace(':code', encodeURIComponent(code));
    }
    const result = await call(url, { method: form.dataset.method ?? 'POST', body });
    if (form.dataset.redirect === 'building' && result.code) {
      location.href = `/b/${encodeURIComponent(result.code)}`;
      return;
    }
    form.reset();
    toast('تم.', 'ok');
    if (form.dataset.reload) setTimeout(() => location.reload(), 350);
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) button.disabled = false;
  }
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  try {
    if (action === 'checkin') {
      openCheckIn(button.dataset.visit);
      return;
    }
    if (action === 'witness') {
      const decision = button.dataset.decision;
      await call(`/api/buildings/${buildingCode}/visits/${button.dataset.visit}/witness`, { body: { decision } });
      toast(decision === 'approve' ? 'اتسجلت شهادتك.' : 'اتسجل إن الفني مجاش.', 'ok');
      setTimeout(() => location.reload(), 300);
      return;
    }
    button.disabled = true;
    if (action === 'approve') {
      await call(`/api/buildings/${buildingCode}/members/${button.dataset.member}/approve`);
      toast('العضوية اتاعتمدت.', 'ok');
    } else if (action === 'schedule') {
      const result = await call(`/api/buildings/${buildingCode}/contracts/${button.dataset.contract}/visits`, {
        body: { period: button.dataset.period },
      });
      toast(`اتجدول ${result.created} زيارة.`, 'ok');
    } else if (action === 'pay') {
      await call(`/api/buildings/${buildingCode}/contracts/${button.dataset.contract}/pay`, { body: {} });
      toast('اتسجل الدفع.', 'ok');
    }
    setTimeout(() => location.reload(), 300);
  } catch (error) {
    toast(error.message);
    button.disabled = false;
  }
});

function openCheckIn(visitId) {
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog';
  dialog.innerHTML = `
    <form class="stack" id="checkin-form">
      <h2>تسجيل حضور زيارة</h2>
      <p class="small muted">صورة للشغل في العمارة + اسم الفني. التسجيل بيتسجل بوقت النهارده.</p>
      <label class="field"><span>اسم الفني</span><input name="technicianName" required minlength="2" maxlength="60" autocomplete="name"></label>
      <label class="field"><span>صورة الزيارة</span><input name="photo" type="file" accept="image/png,image/jpeg" required></label>
      <label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="300" placeholder="غيّر زيت الموتور"></label>
      <div class="dialog-actions">
        <button class="button" type="submit">سجّل الحضور</button>
        <button class="button button-quiet" type="button" data-close>إلغاء</button>
      </div>
    </form>`;
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    const file = form.photo.files?.[0];
    if (!file) {
      toast('اختار صورة الزيارة.');
      return;
    }
    if (file.size > 1_500_000) {
      toast('الصورة أكبر من ١.٥ ميجا. صوّر بجودة أقل.');
      return;
    }
    const photo = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('مش عارف أقرا الصورة.'));
      reader.readAsDataURL(file);
    });
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      await call(`/api/buildings/${buildingCode}/visits/${visitId}/checkin`, {
        body: { technicianName: form.technicianName.value, photo, note: form.note.value },
      });
      dialog.close();
      toast('اتسجل الحضور، مستني شاهد من السكان.', 'ok');
      setTimeout(() => location.reload(), 400);
    } catch (error) {
      toast(error.message);
      submit.disabled = false;
    }
  });
}

if (page === 'building') {
  // الصفحة بتتبني على السيرفر؛ التحديث بعد أي إجراء بيحصل بإعادة تحميل.
}
