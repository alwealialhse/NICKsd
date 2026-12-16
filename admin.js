import {
  collection,
  getDocs,
  limit,
  query
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, callFirebaseFunction, db, storage } from './firebase.js';

const TABS = [
  { id: 'overview', label: 'الرئيسية', roles: ['moderator', 'admin', 'owner'] },
  { id: 'users', label: 'المستخدمون', roles: ['admin', 'owner'] },
  { id: 'roles', label: 'الرتب', roles: ['admin', 'owner'] },
  { id: 'posts', label: 'المنشورات', roles: ['moderator', 'admin', 'owner'] },
  { id: 'comments', label: 'التعليقات', roles: ['moderator', 'admin', 'owner'] },
  { id: 'reports', label: 'البلاغات', roles: ['moderator', 'admin', 'owner'] },
  { id: 'anime', label: 'الأنمي', roles: ['admin', 'owner'] },
  { id: 'seasons', label: 'المواسم', roles: ['admin', 'owner'] },
  { id: 'news', label: 'الأخبار', roles: ['admin', 'owner'] },
  { id: 'events', label: 'الفعاليات', roles: ['admin', 'owner'] },
  { id: 'groups', label: 'المجموعات', roles: ['admin', 'owner'] },
  { id: 'logs', label: 'سجل العمليات', roles: ['owner'] },
  { id: 'settings', label: 'النظام', roles: ['owner'] }
];
const ui = { role: 'member', tab: 'overview', search: '', records: new Map(), mountedRoot: null, loading: false, requestId: 0, searchTimer: null, userPageToken: null, userRows: [] };
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const isAdminSection = section => ['anime', 'seasons', 'news', 'events', 'groups'].includes(section);

export function adminPageMarkup(role) {
  const tabs = TABS.filter(tab => tab.roles.includes(role));
  const activeTab = tabs.some(tab => tab.id === ui.tab) ? ui.tab : tabs[0]?.id || 'overview';
  ui.role = role;
  ui.tab = activeTab;
  if (!tabs.length) return `<div class="admin-page"><section class="admin-denied"><h1>لوحة الإدارة</h1><p>لا تملك رتبة إدارية للوصول إلى هذه الصفحة.</p><button data-action="profile-back">رجوع</button></section></div>`;
  return `<div class="admin-page" id="admin-root" data-role="${esc(role)}">
    <header class="admin-header"><button type="button" class="admin-back" data-action="profile-back" aria-label="رجوع">‹</button><div><small>ANIMEISTA · FIREBASE</small><h1>لوحة الإدارة</h1><p>الدور الحالي: <strong>${esc(roleLabel(role))}</strong></p></div><button type="button" class="admin-refresh" data-admin-action="refresh" aria-label="تحديث">↻</button></header>
    <nav class="admin-tabs" aria-label="أقسام لوحة الإدارة">${tabs.map(tab => `<button type="button" class="admin-tab ${tab.id === activeTab ? 'active' : ''}" data-admin-tab="${tab.id}" aria-current="${tab.id === activeTab ? 'page' : 'false'}">${tab.label}</button>`).join('')}</nav>
    <div class="admin-feedback" id="admin-feedback" role="status" aria-live="polite"></div>
    <main class="admin-pane" id="admin-pane" aria-live="polite"><div class="admin-loading">جار تحميل لوحة Firebase…</div></main>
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

export async function mountAdminPanel(role) {
  const root = document.getElementById('admin-root');
  if (!root || !['owner', 'admin', 'moderator'].includes(role)) return;
  ui.role = role;
  if (!accessible(ui.tab)) ui.tab = 'overview';
  ui.mountedRoot = root;
  await loadSection();
}

async function readCollection(name) {
  const result = await getDocs(query(collection(db, name), limit(100)));
  return result.docs.map(snapshot => ({ id: snapshot.id, ...snapshot.data() }));
}

function renderOverview(data) {
  const labels = { users: 'المستخدمون', posts: 'المنشورات', comments: 'التعليقات', reports: 'البلاغات', anime: 'الأنميات', seasons: 'المواسم', news: 'الأخبار', events: 'الفعاليات', groups: 'المجموعات' };
  const cards = Object.entries(data.counts || {}).map(([key, value]) => `<article class="admin-stat"><span>${esc(labels[key] || key)}</span><strong>${Number(value) || 0}</strong></article>`).join('');
  return `<section class="admin-overview"><div class="admin-intro"><span class="admin-shield">✓</span><div><strong>لوحة آمنة بصلاحيات Firebase</strong><small>كل التغييرات الحساسة تمر عبر Cloud Functions وتُسجّل.</small></div></div><div class="admin-stats-grid">${cards || '<p>لا توجد بيانات إحصائية بعد.</p>'}</div><p class="admin-note">الإحصاءات محسوبة من Cloud Firestore، وقد تظهر أصفارًا قبل نقل المحتوى إلى قاعدة البيانات.</p></section>`;
}

function renderUserRows(users) {
  if (!users.length) return '<div class="admin-empty">لا يوجد مستخدمون مطابقون.</div>';
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المستخدم</th><th>البريد</th><th>الرتبة</th><th>الحالة</th><th>UID</th><th>إجراء</th></tr></thead><tbody>${users.map(user => {
    const protectedAccount = user.role === 'owner' || user.uid === auth.currentUser?.uid || (ui.role === 'admin' && user.role === 'admin');
    const action = protectedAccount
      ? '<span class="admin-protected">محمي</span>'
      : `<button type="button" class="admin-small-button ${user.disabled ? '' : 'danger'}" data-admin-action="toggle-user" data-uid="${esc(user.uid)}" data-disabled="${!user.disabled}">${user.disabled ? 'تفعيل' : 'إيقاف'}</button>`;
    return `<tr><td>${esc(user.displayName || 'بدون اسم')}</td><td dir="ltr">${esc(user.email || '—')}</td><td>${esc(roleLabel(user.role))}</td><td>${user.disabled ? 'موقوف' : 'نشط'}</td><td class="admin-uid" dir="ltr">${esc(user.uid)}</td><td>${action}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderRolePanel(users, canLoadMore = false) {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة الرتب</h2><p>لا يمكن إنشاء مالك من هذه الواجهة؛ نقل الملكية مخصص للمالك الحالي.</p></div></div><form class="admin-form admin-role-form" data-admin-form="set-role"><label>UID المستخدم<input name="uid" maxlength="128" autocomplete="off" required placeholder="Firebase UID"></label><label>الرتبة المطلوبة<select name="role"><option value="guest">زائر</option><option value="member">عضو</option><option value="moderator">مشرف</option>${ui.role === 'owner' ? '<option value="admin">مدير</option>' : ''}</select></label><button class="admin-primary" type="submit">تحديث الرتبة</button></form>${ui.role === 'owner' ? `<form class="admin-form admin-transfer-form" data-admin-form="transfer-owner"><h3>نقل ملكية المشروع</h3><label>UID المالك الجديد<input name="uid" maxlength="128" autocomplete="off" required placeholder="UID لحساب موثّق"></label><button class="admin-danger-button" type="submit">نقل الملكية</button></form>` : ''}<h3 class="admin-list-title">المستخدمون والرتب</h3>${renderUserRows(users)}${canLoadMore ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : ''}</section>`;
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
      : record.description || record.summary || record.content || record.text || '');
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
  let fields = '';
  if (section === 'anime') {
    fields = `${textArea('summary','ملخص العمل',record.summary || record.description,4000)}<div class="admin-form-row"><label>السنة<input name="year" type="number" min="1900" max="2200" value="${esc(record.year || '')}"></label><label>معرّف الموسم<input name="seasonId" maxlength="150" value="${esc(record.seasonId || '')}"></label><label>التقييم من 10<input name="rating" type="number" min="0" max="10" step="0.1" value="${esc(record.rating ?? '')}"></label></div><label>حالة العرض<select name="airingStatus"><option value="ongoing" ${!record.airingStatus || record.airingStatus === 'ongoing' ? 'selected' : ''}>مستمر</option><option value="upcoming" ${record.airingStatus === 'upcoming' ? 'selected' : ''}>قادم</option><option value="finished" ${record.airingStatus === 'finished' ? 'selected' : ''}>مكتمل</option></select></label><label>التصنيفات (افصل بينها بفاصلة)<input name="genres" maxlength="2000" value="${esc(Array.isArray(record.genres) ? record.genres.join(', ') : '')}"></label>`;
  } else if (section === 'seasons') {
    fields = `${textArea('description','الوصف',record.description,4000)}<div class="admin-form-row"><label>السنة<input name="year" type="number" min="1900" max="2200" value="${esc(record.year || '')}"></label><label>الفترة<input name="period" maxlength="80" value="${esc(record.period || '')}" placeholder="مثال: خريف"></label></div><div class="admin-form-row"><label>تاريخ البداية<input name="startDate" type="date" value="${esc(record.startDate || '')}"></label><label>تاريخ النهاية<input name="endDate" type="date" value="${esc(record.endDate || '')}"></label></div>`;
  } else if (section === 'news') {
    fields = `${textArea('summary','ملخص الخبر',record.summary,4000)}${textArea('content','نص الخبر',record.content || record.description,20000)}<label>تاريخ النشر<input name="publishedAt" type="datetime-local" value="${esc(record.publishedAt || '')}"></label>`;
  } else if (section === 'events') {
    fields = `${textArea('description','وصف الفعالية',record.description,4000)}<div class="admin-form-row"><label>تبدأ في<input name="startsAt" type="datetime-local" value="${esc(record.startsAt || '')}"></label><label>تنتهي في<input name="endsAt" type="datetime-local" value="${esc(record.endsAt || '')}"></label></div><label>الموقع أو رابط المشاركة<input name="location" maxlength="500" value="${esc(record.location || '')}"></label>`;
  } else if (section === 'groups') {
    fields = `${textArea('description','الوصف',record.description,4000)}<div class="admin-form-row"><label>الخصوصية<select name="privacy"><option value="public" ${record.privacy !== 'private' ? 'selected' : ''}>عامة</option><option value="private" ${record.privacy === 'private' ? 'selected' : ''}>خاصة</option></select></label><label class="admin-checkbox"><input name="staffOnly" type="checkbox" ${record.staffOnly ? 'checked' : ''}> للمشرفين فقط</label></div>`;
  }
  return `<section class="admin-content-manager"><div class="admin-section-heading"><div><h2>${record.id ? 'تعديل عنصر' : `إضافة إلى ${esc(section)}`}</h2><p>تُرفع صور الغلاف فقط إلى Firebase Storage، والبيانات إلى Firestore.</p></div></div><form class="admin-form admin-content-form" data-admin-form="catalog" data-collection="${esc(section)}"><label>المعرّف (اختياري)<input name="id" maxlength="150" value="${esc(record.id || '')}" placeholder="يُنشأ تلقائيًا عند تركه فارغًا"></label><label>العنوان<input name="title" maxlength="160" value="${esc(record.title || '')}" required></label>${fields}<label>الحالة<select name="status"><option value="draft" ${record.status === 'draft' ? 'selected' : ''}>مسودة</option><option value="published" ${!record.status || record.status === 'published' ? 'selected' : ''}>منشور</option><option value="archived" ${record.status === 'archived' ? 'selected' : ''}>مؤرشف</option></select></label><label>صورة الغلاف<input name="media" type="file" accept="image/*"><small>الصورة تُرفع إلى Firebase Storage؛ الحد الأقصى 10 ميغابايت.</small></label>${record.imageUrl ? `<p class="admin-media-current">الوسيط الحالي: <a href="${esc(record.imageUrl)}" target="_blank" rel="noopener">معاينة</a></p>` : ''}<button class="admin-primary" type="submit">${record.id ? 'حفظ التغييرات' : 'إضافة عنصر'}</button></form></section>`;
}

function renderSettings() {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إعدادات النظام</h2><p>مالك المشروع فقط. لا يمكن تعديل سجل المالك من هذه الصفحة.</p></div></div><form class="admin-form" data-admin-form="setting"><label>مفتاح الإعداد<input name="key" maxlength="100" required placeholder="مثال: maintenanceMode"></label><label>القيمة بصيغة JSON<textarea name="value" maxlength="20000" required placeholder='مثال: true أو {"enabled":true}'></textarea></label><button class="admin-primary" type="submit">حفظ الإعداد</button></form><p class="admin-note">قد تؤثر إعدادات الموقع على جميع المستخدمين؛ لا تحفظ بيانات اعتماد أو مفاتيح سرية هنا.</p></section>`;
}

function renderNotificationForm() {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إعلان عبر Firebase Cloud Messaging</h2><p>يُرسل فقط إلى الأجهزة التي وافقت على الإشعارات.</p></div></div><form class="admin-form" data-admin-form="notification"><label>العنوان<input name="title" maxlength="120" required></label><label>النص<textarea name="body" maxlength="1500" required></textarea></label><label>الجمهور<select name="audience"><option value="all">الجميع</option><option value="members">الأعضاء</option><option value="moderators">المشرفون</option><option value="admins">المديرون والمالك</option></select></label><button class="admin-primary" type="submit">إرسال الإشعار</button></form></section>`;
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
      const summary = await callFirebaseFunction('getAdminOverview');
      if(!isCurrent())return;
      pane.innerHTML = renderOverview(summary) + (['admin','owner'].includes(ui.role) ? renderNotificationForm() : '');
    } else if (section === 'users' || section === 'roles') {
      const appendUsers = Boolean(options.appendUsers && ui.userPageToken);
      const pageToken = appendUsers ? ui.userPageToken : undefined;
      if (!appendUsers) ui.userRows = [];
      const result = await callFirebaseFunction('listAdminUsers', { search, pageSize: 100, ...(pageToken ? { pageToken } : {}) });
      if(!isCurrent())return;
      ui.userRows = appendUsers ? [...ui.userRows, ...result.users] : result.users;
      ui.userPageToken = result.nextPageToken || null;
      const loadMoreButton = ui.userPageToken ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : '';
      pane.innerHTML = section === 'roles' ? renderRolePanel(ui.userRows, Boolean(ui.userPageToken)) : `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة المستخدمين</h2><p>الإيقاف لا يحذف الحساب أو بياناته.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث عن مستخدم" placeholder="الاسم أو البريد أو UID"></label></div>${renderUserRows(ui.userRows)}${loadMoreButton}</section>`;
    } else if (section === 'settings') {
      const records = await readCollection('system_settings');
      if(!isCurrent())return;
      pane.innerHTML = `${renderSettings()}${renderRecords('system_settings', records.filter(item => item.id !== 'project_owner'))}`;
    } else if (section === 'logs') {
      const records = await readCollection('admin_logs');
      if(!isCurrent())return;
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>سجل العمليات الإدارية</h2><p>يُكتب السجل من Cloud Functions فقط.</p></div></div>${renderRecords('admin_logs', records)}</section>`;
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
      pane.innerHTML = `${renderContentForm(section)}<section class="admin-section"><div class="admin-section-heading"><div><h2>المحتوى المسجل</h2><p>تُحفظ التغييرات في Firebase Firestore.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في المحتوى"></label></div>${renderRecords(section, filtered)}</section>`;
    } else {
      pane.innerHTML = '<div class="admin-empty">القسم المطلوب غير متاح لهذه الرتبة.</div>';
    }
  } catch (error) {
    if(isCurrent())pane.innerHTML = `<section class="admin-error"><strong>تعذر تحميل بيانات لوحة الإدارة</strong><p>${esc(error.message || 'تحقق من نشر Cloud Functions وقواعد Firestore.')}</p><small>لا تستخدم الواجهة وحدها لمنح الصلاحيات؛ كل العمليات الحساسة محمية في الخادم.</small></section>`;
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
    await loadSection();
    return;
  }
  if (action === 'load-more-users') {
    if (!ui.userPageToken) return;
    button.disabled = true;
    await loadSection({ appendUsers: true });
    return;
  }
  if (button.dataset.adminTab) {
    if (!accessible(button.dataset.adminTab)) return setFeedback('لا تملك صلاحية فتح هذا القسم.', true);
    ui.tab = button.dataset.adminTab;
    ui.search = '';
    ui.userPageToken = null;
    ui.userRows = [];
    document.querySelectorAll('[data-admin-tab]').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.adminTab === ui.tab);
      tab.setAttribute('aria-current', tab.dataset.adminTab === ui.tab ? 'page' : 'false');
    });
    await loadSection();
    return;
  }
  if (action === 'toggle-user') {
    const disabled = button.dataset.disabled === 'true';
    if (!window.confirm(disabled ? 'تفعيل هذا الحساب؟' : 'إيقاف الحساب مؤقتًا؟ لن تُحذف بياناته.')) return;
    try {
      await callFirebaseFunction('setUserDisabled', { uid: button.dataset.uid, disabled });
      setFeedback(disabled ? 'تم تفعيل الحساب.' : 'تم إيقاف الحساب مع الاحتفاظ ببياناته.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث الحساب.', true); }
  } else if (action === 'resolve-report') {
    const status = button.dataset.status;
    const resolution = window.prompt('اكتب ملاحظة مختصرة في سجل البلاغ (اختياري):') || '';
    try {
      await callFirebaseFunction('resolveReport', { id: button.dataset.id, status, resolution });
      setFeedback('تم حفظ نتيجة مراجعة البلاغ.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث البلاغ.', true); }
  } else if (action === 'moderate-content') {
    const nextAction = button.dataset.moderation;
    const promptText = nextAction === 'hide' ? 'إخفاء هذا المحتوى عن العرض العام؟' : nextAction === 'archive' ? 'أرشفة هذا المحتوى؟ سيبقى محفوظًا في Firestore.' : 'إعادة إظهار هذا المحتوى؟';
    if (!window.confirm(promptText)) return;
    try {
      await callFirebaseFunction('moderateContent', { collection: button.dataset.collection, id: button.dataset.id, action: nextAction });
      setFeedback('تم تطبيق الإجراء وتسجيله.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تعديل المحتوى.', true); }
  } else if (action === 'edit-record') {
    const record = ui.records.get(`${button.dataset.collection}:${button.dataset.id}`);
    if (!record) return setFeedback('تعذر تحميل العنصر المحدد.', true);
    const pane = currentPane();
    const form = pane?.querySelector('[data-admin-form="catalog"]');
    if (!form) return;
    for (const field of ['id', 'title', 'summary', 'description', 'content', 'year', 'seasonId', 'rating', 'genres', 'period', 'startDate', 'endDate', 'publishedAt', 'startsAt', 'endsAt', 'location', 'status', 'airingStatus', 'privacy', 'staffOnly']) {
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
    if (action === 'set-role') {
      await callFirebaseFunction('setUserRole', { uid: String(data.get('uid') || '').trim(), role: data.get('role') });
      setFeedback('تم تحديث الرتبة؛ سيُحدّث المستخدم رمز الدخول عند تسجيله أو تحديث الجلسة.');
      await loadSection();
    } else if (action === 'transfer-owner') {
      const uid = String(data.get('uid') || '').trim();
      if (!window.confirm('نقل ملكية المشروع نهائيًا إلى UID المحدد؟ ستصبح رتبتك مديرًا.')) return;
      await callFirebaseFunction('transferProjectOwner', { uid });
      setFeedback('تم نقل الملكية؛ ستُحدّث الجلسة الآن.');
      await auth.currentUser?.getIdToken(true);
      window.location.reload();
    } else if (action === 'catalog') {
      const collectionName = form.dataset.collection;
      const id = String(data.get('id') || '').trim();
      const value = name => String(data.get(name) || '').trim();
      const itemData = { title: value('title'), status: data.get('status') || 'published' };
      const putText = (name, target = name) => { if (data.has(name)) itemData[target] = value(name); };
      const putNumber = (name, target = name) => { if (value(name) !== '') itemData[target] = Number(value(name)); };
      if (collectionName === 'anime') {
        putText('summary'); putNumber('year'); putText('seasonId'); putNumber('rating'); putText('airingStatus');
        if (data.has('genres')) itemData.genres = value('genres').split(',').map(item => item.trim()).filter(Boolean);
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
        const fileName = String(file.name || 'media').replace(/[^\p{L}\p{N}_.-]/gu, '_').slice(-120);
        const uploadRef = ref(storage, `admin-assets/${collectionName}/${recordId}/${Date.now()}-${fileName}`);
        const uploaded = await uploadBytes(uploadRef, file, { contentType: file.type });
        itemData.imageUrl = await getDownloadURL(uploaded.ref);
        if (!id) itemData.__createdId = recordId;
      }
      const result = await callFirebaseFunction('upsertCatalogItem', { collection: collectionName, id: id || itemData.__createdId || undefined, data: Object.fromEntries(Object.entries(itemData).filter(([key]) => key !== '__createdId')) });
      form.reset();
      setFeedback(result.created ? 'تمت إضافة العنصر إلى Firestore.' : 'تم حفظ التعديلات.');
      await loadSection();
    } else if (action === 'setting') {
      let value;
      try { value = JSON.parse(String(data.get('value') || '')); }
      catch { throw new Error('القيمة ليست بصيغة JSON صحيحة.'); }
      await callFirebaseFunction('updateSystemSetting', { key: String(data.get('key') || '').trim(), value });
      form.reset();
      setFeedback('تم حفظ الإعداد وتسجيل العملية.');
      await loadSection();
    } else if (action === 'notification') {
      const result = await callFirebaseFunction('sendAdminNotification', {
        title: String(data.get('title') || '').trim(),
        body: String(data.get('body') || '').trim(),
        audience: data.get('audience') || 'all'
      });
      form.reset();
      setFeedback(`أُرسل الإشعار إلى ${result.sent} جهاز من أصل ${result.attempted}.`);
    }
  } catch (error) {
    setFeedback(error.message || 'تعذر تنفيذ العملية.', true);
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
    ui.search = input.value;
    clearTimeout(ui.searchTimer);
    ui.searchTimer = setTimeout(() => { void loadSection(); }, 250);
  });
}
