import { auth, callBackend, getSignedMediaUrl, supabase } from './supabase.js';

const CONTENT_TABS = [
  { id: 'anime', label: 'الأنمي' },
  { id: 'manga', label: 'المانجا' },
  { id: 'seasons', label: 'المواسم' },
  { id: 'news', label: 'الأخبار والمقالات' },
  { id: 'events', label: 'الفعاليات' },
  { id: 'groups', label: 'المجموعات' },
  { id: 'characters', label: 'الشخصيات' },
  { id: 'companies', label: 'الشركات' },
  { id: 'people', label: 'الأشخاص' },
  { id: 'quotes', label: 'الاقتباسات' },
  { id: 'promotions', label: 'العروض' },
  { id: 'home_banners', label: 'واجهة الرئيسية' },
  { id: 'stories', label: 'القصص' },
  { id: 'staff', label: 'طاقم العمل' },
  { id: 'support_faqs', label: 'الدعم والأسئلة' },
  { id: 'store_items', label: 'متجر العناصر' }
];
const TABS = [
  { id: 'overview', label: 'الرئيسية', roles: ['moderator', 'admin', 'owner'] },
  { id: 'users', label: 'المستخدمون', roles: ['admin', 'owner'] },
  { id: 'roles', label: 'الصلاحيات', roles: ['admin', 'owner'] },
  { id: 'wallet', label: 'بنك العملات', roles: ['admin', 'owner'] },
  { id: 'posts', label: 'المنشورات', roles: ['moderator', 'admin', 'owner'] },
  { id: 'comments', label: 'التعليقات', roles: ['moderator', 'admin', 'owner'] },
  { id: 'reports', label: 'البلاغات', roles: ['moderator', 'admin', 'owner'] },
  ...CONTENT_TABS.map(tab => ({ ...tab, roles: ['admin', 'owner'] })),
  { id: 'logs', label: 'سجل العمليات', roles: ['owner'] },
  { id: 'settings', label: 'إعدادات النظام', roles: ['owner'] }
];
const ui = { role: 'member', tab: 'overview', search: '', records: new Map(), mountedRoot: null, loading: false, requestId: 0, searchTimer: null, userPageToken: null, userRows: [], walletPageToken: null, walletRows: [], walletSelectedUser: null };
const esc = value => String(value ?? '').replace(/[&<>\"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[character]);
const isAdminSection = section => CONTENT_TABS.some(tab => tab.id === section);

export function adminPageMarkup(role, initialTab = '') {
  const tabs = TABS.filter(tab => tab.roles.includes(role));
  if (initialTab && tabs.some(tab => tab.id === initialTab)) ui.tab = initialTab;
  const activeTab = tabs.some(tab => tab.id === ui.tab) ? ui.tab : tabs[0]?.id || 'overview';
  ui.role = role;
  ui.tab = activeTab;
  if (!tabs.length) return `<div class="admin-page"><section class="admin-denied"><h1>لوحة الإدارة</h1><p>لا تملك رتبة إدارية للوصول إلى هذه الصفحة.</p><button data-action="profile-back">رجوع</button></section></div>`;
  return `<div class="admin-page" id="admin-root" data-role="${esc(role)}">
    <header class="admin-header"><button type="button" class="admin-back" data-action="profile-back" aria-label="رجوع">‹</button><div><small>ANMESSA · SUPABASE</small><h1>لوحة الإدارة</h1><p>الدور الحالي: <strong>${esc(roleLabel(role))}</strong></p></div><button type="button" class="admin-refresh" data-admin-action="refresh" aria-label="تحديث">↻</button></header>
    <nav class="admin-tabs" aria-label="أقسام لوحة الإدارة">${tabs.map(tab => `<button type="button" class="admin-tab ${tab.id === activeTab ? 'active' : ''}" data-admin-tab="${tab.id}" aria-current="${tab.id === activeTab ? 'page' : 'false'}">${tab.label}</button>`).join('')}</nav>
    <div class="admin-feedback" id="admin-feedback" role="status" aria-live="polite"></div>
    <main class="admin-pane" id="admin-pane" aria-live="polite"><div class="admin-loading">جار تحميل لوحة Supabase…</div></main>
  </div>`;
}
function roleLabel(role) {
  return ({ owner: 'مالك', admin: 'مدير', moderator: 'مشرف', member: 'عضو', guest: 'زائر' })[role] || 'عضو';
}

function statusLabel(status) {
  return ({ published: 'منشور', open: 'مفتوح', reviewed: 'تمت المراجعة', actioned: 'تم اتخاذ إجراء', dismissed: 'مستبعد', hidden: 'مخفي', archived: 'مؤرشف', draft: 'مسودة', private: 'خاص' })[status] || status || '—';
}

function setFeedback(message, isError = false) {
  const output = document.getElementById('admin-feedback');
  if (!output) return;
  output.textContent = message;
  output.classList.toggle('error', isError);
}

function currentPane() {
  return document.getElementById('admin-pane');
}

function currentTab() {
  return ui.tab;
}

function accessible(tab) {
  return TABS.find(item => item.id === tab)?.roles.includes(ui.role) || false;
}

export async function mountAdminPanel(role, initialTab = '') {
  const root = document.getElementById('admin-root');
  if (!root || !['owner', 'admin', 'moderator'].includes(role)) return;
  ui.role = role;
  if (initialTab && accessible(initialTab)) ui.tab = initialTab;
  if (!accessible(ui.tab)) ui.tab = 'overview';
  ui.mountedRoot = root;
  await loadSection();
}

async function readCollection(name) {
  const result = await callBackend('adminReadCollection', { collection: name, limit: 100 });
  if (!Array.isArray(result)) throw new Error('استجابة بيانات لوحة الإدارة غير صالحة.');
  return Promise.all(result.map(async record => ({
    ...record,
    ...(record.imageUrl ? { imageUrl: await getSignedMediaUrl(record.imageUrl).catch(() => record.imageUrl) } : {})
  })));
}

function renderOverview(data) {
  const labels = { users: 'المستخدمون', posts: 'المنشورات', comments: 'التعليقات', reports: 'البلاغات', anime: 'الأنمي', manga: 'المانجا', seasons: 'المواسم', news: 'الأخبار والمقالات', events: 'الفعاليات', groups: 'المجموعات', characters: 'الشخصيات', companies: 'الشركات', people: 'الأشخاص', quotes: 'الاقتباسات', promotions: 'العروض', home_banners: 'واجهة الرئيسية', stories: 'القصص', staff: 'طاقم العمل', support_faqs: 'الأسئلة الشائعة', store_items: 'متجر العناصر' };
  const cards = Object.entries(data.counts || {}).map(([key, value]) => `<article class="admin-stat"><span>${esc(labels[key] || key)}</span><strong>${Number(value) || 0}</strong></article>`).join('');
  return `<section class="admin-overview"><div class="admin-intro"><span class="admin-shield">✓</span><div><strong>لوحة آمنة بصلاحيات Supabase</strong><small>كل التغييرات الحساسة تمر عبر database RPCs وتُسجّل.</small></div></div><div class="admin-stats-grid">${cards || '<p>لا توجد بيانات إحصائية بعد.</p>'}</div><p class="admin-note">الإحصاءات محسوبة من قاعدة بيانات Supabase الجديدة؛ قد تكون الأعداد صفرًا ما دام المحتوى لم يُضف إليها.</p></section>`;
}

function renderUserRows(users, rolePicker = false) {
  if (!users.length) return '<div class="admin-empty">لا يوجد مستخدمون مطابقون.</div>';
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المستخدم</th><th>البريد</th><th>الرتبة</th><th>الحالة</th><th>UID</th><th>إجراء</th></tr></thead><tbody>${users.map(user => {
    const protectedAccount = user.role === 'owner' || user.uid === auth.currentUser?.uid || (ui.role === 'admin' && user.role === 'admin');
    const action = protectedAccount
      ? '<span class="admin-protected">محمي</span>'
      : rolePicker
        ? `<button type="button" class="admin-small-button" data-admin-action="select-role-user" data-uid="${esc(user.uid)}">منح صلاحية</button>`
        : `<button type="button" class="admin-small-button ${user.disabled ? '' : 'danger'}" data-admin-action="toggle-user" data-uid="${esc(user.uid)}" data-disabled="${!user.disabled}">${user.disabled ? 'تفعيل' : 'إيقاف'}</button>`;
    return `<tr><td>${esc(user.displayName || 'بدون اسم')}</td><td dir="ltr">${esc(user.email || '—')}</td><td>${esc(roleLabel(user.role))}</td><td>${user.disabled ? 'موقوف' : 'نشط'}</td><td class="admin-uid" dir="ltr">${esc(user.uid)}</td><td>${action}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderRolePanel(users, canLoadMore = false) {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>منح الصلاحيات</h2><p>اختر مستخدمًا من القائمة ثم حدّد رتبته. حساب المالك الثابت ${esc('alwealialhse@gmail.com')} محمي ولا يمكن تغييره أو تعطيله.</p></div></div><form class="admin-form admin-role-form" data-admin-form="set-role"><label>UID المستخدم<input name="uid" maxlength="128" autocomplete="off" required placeholder="Supabase UID"></label><label>الرتبة المطلوبة<select name="role"><option value="guest">زائر</option><option value="member">عضو</option><option value="moderator">مشرف</option>${ui.role === 'owner' ? '<option value="admin">مدير</option>' : ''}</select></label><button class="admin-primary" type="submit">تحديث الصلاحية</button></form>${ui.role === 'owner' ? '<p class="admin-note">المالك الكامل ثابت على البريد المعتمد؛ امنح المديرين أو المشرفين صلاحياتهم من القائمة أدناه.</p>' : ''}<h3 class="admin-list-title">المستخدمون والرتب</h3>${renderUserRows(users, true)}${canLoadMore ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : ''}</section>`;
}

function formatWalletBalance(value) {
  const balance = Number(value);
  return new Intl.NumberFormat('ar').format(Number.isSafeInteger(balance) && balance >= 0 ? balance : 0);
}

function renderWalletRows(users) {
  if (!users.length) return '<div class="admin-empty">لا توجد حسابات مطابقة لهذا البحث.</div>';
  return `<div class="admin-wallet-users">${users.map(user => {
    const selected = ui.walletSelectedUser?.uid === user.uid;
    return `<article class="admin-wallet-user"><div class="admin-wallet-user-main"><strong>${esc(user.displayName || 'بدون اسم')}</strong><small dir="ltr">${esc(user.email || '—')}</small><small>${esc(roleLabel(user.role))} · ${user.disabled ? 'موقوف' : 'نشط'}</small><small class="admin-wallet-uid" dir="ltr">${esc(user.uid)}</small></div><div class="admin-wallet-user-side"><span class="admin-wallet-current"><strong>${formatWalletBalance(user.balance)}</strong><small>عملة</small></span><button type="button" class="admin-small-button ${selected ? 'selected' : ''}" data-admin-action="select-wallet-user" data-uid="${esc(user.uid)}">${selected ? 'محدد' : 'اختيار'}</button></div></article>`;
  }).join('')}</div>`;
}

function renderWalletAdjustForm(user) {
  return `<section class="admin-wallet-editor"><div class="admin-wallet-selected"><div><h3>تعديل رصيد ${esc(user.displayName || 'المستخدم')}</h3><small dir="ltr">${esc(user.email || user.uid)}</small></div><div class="admin-wallet-balance"><strong>${formatWalletBalance(user.balance)}</strong><small>الرصيد الحالي</small></div></div><form class="admin-form" data-admin-form="wallet-adjust" data-target-uid="${esc(user.uid)}"><input type="hidden" name="requestId" value="${esc(user.requestId || '')}"><div class="admin-form-row"><label>نوع التعديل<select name="action"><option value="add">إضافة عملات</option><option value="deduct">خصم عملات</option></select></label><label>عدد العملات<input name="amount" type="number" min="1" max="1000000000" step="1" inputmode="numeric" required placeholder="مثال: 100"></label></div><label>سبب التعديل<textarea name="reason" maxlength="250" required placeholder="اكتب سببًا مختصرًا ليظهر في سجل العمليات"></textarea></label><button class="admin-primary" type="submit">تأكيد تعديل الرصيد</button></form><p class="admin-note">سيُسجّل التعديل في دفتر معاملات المحفظة وسجل العمليات الإدارية.</p></section>`;
}

function renderWalletPanel(users, canLoadMore, query) {
  const term = String(query || '').trim();
  const results = term.length < 1
    ? '<div class="admin-empty">اكتب اسمًا أو جزءًا منه للبحث بالاسم أو البريد أو UID.</div>'
    : renderWalletRows(users);
  const selected = term.length >= 1 && ui.walletSelectedUser
    ? renderWalletAdjustForm(ui.walletSelectedUser)
    : '';
  return `<section class="admin-section admin-wallet-section"><div class="admin-section-heading"><div><h2>بنك العملات</h2><p>ابحث عن أي مستخدم، ثم أضف العملات إلى رصيده أو اخصمها منه مع تسجيل السبب.</p></div></div><label class="admin-search admin-wallet-search"><span>اسم المستخدم أو البريد أو UID</span><input type="search" data-admin-search value="${esc(query)}" aria-label="بحث عن مستخدم في بنك العملات" placeholder="اكتب اسم المستخدم…" autocomplete="off"></label><p class="admin-note">تُنفّذ التعديلات عبر RPC محمي بصلاحية مدير أو مالك، ويُسجّل الرصيد قبل العملية وبعدها.</p>${results}${canLoadMore && term.length >= 1 ? '<button type="button" class="admin-more-button" data-admin-action="load-more-wallet-users">عرض نتائج إضافية</button>' : ''}${selected}</section>`;
}

function walletAdjustmentError(error) {
  const message = String(error?.message || '');
  const known = {
    insufficient_wallet_balance: 'رصيد المستخدم لا يكفي لإتمام هذا الخصم.',
    wallet_balance_limit: 'سيؤدي التعديل إلى تجاوز الحد الأعلى لرصيد المحفظة.',
    invalid_wallet_adjustment: 'تحقق من نوع التعديل والمبلغ والسبب، ثم حاول مجددًا.',
    wallet_request_conflict: 'تعارض معرّف العملية مع تعديل سابق؛ حدّث الصفحة قبل المحاولة مجددًا.',
    profile_not_found: 'لم يعد حساب المستخدم موجودًا.',
    invalid_text_representation: 'معرّف العملية غير صالح؛ أعد تحديد المستخدم وحاول مرة أخرى.'
  };
  if (known[message]) return known[message];
  if (error?.code === '42501') return 'لا تملك الصلاحية اللازمة لتعديل رصيد العملات.';
  if (error?.code === '23514') return 'تعذر تعديل الرصيد بسبب قيود المحفظة.';
  return message || 'تعذر تعديل رصيد المستخدم.';
}

function safeDate(value) {
  if (!value) return '—';
  if (typeof value.toDate === 'function') return value.toDate().toLocaleString('ar');
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? '—' : parsed.toLocaleString('ar');
}

function recordTitle(record) {
  return record.title || record.action || record.displayName || record.name || record.reason || record.text || record.id || 'عنصر';
}

function renderRecords(section, records) {
  if (!records.length) return `<div class="admin-empty">لا توجد بيانات في قسم ${esc(section)} بعد.</div>`;
  ui.records = new Map(records.map(record => [`${section}:${record.id}`, record]));
  return `<div class="admin-record-list">${records.map(record => {
    const status = record.status || (record.visibility === 'private' ? 'private' : '');
    const id = esc(record.id);
    const title = esc(recordTitle(record));
    const description = esc(section === 'admin_logs'
      ? `${record.actorRole || ''} · ${record.actorUid || ''} · ${record.resourceType || ''}/${record.resourceId || ''} · ${JSON.stringify(record.details || {})}`
      : record.description || record.summary || record.content || record.text || record.answer || record.handle || '');
    const created = safeDate(record.createdAt || record.updatedAt);
    let actions = '';
    if (section === 'reports') {
      actions = `<button type="button" class="admin-small-button" data-admin-action="resolve-report" data-id="${id}" data-status="reviewed">تمت المراجعة</button><button type="button" class="admin-small-button danger" data-admin-action="resolve-report" data-id="${id}" data-status="actioned">اتخاذ إجراء</button><button type="button" class="admin-small-button" data-admin-action="resolve-report" data-id="${id}" data-status="dismissed">استبعاد</button>`;
    } else if (section === 'posts' || section === 'comments') {
      const nextAction = status === 'hidden' ? 'restore' : 'hide';
      actions = `<button type="button" class="admin-small-button ${nextAction === 'hide' ? 'danger' : ''}" data-admin-action="moderate-content" data-id="${id}" data-collection="${section}" data-moderation="${nextAction}">${nextAction === 'hide' ? 'إخفاء' : 'إعادة إظهار'}</button>${ui.role !== 'moderator' && status !== 'archived' ? `<button type="button" class="admin-small-button danger" data-admin-action="moderate-content" data-id="${id}" data-collection="${section}" data-moderation="archive">أرشفة</button>` : ''}`;
    } else if (isAdminSection(section)) {
      actions = `<button type="button" class="admin-small-button" data-admin-action="edit-record" data-id="${id}" data-collection="${section}">تعديل</button>`;
    }
    return `<article class="admin-record"><div class="admin-record-main"><div class="admin-record-title"><strong>${title}</strong>${status ? `<span class="admin-status status-${esc(status)}">${esc(statusLabel(status))}</span>` : ''}</div><p>${description || '<span class="admin-muted">لا يوجد وصف</span>'}</p><small dir="ltr">${id}</small><time>${esc(created)}</time></div><div class="admin-record-actions">${actions}</div></article>`;
  }).join('')}</div>`;
}

function renderContentForm(section, editing = null) {
  const record = editing || {};
  const textArea = (name, label, value, maxLength = 20000) => `<label>${label}<textarea name="${name}" maxlength="${maxLength}">${esc(value || '')}</textarea></label>`;
  const input = (name, label, value, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${extra}></label>`;
  const description = textArea('description', 'الوصف', record.description || record.summary, 4000);
  let fields = '';
  if (section === 'anime' || section === 'manga') {
    fields = `${textArea('summary','الملخص',record.summary || record.description,4000)}<div class="admin-form-row">${input('year','السنة',record.year,'number','min="1900" max="2200"')}${section === 'anime' ? input('seasonId','معرّف الموسم',record.seasonId,'text','maxlength="150"') : ''}${input('rating','التقييم من 10',record.rating,'number','min="0" max="10" step="0.1"')}</div>${section === 'anime' ? '<label>حالة العرض<select name="airingStatus"><option value="ongoing">مستمر</option><option value="upcoming">قادم</option><option value="finished">مكتمل</option></select></label>' : input('publicationStatus','حالة النشر',record.publicationStatus)}<label>التصنيفات (افصل بينها بفاصلة)<input name="genres" maxlength="2000" value="${esc(Array.isArray(record.genres) ? record.genres.join(', ') : '')}"></label>`;
  } else if (section === 'seasons') {
    fields = `${description}<div class="admin-form-row">${input('year','السنة',record.year,'number','min="1900" max="2200"')}${input('period','الفترة',record.period)}</div><div class="admin-form-row">${input('startDate','تاريخ البداية',record.startDate,'date')}${input('endDate','تاريخ النهاية',record.endDate,'date')}</div>`;
  } else if (section === 'news') {
    fields = `${textArea('summary','ملخص الخبر',record.summary,4000)}${textArea('content','نص المقال',record.content || record.description,20000)}${input('category','التصنيف',record.category)}${input('publishedAt','تاريخ النشر',record.publishedAt,'datetime-local')}`;
  } else if (section === 'events') {
    fields = `${description}<div class="admin-form-row">${input('startsAt','تبدأ في',record.startsAt,'datetime-local')}${input('endsAt','تنتهي في',record.endsAt,'datetime-local')}</div>${input('location','الموقع أو رابط المشاركة',record.location)}`;
  } else if (section === 'groups') {
    fields = `${description}<label>الخصوصية<select name="privacy"><option value="public" ${record.privacy !== 'private' ? 'selected' : ''}>عامة</option><option value="private" ${record.privacy === 'private' ? 'selected' : ''}>خاصة</option></select></label><label class="admin-checkbox"><input name="staffOnly" type="checkbox" ${record.staffOnly ? 'checked' : ''}> للمشرفين فقط</label>`;
  } else if (section === 'characters') {
    fields = `${description}${input('animeTitle','العمل المرتبط',record.animeTitle)}${input('role','الدور أو الصفة',record.role)}${input('voiceActor','مؤدي الصوت',record.voiceActor)}`;
  } else if (section === 'companies') {
    fields = `${description}${input('country','الدولة',record.country)}${input('website','الموقع الرسمي',record.website,'url')}${input('contact','بيانات التواصل',record.contact)}`;
  } else if (section === 'people') {
    fields = `${textArea('bio','نبذة',record.bio || record.description,4000)}${input('handle','الحساب أو الاسم المختصر',record.handle)}${input('category','التصنيف',record.category)}`;
  } else if (section === 'quotes') {
    fields = `${textArea('text','نص الاقتباس',record.text,2000)}${input('author','القائل',record.author)}${input('source','المصدر أو العمل',record.source)}${input('category','التصنيف',record.category)}`;
  } else if (['promotions','home_banners'].includes(section)) {
    fields = `${description}${input('targetUrl','رابط الانتقال (اختياري)',record.targetUrl,'url')}${input('position','ترتيب العرض',record.position,'number','min="0" max="1000000"')}${section === 'promotions' ? `<div class="admin-form-row">${input('startsAt','تبدأ في',record.startsAt,'datetime-local')}${input('endsAt','تنتهي في',record.endsAt,'datetime-local')}</div>` : ''}`;
  } else if (section === 'stories') {
    fields = `${description}${input('authorName','اسم صاحب القصة',record.authorName)}${input('targetUrl','رابط القصة أو الملف',record.targetUrl,'url')}${input('endsAt','تنتهي في',record.endsAt,'datetime-local')}`;
  } else if (section === 'staff') {
    fields = `${description}${input('role','المسمى الوظيفي',record.role)}${input('handle','الحساب',record.handle)}${input('contact','وسيلة التواصل',record.contact)}`;
  } else if (section === 'support_faqs') {
    fields = `${textArea('answer','الإجابة',record.answer || record.description,6000)}${input('category','التصنيف',record.category)}${input('order','ترتيب الظهور',record.order,'number','min="0" max="1000000"')}`;
  } else if (section === 'store_items') {
    fields = `${description}<div class="admin-form-row">${input('cost','التكلفة بالعملات',record.cost,'number','min="0" max="1000000"')}${input('icon','اسم الأيقونة',record.icon)}</div>`;
  }
  const statusOptions = ['draft','published','archived'].map(status => `<option value="${status}" ${record.status === status || (!record.status && status === 'published') ? 'selected' : ''}>${status === 'draft' ? 'مسودة' : status === 'archived' ? 'مؤرشف' : 'منشور'}</option>`).join('');
  return `<section class="admin-content-manager"><div class="admin-section-heading"><div><h2>${record.id ? 'تعديل عنصر' : `إضافة إلى ${esc(section)}`}</h2><p>تُرفع الصور إلى Supabase Storage، وتُحفظ البيانات المنشورة في Postgres وتظهر في القسم المقابل.</p></div></div><form class="admin-form admin-content-form" data-admin-form="catalog" data-collection="${esc(section)}"><label>المعرّف (اختياري)<input name="id" maxlength="150" value="${esc(record.id || '')}" placeholder="يُنشأ تلقائيًا عند تركه فارغًا"></label><label>العنوان / السؤال<input name="title" maxlength="160" value="${esc(record.title || '')}" required></label>${fields}<label>الحالة<select name="status">${statusOptions}</select></label><label>صورة الغلاف<input name="media" type="file" accept="image/*"><small>اختياري — الحد الأقصى 10 ميغابايت.</small></label>${record.imageUrl ? `<p class="admin-media-current">الوسيط الحالي: <a href="${esc(record.imageUrl)}" target="_blank" rel="noopener">معاينة</a></p>` : ''}<button class="admin-primary" type="submit">${record.id ? 'حفظ التغييرات' : 'إضافة عنصر'}</button></form></section>`;
}

function renderSettings(config = {}) {
  const announcement = typeof config.announcement === 'string' ? config.announcement : '';
  const announcementUrl = typeof config.announcementUrl === 'string' ? config.announcementUrl : '';
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>واجهة التطبيق</h2><p>مالك المشروع فقط. يظهر الإعلان المنشور أعلى الصفحة الرئيسية، وتبقى روابطه مقيدة بـHTTPS.</p></div></div><form class="admin-form" data-admin-form="app-config"><label>الإعلان العام<textarea name="announcement" maxlength="500" placeholder="اتركه فارغًا لإخفاء الإعلان">${esc(announcement)}</textarea></label><label>رابط الإعلان (اختياري)<input name="announcementUrl" type="url" maxlength="2048" value="${esc(announcementUrl)}" placeholder="https://…"></label><button class="admin-primary" type="submit">حفظ إعدادات الواجهة</button></form><p class="admin-note">لا يحذف الحفظ أي إعدادات أخرى. لإدارة صفحات المحتوى، استخدم تبويبات المحتوى في لوحة الإدارة.</p></section><section class="admin-section"><div class="admin-section-heading"><div><h2>إعداد متقدم</h2><p>اكتب مفتاحًا وقيمة JSON لتخزين إعداد إضافي؛ لا تحفظ أسرارًا أو بيانات اعتماد.</p></div></div><form class="admin-form" data-admin-form="setting"><label>مفتاح الإعداد<input name="key" maxlength="100" required placeholder="مثال: featureFlag"></label><label>القيمة بصيغة JSON<textarea name="value" maxlength="20000" required placeholder="مثال: true أو {\"enabled\":true}"></textarea></label><button class="admin-primary" type="submit">حفظ الإعداد</button></form></section>`;
}
function renderNotificationForm() {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إشعار داخل التطبيق</h2><p>يُحفظ في صندوق الإشعارات ويرسل تحديثًا فوريًا للمستخدمين المتصلين.</p></div></div><form class="admin-form" data-admin-form="notification"><label>العنوان<input name="title" maxlength="120" required></label><label>النص<textarea name="body" maxlength="1500" required></textarea></label><label>الجمهور<select name="audience"><option value="all">الجميع</option><option value="members">الأعضاء</option><option value="moderators">المشرفون</option><option value="admins">المديرون والمالك</option></select></label><button class="admin-primary" type="submit">إرسال الإشعار</button></form></section>`;
}

async function loadSection(options = {}) {
  const pane = currentPane();
  if (!pane) return;
  const requestId=++ui.requestId;
  const section=currentTab();
  const search=ui.search;
  const focusedSearch = pane.contains(document.activeElement) && document.activeElement?.matches?.('[data-admin-search]');
  const searchCursor = focusedSearch ? document.activeElement.selectionStart : null;
  const isCurrent=()=>ui.requestId===requestId&&currentPane()===pane;
  ui.loading = true;
  pane.innerHTML = '<div class="admin-loading">جار جلب البيانات الآمنة…</div>';
  try {
    if (section === 'overview') {
      const summary = await callBackend('getAdminOverview');
      if(!isCurrent())return;
      pane.innerHTML = renderOverview(summary) + (['admin','owner'].includes(ui.role) ? renderNotificationForm() : '');
    } else if (section === 'users' || section === 'roles') {
      const appendUsers = Boolean(options.appendUsers && ui.userPageToken);
      const pageToken = appendUsers ? ui.userPageToken : undefined;
      if (!appendUsers) ui.userRows = [];
      const result = await callBackend('listAdminUsers', { search, pageSize: 100, ...(pageToken ? { pageToken } : {}) });
      if(!isCurrent())return;
      ui.userRows = appendUsers ? [...ui.userRows, ...result.users] : result.users;
      ui.userPageToken = result.nextPageToken || null;
      const loadMoreButton = ui.userPageToken ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : '';
      pane.innerHTML = section === 'roles' ? renderRolePanel(ui.userRows, Boolean(ui.userPageToken)) : `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة المستخدمين</h2><p>الإيقاف لا يحذف الحساب أو بياناته.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث عن مستخدم" placeholder="الاسم أو البريد أو UID"></label></div>${renderUserRows(ui.userRows)}${loadMoreButton}</section>`;
    } else if (section === 'wallet') {
      const appendWalletUsers = Boolean(options.appendWalletUsers && ui.walletPageToken);
      const pageToken = appendWalletUsers ? ui.walletPageToken : undefined;
      if (!appendWalletUsers) ui.walletRows = [];
      if (search.trim().length < 1) {
        ui.walletPageToken = null;
        ui.walletRows = [];
        ui.walletSelectedUser = null;
        pane.innerHTML = renderWalletPanel(ui.walletRows, false, search);
      } else {
        const result = await callBackend('searchWalletUsers', {
          search, pageSize: 25, ...(pageToken ? { pageToken } : {})
        });
        if (!isCurrent()) return;
        if (!Array.isArray(result?.users)) throw new Error('استجابة البحث عن المحافظ غير صالحة.');
        ui.walletRows = appendWalletUsers ? [...ui.walletRows, ...result.users] : result.users;
        ui.walletPageToken = result.nextPageToken || null;
        if (ui.walletSelectedUser) {
          const selectedUser = ui.walletRows.find(user => user.uid === ui.walletSelectedUser.uid);
          ui.walletSelectedUser = selectedUser
            ? { ...selectedUser, requestId: ui.walletSelectedUser.requestId || crypto.randomUUID() }
            : null;
        }
        pane.innerHTML = renderWalletPanel(ui.walletRows, Boolean(ui.walletPageToken), search);
      }
    } else if (section === 'settings') {
      const records = await readCollection('system_settings');
      if(!isCurrent())return;
      const appConfig = records.find(item => item.id === 'app_config')?.value || {};
      pane.innerHTML = `${renderSettings(appConfig)}${renderRecords('system_settings', records.filter(item => !['project_owner', 'app_config'].includes(item.id)))}`;
    } else if (section === 'logs') {
      const records = await readCollection('admin_logs');
      if(!isCurrent())return;
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>سجل العمليات الإدارية</h2><p>يُكتب السجل من database RPCs فقط.</p></div></div>${renderRecords('admin_logs', records)}</section>`;
    } else if (section === 'reports') {
      const records = await readCollection('reports');
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>مراجعة البلاغات</h2><p>لا يُحذف البلاغ؛ تُحفظ نتيجة مراجعته.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في البلاغات"></label></div>${renderRecords(section, filtered)}</section>`;
    } else if (section === 'posts' || section === 'comments') {
      const records = await readCollection(section);
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة ${section === 'posts' ? 'المنشورات' : 'التعليقات'}</h2><p>الإخفاء والأرشفة لا تمسح السجل الأصلي.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في المحتوى"></label></div>${renderRecords(section, filtered)}</section>`;
    } else if (isAdminSection(section)) {
      const records = await readCollection(section);
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `${renderContentForm(section)}<section class="admin-section"><div class="admin-section-heading"><div><h2>المحتوى المسجل</h2><p>تُحفظ التغييرات في Supabase Postgres.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في المحتوى"></label></div>${renderRecords(section, filtered)}</section>`;
    } else {
      pane.innerHTML = '<div class="admin-empty">القسم المطلوب غير متاح لهذه الرتبة.</div>';
    }
  } catch (error) {
    if(isCurrent())pane.innerHTML = `<section class="admin-error"><strong>تعذر تحميل بيانات لوحة الإدارة</strong><p>${esc(error.message || 'تحقق من نشر database RPCs وقواعد Postgres.')}</p><small>لا تستخدم الواجهة وحدها لمنح الصلاحيات؛ كل العمليات الحساسة محمية في الخادم.</small></section>`;
  } finally {
    if(ui.requestId===requestId) {
      ui.loading=false;
      if (focusedSearch) {
        const nextSearch = pane.querySelector('[data-admin-search]');
        if (nextSearch) {
          nextSearch.focus();
          if (searchCursor != null) { try { nextSearch.setSelectionRange(searchCursor, searchCursor); } catch { /* Search type may not support selection. */ } }
        }
      }
    }
  }
}

function filterRecords(records, queryText) {
  const term = String(queryText || '').trim().toLocaleLowerCase();
  if (!term) return records;
  return records.filter(record => `${record.id} ${recordTitle(record)} ${record.email || ''} ${record.status || ''} ${record.ownerUid || ''}`.toLocaleLowerCase().includes(term));
}

async function handleAdminClick(button) {
  const action = button.dataset.adminAction;
  if (action === 'refresh') {
    ui.search = '';
    ui.userPageToken = null;
    ui.userRows = [];
    ui.walletPageToken = null;
    ui.walletRows = [];
    ui.walletSelectedUser = null;
    await loadSection();
    return;
  }
  if (action === 'load-more-users') {
    if (!ui.userPageToken) return;
    button.disabled = true;
    await loadSection({ appendUsers: true });
    return;
  }
  if (action === 'load-more-wallet-users') {
    if (!ui.walletPageToken) return;
    button.disabled = true;
    await loadSection({ appendWalletUsers: true });
    return;
  }
  if (button.dataset.adminTab) {
    if (!accessible(button.dataset.adminTab)) return setFeedback('لا تملك صلاحية فتح هذا القسم.', true);
    ui.tab = button.dataset.adminTab;
    ui.search = '';
    ui.userPageToken = null;
    ui.userRows = [];
    ui.walletPageToken = null;
    ui.walletRows = [];
    ui.walletSelectedUser = null;
    document.querySelectorAll('[data-admin-tab]').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.adminTab === ui.tab);
      tab.setAttribute('aria-current', tab.dataset.adminTab === ui.tab ? 'page' : 'false');
    });
    await loadSection();
    return;
  }
  if (action === 'select-wallet-user') {
    if (!accessible('wallet')) return setFeedback('لا تملك صلاحية تعديل أرصدة العملات.', true);
    const user = ui.walletRows.find(item => item.uid === button.dataset.uid);
    if (!user) return setFeedback('تعذر تحديد حساب المستخدم.', true);
    ui.walletSelectedUser = { ...user, requestId: crypto.randomUUID() };
    const pane = currentPane();
    if (pane) pane.innerHTML = renderWalletPanel(ui.walletRows, Boolean(ui.walletPageToken), ui.search);
    setFeedback(`تم تحديد ${user.displayName || 'المستخدم'} لتعديل رصيده.`);
    return;
  }
  if (action === 'select-role-user') {
    if (!accessible('roles')) return setFeedback('لا تملك صلاحية تعديل الرتب.', true);
    const field = currentPane()?.querySelector('[data-admin-form="set-role"] input[name="uid"]');
    if (!field || !button.dataset.uid) return setFeedback('تعذر تحديد حساب المستخدم.', true);
    field.value = button.dataset.uid;
    field.focus();
    setFeedback('تم تحديد المستخدم؛ اختر الرتبة المطلوبة ثم احفظ.');
    return;
  }
  if (action === 'toggle-user') {
    const disabled = button.dataset.disabled === 'true';
    if (!window.confirm(disabled ? 'تفعيل هذا الحساب؟' : 'إيقاف الحساب مؤقتًا؟ لن تُحذف بياناته.')) return;
    try {
      await callBackend('setUserDisabled', { uid: button.dataset.uid, disabled });
      setFeedback(disabled ? 'تم تفعيل الحساب.' : 'تم إيقاف الحساب مع الاحتفاظ ببياناته.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث الحساب.', true); }
  } else if (action === 'resolve-report') {
    const status = button.dataset.status;
    const resolution = window.prompt('اكتب ملاحظة مختصرة في سجل البلاغ (اختياري):') || '';
    try {
      await callBackend('resolveReport', { id: button.dataset.id, status, resolution });
      setFeedback('تم حفظ نتيجة مراجعة البلاغ.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث البلاغ.', true); }
  } else if (action === 'moderate-content') {
    const nextAction = button.dataset.moderation;
    const promptText = nextAction === 'hide' ? 'إخفاء هذا المحتوى عن العرض العام؟' : nextAction === 'archive' ? 'أرشفة هذا المحتوى؟ سيبقى محفوظًا في Postgres.' : 'إعادة إظهار هذا المحتوى؟';
    if (!window.confirm(promptText)) return;
    try {
      await callBackend('moderateContent', { collection: button.dataset.collection, id: button.dataset.id, action: nextAction });
      setFeedback('تم تطبيق الإجراء وتسجيله.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تعديل المحتوى.', true); }
  } else if (action === 'edit-record') {
    const record = ui.records.get(`${button.dataset.collection}:${button.dataset.id}`);
    if (!record) return setFeedback('تعذر تحميل العنصر المحدد.', true);
    const pane = currentPane();
    const form = pane?.querySelector('[data-admin-form="catalog"]');
    if (!form) return;
    for (const field of ['id', 'title', 'summary', 'description', 'content', 'text', 'answer', 'year', 'seasonId', 'rating', 'genres', 'period', 'startDate', 'endDate', 'publishedAt', 'startsAt', 'endsAt', 'location', 'status', 'airingStatus', 'privacy', 'staffOnly', 'publicationStatus', 'category', 'role', 'author', 'source', 'handle', 'bio', 'country', 'animeTitle', 'voiceActor', 'authorName', 'position', 'website', 'targetUrl', 'contact', 'cost', 'order', 'icon']) {
      const input = form.elements.namedItem(field);
      if (!input) continue;
      if (field === 'staffOnly') input.checked = Boolean(record.staffOnly);
      else if (field === 'genres') input.value = Array.isArray(record.genres) ? record.genres.join(', ') : '';
      else {
        let value = record[field] ?? '';
        if (['publishedAt', 'startsAt', 'endsAt'].includes(field) && value && typeof value.toDate === 'function') value = value.toDate().toISOString().slice(0, 16);
        if (['publishedAt', 'startsAt', 'endsAt'].includes(field) && typeof value === 'string' && value.includes('Z')) value = value.slice(0, 16);
        input.value = value;
      }
    }
    const idField = form.elements.namedItem('id');
    if (idField) idField.readOnly = true;
    const heading = form.closest('.admin-content-manager')?.querySelector('h2');
    if (heading) heading.textContent = 'تعديل عنصر';
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.textContent = 'حفظ التغييرات';
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFeedback(`تم تحديد العنصر ${recordTitle(record)} للتعديل.`);
  }
}

async function handleAdminSubmit(form) {
  const data = new FormData(form);
  const action = form.dataset.adminForm;
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) { submitButton.disabled = true; submitButton.setAttribute('aria-busy', 'true'); }
  try {
    if (action === 'wallet-adjust') {
      if (!accessible('wallet')) throw new Error('لا تملك صلاحية تعديل أرصدة العملات.');
      const uid = String(form.dataset.targetUid || '').trim();
      const selected = ui.walletSelectedUser;
      if (!selected || selected.uid !== uid) throw new Error('أعد تحديد المستخدم قبل تعديل رصيده.');
      const adjustment = String(data.get('action') || '');
      const rawAmount = String(data.get('amount') || '').trim();
      if (!['add','deduct'].includes(adjustment) || !/^\d+$/.test(rawAmount)) throw new Error('تحقق من نوع العملية وعدد العملات.');
      const amount = Number(rawAmount);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000) throw new Error('يجب أن يكون عدد العملات بين 1 و1,000,000,000.');
      const currentBalance = Number(selected.balance);
      if (!Number.isSafeInteger(currentBalance) || currentBalance < 0) throw new Error('الرصيد الحالي غير صالح؛ حدّث قائمة المستخدمين.');
      if (adjustment === 'deduct' && amount > currentBalance) throw new Error('لا يمكن خصم أكثر من الرصيد الحالي.');
      if (adjustment === 'add' && currentBalance + amount > 1000000000) throw new Error('سيؤدي هذا الإيداع إلى تجاوز الحد الأعلى للرصيد.');
      const reason = String(data.get('reason') || '').trim();
      if (!reason || reason.length > 250) throw new Error('اكتب سببًا من 1 إلى 250 حرفًا.');
      const requestId = String(data.get('requestId') || selected.requestId || '').trim();
      if (!requestId) throw new Error('تعذر إنشاء معرّف آمن للعملية؛ أعد تحديد المستخدم.');
      const delta = adjustment === 'add' ? amount : -amount;
      const expectedBalance = currentBalance + delta;
      const actionLabel = adjustment === 'add' ? 'إضافة' : 'خصم';
      if (!window.confirm(`${actionLabel} ${formatWalletBalance(amount)} عملة إلى ${selected.displayName || 'المستخدم'}؟ الرصيد الحالي: ${formatWalletBalance(currentBalance)} · الرصيد بعد العملية: ${formatWalletBalance(expectedBalance)} · السبب: ${reason}`)) return;
      const result = await callBackend('adjustWallet', { uid, action: adjustment, amount, reason, requestId });
      if (result?.uid !== uid || !Number.isSafeInteger(result.balance) || result.balance < 0 || result.balance > 1000000000) {
        throw new Error('استجابة تعديل رصيد المحفظة غير صالحة؛ أعد تحميل البيانات للتحقق.');
      }
      ui.walletSelectedUser = { ...selected, balance: result.balance, requestId: crypto.randomUUID() };
      ui.walletRows = ui.walletRows.map(user => user.uid === uid ? { ...user, balance: result.balance } : user);
      setFeedback(result.duplicate
        ? `تم التحقق من العملية المسجلة سابقًا؛ الرصيد الحالي ${formatWalletBalance(result.balance)} عملة.`
        : `تم ${actionLabel} ${formatWalletBalance(amount)} عملة بنجاح؛ الرصيد الحالي ${formatWalletBalance(result.balance)} عملة.`);
      await loadSection();
    } else if (action === 'set-role') {
      await callBackend('setUserRole', { uid: String(data.get('uid') || '').trim(), role: data.get('role') });
      setFeedback('تم تحديث الرتبة؛ سيُحدّث المستخدم رمز الدخول عند تسجيله أو تحديث الجلسة.');
      await loadSection();
    } else if (action === 'transfer-owner') {
      const uid = String(data.get('uid') || '').trim();
      if (!window.confirm('نقل ملكية المشروع نهائيًا إلى UID المحدد؟ ستصبح رتبتك مديرًا.')) return;
      await callBackend('transferProjectOwner', { uid });
      setFeedback('تم نقل الملكية؛ ستُحدّث الجلسة الآن.');
      await auth.currentUser?.getIdToken(true);
      window.location.reload();
    } else if (action === 'catalog') {
      const collectionName = form.dataset.collection;
      const id = String(data.get('id') || '').trim();
      const value = name => String(data.get(name) || '').trim();
      const itemData = { title: value('title'), status: data.get('status') || 'published' };
      const textFields = ['summary','description','content','text','answer','period','startDate','endDate','publishedAt','startsAt','endsAt','location','seasonId','category','role','author','source','handle','bio','country','animeTitle','voiceActor','authorName','position','website','targetUrl','contact','publicationStatus','icon'];
      for (const field of textFields) if (data.has(field)) itemData[field] = value(field);
      for (const field of ['year','rating','cost','order']) if (value(field) !== '') itemData[field] = Number(value(field));
      if (data.has('genres')) itemData.genres = value('genres').split(',').map(item => item.trim()).filter(Boolean);
      const putText = (name, target = name) => { if (data.has(name)) itemData[target] = value(name); };
      const putNumber = (name, target = name) => { if (value(name) !== '') itemData[target] = Number(value(name)); };
      if (collectionName === 'anime') {
        putText('summary'); putNumber('year'); putText('seasonId'); putNumber('rating'); putText('airingStatus');
      } else if (collectionName === 'seasons') {
        putText('description'); putNumber('year'); putText('period'); putText('startDate'); putText('endDate');
      } else if (collectionName === 'news') {
        putText('summary'); putText('content'); putText('publishedAt');
      } else if (collectionName === 'events') {
        putText('description'); putText('startsAt'); putText('endsAt'); putText('location');
      } else if (collectionName === 'groups') {
        putText('description'); itemData.privacy = data.get('privacy') || 'public'; itemData.staffOnly = data.get('staffOnly') === 'on';
      }
      const file = data.get('media');
      if (file instanceof File && file.size) {
        if (file.size > 10 * 1024 * 1024) throw new Error('حجم الصورة يتجاوز 10 ميغابايت.');
        if (!file.type.startsWith('image/')) throw new Error('اختر صورة صالحة.');
        const recordId = id || crypto.randomUUID();
        if (!/^[A-Za-z0-9_-]{1,150}$/.test(recordId)) throw new Error('معرّف العنصر غير صالح قبل رفع الصورة.');
        const fileName = String(file.name || 'media').replace(/[^A-Za-z0-9_.-]/g, '_').slice(-120) || 'media';
        const path = `admin-assets/${collectionName}/${recordId}/${crypto.randomUUID()}-${fileName}`;
        const { data: uploaded, error: uploadError } = await supabase.storage.from('anmessa-files').upload(path, file, {
          contentType: file.type,
          cacheControl: '3600',
          upsert: false
        });
        if (uploadError) throw uploadError;
        itemData.imageUrl = `supabase-storage://anmessa-files/${uploaded.path}`;
        if (!id) itemData.__createdId = recordId;
      }
      const result = await callBackend('upsertCatalogItem', { collection: collectionName, id: id || itemData.__createdId || undefined, data: Object.fromEntries(Object.entries(itemData).filter(([key]) => key !== '__createdId')) });
      form.reset();
      setFeedback(result.created ? 'تمت إضافة العنصر إلى Postgres.' : 'تم حفظ التعديلات.');
      await loadSection();
    } else if (action === 'app-config') {
      await callBackend('updateSystemSetting', {
        key: 'app_config',
        value: {
          announcement: String(data.get('announcement') || '').trim(),
          announcementUrl: String(data.get('announcementUrl') || '').trim()
        }
      });
      setFeedback('تم حفظ إعدادات الواجهة؛ ستظهر في الصفحة الرئيسية عند تحديثها.');
      await loadSection();
    } else if (action === 'setting') {
      let value;
      try { value = JSON.parse(String(data.get('value') || '')); }
      catch { throw new Error('القيمة ليست بصيغة JSON صحيحة.'); }
      await callBackend('updateSystemSetting', { key: String(data.get('key') || '').trim(), value });
      form.reset();
      setFeedback('تم حفظ الإعداد وتسجيل العملية.');
      await loadSection();
    } else if (action === 'notification') {
      const result = await callBackend('sendAdminNotification', {
        title: String(data.get('title') || '').trim(),
        body: String(data.get('body') || '').trim(),
        audience: data.get('audience') || 'all'
      });
      form.reset();
      setFeedback(`نُشر الإشعار إلى ${result.sent} حساب.`);
    }
  } catch (error) {
    setFeedback(action === 'wallet-adjust' ? walletAdjustmentError(error) : error.message || 'تعذر تنفيذ العملية.', true);
  } finally {
    if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', event => {
    const root = document.getElementById('admin-root');
    const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
    const button = target?.closest?.('[data-admin-action],[data-admin-tab]');
    if (!root || !button || !root.contains(button)) return;
    event.preventDefault();
    event.stopPropagation();
    void handleAdminClick(button);
  });
  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form?.dataset?.adminForm || !form.closest('#admin-root')) return;
    event.preventDefault();
    void handleAdminSubmit(form);
  });
  document.addEventListener('input', event => {
    const input = event.target;
    if (!input?.dataset?.adminSearch || !input.closest('#admin-root')) return;
    if (ui.tab === 'wallet') {
      ui.walletPageToken = null;
      ui.walletRows = [];
      ui.walletSelectedUser = null;
    }
    ui.search = input.value;
    clearTimeout(ui.searchTimer);
    ui.searchTimer = setTimeout(() => { void loadSection(); }, 250);
  });
}
