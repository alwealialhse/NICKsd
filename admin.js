import { auth, callAppApi, getCurrentUserRole } from './supabase-client.js';
import { deleteMediaObject, resolveMediaUrl, uploadMediaFile } from './media-storage.js';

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
const PAGE_GROUPS = [
  { title: 'المكتبة والصفحات الرئيسية', ids: ['anime', 'manga', 'seasons', 'home_banners'] },
  { title: 'المحتوى والمجتمع', ids: ['news', 'events', 'groups', 'stories', 'support_faqs'] },
  { title: 'المراجع والعناصر', ids: ['characters', 'companies', 'people', 'quotes', 'promotions', 'staff', 'store_items'] }
];
const ACTIVITY_SECTIONS = [
  { id: 'posts', label: 'المنشورات', description: 'مراجعة منشورات المجتمع وإخفاؤها أو أرشفتها.' },
  { id: 'comments', label: 'التعليقات', description: 'مراجعة التعليقات وإدارة ظهورها.' },
  { id: 'reports', label: 'البلاغات', description: 'مراجعة البلاغات وحفظ نتيجة كل مراجعة.' }
];
const ADMIN_ROLES = ['admin', 'owner'];
const MODERATION_ROLES = ['moderator', 'admin', 'owner'];
const TABS = [
  { id: 'overview', label: 'الرئيسية', roles: MODERATION_ROLES },
  { id: 'pages', label: 'الصفحات', roles: ADMIN_ROLES },
  { id: 'activity', label: 'النشاط', roles: MODERATION_ROLES },
  { id: 'users', label: 'المستخدمون', roles: ADMIN_ROLES },
  { id: 'roles', label: 'الصلاحيات', roles: ADMIN_ROLES },
  { id: 'app', label: 'التطبيق', roles: ADMIN_ROLES },
  { id: 'wallets', label: 'المحافظ', roles: ['owner'] },
  { id: 'logs', label: 'سجل العمليات', roles: ['owner'] }
];
const ui = { role: 'member', tab: 'overview', search: '', records: new Map(), mountedRoot: null, loading: false, requestId: 0, searchTimer: null, userPageToken: null, userRows: [], walletTargetUid: '', walletGrantDraft: null };
const esc = value => String(value ?? '').replace(/[&<>\"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[character]);
const isAdminSection = section => CONTENT_TABS.some(tab => tab.id === section);
const isActivitySection = section => ACTIVITY_SECTIONS.some(tab => tab.id === section);
const navigationTabForSection = section => isAdminSection(section) ? 'pages' : isActivitySection(section) ? 'activity' : section;

export function adminPageMarkup(role, initialTab = '') {
  ui.role = role;
  const tabs = TABS.filter(tab => tab.roles.includes(role));
  const requestedTab = initialTab === 'settings' ? 'app' : initialTab;
  if (requestedTab && accessible(requestedTab)) ui.tab = requestedTab;
  if (ui.tab === 'settings') ui.tab = 'app';
  if (!accessible(ui.tab)) ui.tab = 'overview';
  const activeTab = navigationTabForSection(ui.tab);
  if (!tabs.length) return `<div class="admin-page"><section class="admin-denied"><h1>الإدارة والتحكم</h1><p>لا تملك رتبة إدارية للوصول إلى هذه الصفحة.</p><button data-action="profile-back">رجوع</button></section></div>`;
  return `<div class="admin-page" id="admin-root" data-role="${esc(role)}">
    <header class="admin-header"><button type="button" class="admin-back" data-action="profile-back" aria-label="رجوع">‹</button><div><small>ANMESSA · SUPABASE</small><h1>الإدارة والتحكم</h1><p>الدور الحالي: <strong>${esc(roleLabel(role))}</strong></p></div><button type="button" class="admin-refresh" data-admin-action="refresh" aria-label="تحديث">↻</button></header>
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
  const section = TABS.find(item => item.id === tab);
  if (section) return section.roles.includes(ui.role);
  if (isAdminSection(tab)) return ADMIN_ROLES.includes(ui.role);
  if (isActivitySection(tab)) return MODERATION_ROLES.includes(ui.role);
  return false;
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

async function readCollection(name, { recent = false } = {}) {
  const result = await callAppApi('listAdminRecords', { collection: name, recent });
  if (!Array.isArray(result?.records)) throw new Error('استجابة سجل الإدارة غير صالحة.');
  return result.records;
}

function renderOverview(data) {
  const labels = { users: 'المستخدمون', posts: 'المنشورات', comments: 'التعليقات', reports: 'البلاغات', anime: 'الأنمي', manga: 'المانجا', seasons: 'المواسم', news: 'الأخبار والمقالات', events: 'الفعاليات', groups: 'المجموعات', characters: 'الشخصيات', companies: 'الشركات', people: 'الأشخاص', quotes: 'الاقتباسات', promotions: 'العروض', home_banners: 'واجهة الرئيسية', stories: 'القصص', staff: 'طاقم العمل', support_faqs: 'الأسئلة الشائعة', store_items: 'متجر العناصر' };
  const cards = Object.entries(data.counts || {}).map(([key, value]) => `<article class="admin-stat"><span>${esc(labels[key] || key)}</span><strong>${Number(value) || 0}</strong></article>`).join('');
  const modules = [
    { id: 'pages', title: 'الصفحات والمحتوى', description: 'إدارة أقسام التطبيق ومحتواها.', icon: '▤' },
    { id: 'activity', title: 'نشاط المجتمع', description: 'المنشورات والتعليقات والبلاغات.', icon: '◷' },
    { id: 'users', title: 'المستخدمون', description: 'الحسابات والحالة وتاريخ آخر دخول.', icon: '♙' },
    { id: 'roles', title: 'الصلاحيات', description: 'إدارة أدوار الفريق المصرّح له.', icon: '◇' },
    { id: 'app', title: 'إعدادات التطبيق', description: 'الإعلانات والإشعارات وإعدادات النظام.', icon: '⚙' },
    { id: 'wallets', title: 'المحافظ والعملات', description: 'منح عملات يدويًا مع سجل تدقيق.', icon: '◉' },
    { id: 'logs', title: 'سجل العمليات', description: 'مراجعة التغييرات الإدارية المسجلة.', icon: '≡' }
  ].filter(module => accessible(module.id)).map(module => `<button type="button" class="admin-module-card" data-admin-tab="${module.id}"><span class="admin-module-icon" aria-hidden="true">${module.icon}</span><span class="admin-module-copy"><strong>${module.title}</strong><small>${module.description}</small></span><span class="admin-module-chevron" aria-hidden="true">‹</span></button>`).join('');
  return `<section class="admin-overview"><div class="admin-intro"><span class="admin-shield">✓</span><div><strong>مركز إدارة التطبيق</strong><small>تحكم منظّم بالصفحات والمستخدمين ونشاط المجتمع، مع حماية الصلاحيات على الخادم.</small></div></div><div class="admin-stats-grid">${cards || '<p>لا توجد بيانات إحصائية بعد.</p>'}</div><p class="admin-note">الإحصاءات محسوبة من قاعدة بيانات Supabase.</p><section class="admin-section admin-shortcuts"><div class="admin-section-heading"><div><h2>أدوات الإدارة</h2><p>اختر المجال الذي تريد إدارته.</p></div></div><div class="admin-module-grid">${modules || '<p class="admin-empty">لا توجد أقسام متاحة لهذه الرتبة.</p>'}</div></section></section>`;
}

function renderModuleCard(id, title, description, symbol) {
  return `<button type="button" class="admin-module-card" data-admin-tab="${esc(id)}"><span class="admin-module-icon" aria-hidden="true">${esc(symbol)}</span><span class="admin-module-copy"><strong>${esc(title)}</strong><small>${esc(description)}</small></span><span class="admin-module-chevron" aria-hidden="true">‹</span></button>`;
}

function renderPageDirectory() {
  const groups = PAGE_GROUPS.map(group => {
    const cards = group.ids.map(id => {
      const tab = CONTENT_TABS.find(item => item.id === id);
      return tab ? renderModuleCard(id, tab.label, 'إضافة المحتوى ومراجعته وتعديله.', '▤') : '';
    }).join('');
    return `<section class="admin-section admin-module-group"><h2>${esc(group.title)}</h2><div class="admin-module-grid">${cards}</div></section>`;
  }).join('');
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة صفحات التطبيق</h2><p>أدر المحتوى الذي يظهر في أقسام التطبيق، من الصفحة الرئيسية حتى المتجر والدعم.</p></div></div><p class="admin-note">يمكنك إضافة العناصر وتعديلها وتغيير حالتها من مسودة إلى منشور أو مؤرشف. لا يؤدي الأرشيف إلى حذف البيانات.</p></section>${groups}`;
}

function renderActivityDirectory() {
  const cards = ACTIVITY_SECTIONS.map(section => renderModuleCard(section.id, section.label, section.description, section.id === 'reports' ? '!' : '◷')).join('');
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>نشاط المجتمع والإشراف</h2><p>راجع المحتوى والتعليقات والبلاغات، واتخذ إجراءات قابلة للتتبع دون حذف السجل الأصلي.</p></div></div><div class="admin-module-grid">${cards}</div>${accessible('logs') ? `<p class="admin-note">سجل الإجراءات الإدارية متاح من تبويب «سجل العمليات».</p>` : ''}</section>`;
}

function renderUserRows(users, rolePicker = false) {
  if (!users.length) return '<div class="admin-empty">لا يوجد مستخدمون مطابقون.</div>';
  return `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المستخدم</th><th>البريد</th><th>الرتبة</th><th>الحالة</th><th>آخر دخول</th><th>UID</th><th>إجراء</th></tr></thead><tbody>${users.map(user => {
    const protectedAccount = user.role === 'owner' || user.uid === auth.currentUser?.uid || (ui.role === 'admin' && user.role === 'admin');
    const action = protectedAccount
      ? '<span class="admin-protected">محمي</span>'
      : rolePicker
        ? `<button type="button" class="admin-small-button" data-admin-action="select-role-user" data-uid="${esc(user.uid)}">منح صلاحية</button>`
        : `<button type="button" class="admin-small-button ${user.disabled ? '' : 'danger'}" data-admin-action="toggle-user" data-uid="${esc(user.uid)}" data-disabled="${!user.disabled}">${user.disabled ? 'تفعيل' : 'إيقاف'}</button>`;
    const walletAction = ui.role === 'owner'
      ? `<button type="button" class="admin-small-button" data-admin-action="select-wallet-user" data-uid="${esc(user.uid)}">منح عملات</button>`
      : '';
    return `<tr><td>${esc(user.displayName || 'بدون اسم')}</td><td dir="ltr">${esc(user.email || '—')}</td><td>${esc(roleLabel(user.role))}</td><td>${user.disabled ? 'موقوف' : 'نشط'}</td><td>${esc(safeDate(user.lastSignInAt))}</td><td class="admin-uid" dir="ltr">${esc(user.uid)}</td><td><div class="admin-table-actions">${action}${walletAction}</div></td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderRolePanel(users, canLoadMore = false) {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>منح الصلاحيات</h2><p>اختر مستخدمًا من القائمة ثم حدّد رتبته. حساب المالك الثابت ${esc('alwealialhse@gmail.com')} محمي ولا يمكن تغييره أو تعطيله.</p></div></div><form class="admin-form admin-role-form" data-admin-form="set-role"><label>UID المستخدم<input name="uid" maxlength="128" autocomplete="off" required placeholder="معرّف المستخدم"></label><label>الرتبة المطلوبة<select name="role"><option value="guest">زائر</option><option value="member">عضو</option><option value="moderator">مشرف</option>${ui.role === 'owner' ? '<option value="admin">مدير</option>' : ''}</select></label><button class="admin-primary" type="submit">تحديث الصلاحية</button></form>${ui.role === 'owner' ? '<p class="admin-note">المالك الكامل ثابت على البريد المعتمد؛ امنح المديرين أو المشرفين صلاحياتهم من القائمة أدناه.</p>' : ''}<h3 class="admin-list-title">المستخدمون والرتب</h3>${renderUserRows(users, true)}${canLoadMore ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : ''}</section>`;
}
function renderWalletGrantForm(targetUid = '') {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>منح عملات لمحفظة مستخدم</h2><p>مالك المشروع فقط. المنحة موجبة ومحدودة، وتُسجل في دفتر المحفظة وسجل العمليات.</p></div></div><form class="admin-form" data-admin-form="wallet-grant"><label>معرّف المستخدم<input name="uid" maxlength="128" value="${esc(targetUid)}" autocomplete="off" required placeholder="ابحث عن المستخدم من تبويب المستخدمين ثم اختر «منح عملات»"></label><button type="button" class="admin-small-button" data-admin-action="lookup-wallet">عرض الرصيد وسجل المعاملات</button><label>عدد العملات<input name="amount" type="number" min="1" max="1000000" step="1" inputmode="numeric" required placeholder="من 1 إلى 1,000,000"></label><label>سبب المنحة (سيظهر في سجل التدقيق)<textarea name="reason" maxlength="200" minlength="5" required placeholder="مثال: منحة دعم افتتاحية للمستخدم"></textarea></label><button class="admin-primary" type="submit">تأكيد المنحة</button></form><p class="admin-note">لا يمكن خصم العملات من هذه الشاشة. كل طلب يستخدم معرّفًا فريدًا لمنع تكرار المنحة عند إعادة المحاولة.</p></section>`;
}

function renderAdminWalletDetails(details) {
  if (!details || typeof details !== 'object') return '';
  const wallet = details.wallet && typeof details.wallet === 'object' ? details.wallet : null;
  const balance = wallet ? Number(wallet.balance) || 0 : 0;
  const transactions = Array.isArray(details.transactions) ? details.transactions : [];
  const typeLabel = type => ({ grant: 'منحة', purchase: 'شراء', refund: 'استرداد' })[type] || String(type || 'عملية');
  const rows = transactions.length
    ? `<div class="admin-record-list">${transactions.map(transaction => {
      const amount = Number(transaction.amount) || 0;
      return `<article class="admin-record"><div class="admin-record-main"><div class="admin-record-title"><strong>${esc(typeLabel(transaction.type))} · ${amount > 0 ? '+' : ''}${amount.toLocaleString('ar')} 🪙</strong><span class="admin-status">${Number(transaction.balanceBefore).toLocaleString('ar')} ← ${Number(transaction.balanceAfter).toLocaleString('ar')}</span></div><p>${esc(transaction.reason || '—')}</p><small>${esc(transaction.id || '')}</small><time>${esc(safeDate(transaction.createdAt))}</time></div></article>`;
    }).join('')}</div>`
    : '<div class="admin-empty">لا توجد معاملات مسجلة لهذه المحفظة.</div>';
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>ملخص المحفظة</h2><p>${esc(details.displayName || 'مستخدم')} · ${esc(details.email || '—')} · ${esc(roleLabel(details.role || 'member'))}</p></div></div><div class="admin-stats-grid"><article class="admin-stat"><span>الرصيد الحالي</span><strong>${wallet ? balance.toLocaleString('ar') : 'لا توجد محفظة'} ${wallet ? '🪙' : ''}</strong></article><article class="admin-stat"><span>آخر تحديث</span><strong>${wallet ? esc(safeDate(wallet.updatedAt)) : '—'}</strong></article></div><h3 class="admin-list-title">آخر 25 معاملة</h3>${rows}</section>`;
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
  const sectionLabel = CONTENT_TABS.find(tab => tab.id === section)?.label || section;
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
    fields = `${description}${input('country','الدولة',record.country)}${input('website','الموقع الرسمي',record.website,'url')}`;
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
  return `<section class="admin-content-manager"><div class="admin-section-heading"><div><h2>${record.id ? 'تعديل عنصر' : `إضافة إلى ${esc(sectionLabel)}`}</h2><p>تُرفع الصور إلى الحاوية الخاصة في Supabase Storage، وتُحفظ بياناتها في Supabase.</p></div><button type="button" class="admin-inline-back" data-admin-tab="pages">‹ صفحات المحتوى</button></div><form class="admin-form admin-content-form" data-admin-form="catalog" data-collection="${esc(section)}"><label>المعرّف (اختياري)<input name="id" maxlength="150" value="${esc(record.id || '')}" placeholder="يُنشأ تلقائيًا عند تركه فارغًا"></label><label>العنوان / السؤال<input name="title" maxlength="160" value="${esc(record.title || '')}" required></label>${fields}<label>الحالة<select name="status">${statusOptions}</select></label><label>صورة الغلاف<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"><small>اختياري — الحد الأقصى 10 ميغابايت.</small></label>${record.imageMediaId || record.imageUrl ? `<div class="admin-media-preview" id="admin-media-preview">${record.imageMediaId ? '<small>جار تجهيز معاينة آمنة للصورة…</small>' : `<a href="${esc(record.imageUrl)}" target="_blank" rel="noopener noreferrer">معاينة الصورة الحالية</a>`}</div><label class="admin-checkbox"><input name="removeImage" type="checkbox"> إزالة الصورة الحالية من العنصر</label>` : '<div class="admin-media-preview" id="admin-media-preview"></div>'}<button class="admin-primary" type="submit">${record.id ? 'حفظ التغييرات' : 'إضافة عنصر'}</button></form></section>`;
}

function renderSettings(config = {}) {
  const announcement = typeof config.announcement === 'string' ? config.announcement : '';
  const announcementUrl = typeof config.announcementUrl === 'string' ? config.announcementUrl : '';
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>واجهة التطبيق</h2><p>مالك المشروع فقط. يظهر الإعلان المنشور أعلى الصفحة الرئيسية، وتبقى روابطه مقيدة بـHTTPS.</p></div></div><form class="admin-form" data-admin-form="app-config"><label>الإعلان العام<textarea name="announcement" maxlength="500" placeholder="اتركه فارغًا لإخفاء الإعلان">${esc(announcement)}</textarea></label><label>رابط الإعلان (اختياري)<input name="announcementUrl" type="url" maxlength="2048" value="${esc(announcementUrl)}" placeholder="https://…"></label><button class="admin-primary" type="submit">حفظ إعدادات الواجهة</button></form><p class="admin-note">لا يحذف الحفظ أي إعدادات أخرى. لإدارة المحتوى، افتح قسم «الصفحات» في لوحة الإدارة.</p></section><section class="admin-section"><div class="admin-section-heading"><div><h2>إعداد متقدم</h2><p>اكتب مفتاحًا وقيمة JSON لتخزين إعداد إضافي؛ لا تحفظ أسرارًا أو بيانات اعتماد.</p></div></div><form class="admin-form" data-admin-form="setting"><label>مفتاح الإعداد<input name="key" maxlength="100" required placeholder="مثال: featureFlag"></label><label>القيمة بصيغة JSON<textarea name="value" maxlength="20000" required placeholder="مثال: true أو {\"enabled\":true}"></textarea></label><button class="admin-primary" type="submit">حفظ الإعداد</button></form></section>`;
}
function renderNotificationForm() {
  return `<section class="admin-section"><div class="admin-section-heading"><div><h2>إشعار داخل التطبيق</h2><p>يظهر للمستخدمين المحددين داخل التطبيق.</p></div></div><form class="admin-form" data-admin-form="notification"><label>العنوان<input name="title" maxlength="120" required></label><label>النص<textarea name="body" maxlength="1500" required></textarea></label><label>الجمهور<select name="audience"><option value="all">الجميع</option><option value="members">الأعضاء</option><option value="moderators">المشرفون</option><option value="admins">المديرون والمالك</option></select></label><button class="admin-primary" type="submit">إرسال الإشعار</button></form></section>`;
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
      const summary = await callAppApi('getAdminOverview');
      if(!isCurrent())return;
      pane.innerHTML = renderOverview(summary);
    } else if (section === 'pages') {
      pane.innerHTML = renderPageDirectory();
    } else if (section === 'activity') {
      pane.innerHTML = renderActivityDirectory();
    } else if (section === 'users' || section === 'roles') {
      const appendUsers = Boolean(options.appendUsers && ui.userPageToken);
      const pageToken = appendUsers ? ui.userPageToken : undefined;
      if (!appendUsers) ui.userRows = [];
      const result = await callAppApi('listAdminUsers', { search, pageSize: 100, ...(pageToken ? { pageToken } : {}) });
      if(!isCurrent())return;
      ui.userRows = appendUsers ? [...ui.userRows, ...result.users] : result.users;
      ui.userPageToken = result.nextPageToken || null;
      const loadMoreButton = ui.userPageToken ? '<button type="button" class="admin-more-button" data-admin-action="load-more-users">تحميل مستخدمين إضافيين</button>' : '';
      pane.innerHTML = section === 'roles' ? renderRolePanel(ui.userRows, Boolean(ui.userPageToken)) : `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة المستخدمين</h2><p>الإيقاف لا يحذف الحساب أو بياناته.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث عن مستخدم" placeholder="الاسم أو البريد أو UID"></label></div>${renderUserRows(ui.userRows)}${loadMoreButton}</section>`;
    } else if (section === 'app') {
      if (ui.role === 'owner') {
        const records = await readCollection('system_settings');
        if(!isCurrent())return;
        const appConfig = records.find(item => item.id === 'app_config')?.value || {};
        pane.innerHTML = `${renderNotificationForm()}${renderSettings(appConfig)}${renderRecords('system_settings', records.filter(item => !['project_owner', 'app_config'].includes(item.id)))}`;
      } else {
        pane.innerHTML = `${renderNotificationForm()}<section class="admin-section"><h2>الإعدادات النظامية</h2><p class="admin-note">إعدادات التطبيق الحساسة متاحة لمالك المشروع فقط.</p></section>`;
      }
    } else if (section === 'wallets') {
      const walletDetails = ui.walletTargetUid
        ? await callAppApi('getAdminWallet', { uid: ui.walletTargetUid })
        : null;
      if (!isCurrent()) return;
      pane.innerHTML = `${walletDetails ? renderAdminWalletDetails(walletDetails) : ''}${renderWalletGrantForm(ui.walletTargetUid)}`;
    } else if (section === 'logs') {
      const records = await readCollection('admin_logs', { recent: true });
      if(!isCurrent())return;
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>سجل العمليات الإدارية</h2><p>يُكتب السجل من واجهة Supabase الآمنة فقط.</p></div></div>${renderRecords('admin_logs', records)}</section>`;
    } else if (section === 'reports') {
      const records = await readCollection('reports', { recent: true });
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>مراجعة البلاغات</h2><p>لا يُحذف البلاغ؛ تُحفظ نتيجة مراجعته.</p></div><button type="button" class="admin-inline-back" data-admin-tab="activity">‹ جميع أقسام النشاط</button><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في البلاغات"></label></div>${renderRecords(section, filtered)}</section>`;
    } else if (section === 'posts' || section === 'comments') {
      const records = await readCollection(section, { recent: true });
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `<section class="admin-section"><div class="admin-section-heading"><div><h2>إدارة ${section === 'posts' ? 'المنشورات' : 'التعليقات'}</h2><p>الإخفاء والأرشفة لا تمسح السجل الأصلي.</p></div><button type="button" class="admin-inline-back" data-admin-tab="activity">‹ جميع أقسام النشاط</button><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في المحتوى"></label></div>${renderRecords(section, filtered)}</section>`;
    } else if (isAdminSection(section)) {
      const records = await readCollection(section);
      if(!isCurrent())return;
      const filtered = filterRecords(records, search);
      pane.innerHTML = `${renderContentForm(section)}<section class="admin-section"><div class="admin-section-heading"><div><h2>المحتوى المسجل</h2><p>تُحفظ التغييرات في Supabase.</p></div><label class="admin-search"><span>بحث</span><input type="search" data-admin-search value="${esc(search)}" aria-label="بحث في المحتوى"></label></div>${renderRecords(section, filtered)}</section>`;
    } else {
      pane.innerHTML = '<div class="admin-empty">القسم المطلوب غير متاح لهذه الرتبة.</div>';
    }
  } catch (error) {
    if(isCurrent())pane.innerHTML = `<section class="admin-error"><strong>تعذر تحميل بيانات لوحة الإدارة</strong><p>${esc(error.message || 'تحقق من إعداد Supabase Edge Functions وقاعدة البيانات.')}</p><small>لا تستخدم الواجهة وحدها لمنح الصلاحيات؛ كل العمليات الحساسة محمية في الخادم.</small></section>`;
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
    const activeNavTab = navigationTabForSection(ui.tab);
    document.querySelectorAll('.admin-tabs [data-admin-tab]').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.adminTab === activeNavTab);
      tab.setAttribute('aria-current', tab.dataset.adminTab === activeNavTab ? 'page' : 'false');
    });
    await loadSection();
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
  if (action === 'select-wallet-user') {
    if (!accessible('wallets')) return setFeedback('منح العملات متاح لمالك المشروع فقط.', true);
    const uid = String(button.dataset.uid || '').trim();
    if (!uid) return setFeedback('تعذر تحديد حساب المستخدم.', true);
    ui.walletTargetUid = uid;
    ui.tab = 'wallets';
    const activeNavTab = navigationTabForSection(ui.tab);
    document.querySelectorAll('.admin-tabs [data-admin-tab]').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.adminTab === activeNavTab);
      tab.setAttribute('aria-current', tab.dataset.adminTab === activeNavTab ? 'page' : 'false');
    });
    await loadSection();
    setFeedback('تم اختيار المستخدم؛ أدخل كمية المنحة وسببها ثم أكّد العملية.');
    return;
  }
  if (action === 'lookup-wallet') {
    if (!accessible('wallets')) return setFeedback('عرض المحافظ متاح لمالك المشروع فقط.', true);
    const uid = String(currentPane()?.querySelector('[data-admin-form="wallet-grant"] input[name="uid"]')?.value || '').trim();
    if (!uid || uid.includes('/')) return setFeedback('أدخل معرّف مستخدم صالحًا لعرض المحفظة.', true);
    ui.walletTargetUid = uid;
    await loadSection();
    return;
  }
  if (action === 'toggle-user') {
    const disabled = button.dataset.disabled === 'true';
    if (!window.confirm(disabled ? 'تفعيل هذا الحساب؟' : 'إيقاف الحساب مؤقتًا؟ لن تُحذف بياناته.')) return;
    try {
      await callAppApi('setUserDisabled', { uid: button.dataset.uid, disabled });
      setFeedback(disabled ? 'تم تفعيل الحساب.' : 'تم إيقاف الحساب مع الاحتفاظ ببياناته.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث الحساب.', true); }
  } else if (action === 'resolve-report') {
    const status = button.dataset.status;
    const resolution = window.prompt('اكتب ملاحظة مختصرة في سجل البلاغ (اختياري):') || '';
    try {
      await callAppApi('resolveReport', { id: button.dataset.id, status, resolution });
      setFeedback('تم حفظ نتيجة مراجعة البلاغ.');
      await loadSection();
    } catch (error) { setFeedback(error.message || 'تعذر تحديث البلاغ.', true); }
  } else if (action === 'moderate-content') {
    const nextAction = button.dataset.moderation;
    const promptText = nextAction === 'hide' ? 'إخفاء هذا المحتوى عن العرض العام؟' : nextAction === 'archive' ? 'أرشفة هذا المحتوى؟ سيبقى محفوظًا في قاعدة البيانات.' : 'إعادة إظهار هذا المحتوى؟';
    if (!window.confirm(promptText)) return;
    try {
      await callAppApi('moderateContent', { collection: button.dataset.collection, id: button.dataset.id, action: nextAction });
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
    if (record.imageMediaId) {
      const preview = form.querySelector('#admin-media-preview');
      if (preview) {
        const imageUrl = await resolveMediaUrl(record.imageMediaId).catch(() => '');
        if (preview.isConnected) preview.innerHTML = imageUrl
          ? `<a href="${esc(imageUrl)}" target="_blank" rel="noopener noreferrer"><img src="${esc(imageUrl)}" alt="${esc(record.title || 'صورة العنصر')}" loading="lazy"><span>معاينة آمنة لصورة Supabase</span></a>`
          : '<small>تعذر تجهيز رابط معاينة الآن؛ ستظل الصورة محفوظة.</small>';
      }
    }
  }
}

async function handleAdminSubmit(form) {
  const data = new FormData(form);
  const action = form.dataset.adminForm;
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) { submitButton.disabled = true; submitButton.setAttribute('aria-busy', 'true'); }
  let uploadedMediaId = '';
  try {
    if (action === 'set-role') {
      await callAppApi('setUserRole', { uid: String(data.get('uid') || '').trim(), role: data.get('role') });
      setFeedback('تم تحديث الرتبة؛ سيُحدّث المستخدم رمز الدخول عند تسجيله أو تحديث الجلسة.');
      await loadSection();
    } else if (action === 'transfer-owner') {
      const uid = String(data.get('uid') || '').trim();
      if (!window.confirm('نقل ملكية المشروع نهائيًا إلى UID المحدد؟ ستصبح رتبتك مديرًا.')) return;
      await callAppApi('transferProjectOwner', { uid });
      setFeedback('تم نقل الملكية؛ ستُحدّث الجلسة الآن.');
      await getCurrentUserRole(auth.currentUser, true);
      window.location.reload();
    } else if (action === 'wallet-grant') {
      if (!accessible('wallets')) throw new Error('منح العملات متاح لمالك المشروع فقط.');
      const uid = String(data.get('uid') || '').trim();
      const amount = Number(data.get('amount'));
      const reason = String(data.get('reason') || '').trim();
      if (!uid || uid.includes('/')) throw new Error('معرّف المستخدم غير صالح.');
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1_000_000) throw new Error('الكمية يجب أن تكون عددًا صحيحًا من 1 إلى 1,000,000.');
      if (reason.length < 5 || reason.length > 200) throw new Error('اكتب سببًا من 5 إلى 200 حرفًا.');
      const fingerprint = JSON.stringify([uid, amount, reason]);
      if (ui.walletGrantDraft?.fingerprint !== fingerprint) {
        ui.walletGrantDraft = { fingerprint, requestId: crypto.randomUUID() };
      }
      if (!window.confirm(`تأكيد منح ${amount.toLocaleString('ar')} عملة إلى الحساب المحدد؟ ستُسجّل المنحة في دفتر المحفظة وسجل العمليات.`)) return;
      const result = await callAppApi('grantWalletCoins', { uid, amount, reason, requestId: ui.walletGrantDraft.requestId });
      ui.walletTargetUid = uid;
      ui.walletGrantDraft = null;
      form.reset();
      await loadSection();
      setFeedback(result.alreadyApplied
        ? `هذا الطلب مسجّل سابقًا؛ لم تُكرر المنحة. الرصيد الحالي بعد المنحة: ${Number(result.balance).toLocaleString('ar')}.`
        : `تم منح ${amount.toLocaleString('ar')} عملة. الرصيد الجديد: ${Number(result.balance).toLocaleString('ar')}.`);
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
      const recordId = id || (file instanceof File && file.size ? crypto.randomUUID() : '');
      if (file instanceof File && file.size) {
        const uploaded = await uploadMediaFile(file, 'admin-asset', { collectionName, recordId });
        uploadedMediaId = uploaded.mediaId;
        itemData.imageMediaId = uploaded.mediaId;
      }
      const result = await callAppApi('upsertCatalogItem', {
        collection: collectionName,
        ...(recordId ? { id: recordId } : {}),
        data: itemData,
        removeImage: !(file instanceof File && file.size) && data.get('removeImage') === 'on'
      });
      uploadedMediaId = '';
      form.reset();
      setFeedback(result.created ? 'تمت إضافة العنصر إلى Supabase.' : 'تم حفظ التعديلات.');
      await loadSection();
    } else if (action === 'app-config') {
      await callAppApi('updateSystemSetting', {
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
      await callAppApi('updateSystemSetting', { key: String(data.get('key') || '').trim(), value });
      form.reset();
      setFeedback('تم حفظ الإعداد وتسجيل العملية.');
      await loadSection();
    } else if (action === 'notification') {
      const result = await callAppApi('sendAdminNotification', {
        title: String(data.get('title') || '').trim(),
        body: String(data.get('body') || '').trim(),
        audience: data.get('audience') || 'all'
      });
      form.reset();
      const inAppStatus = `تم نشر الإشعار داخل التطبيق إلى ${result.sent} حساب.`;
      const pushStatus = result.pushConfigured
        ? ` أُرسل Web Push إلى ${result.pushSent} من ${result.pushAttempted} اشتراك${result.pushFailed ? `، وتعذر ${result.pushFailed}` : ''}.`
        : ' Web Push غير مضبوط؛ سيصل التنبيه داخل التطبيق للمستخدمين المتصلين الذين فعّلوا تنبيهات التطبيق.';
      setFeedback(`${inAppStatus}${pushStatus}`);
    }
  } catch (error) {
    if (uploadedMediaId) await deleteMediaObject(uploadedMediaId).catch(() => {});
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
