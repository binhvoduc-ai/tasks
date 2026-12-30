(function () {
  'use strict';

  const L = window.Logic;
  const KEY = 'tasks.v1';
  const THEME_KEY = 'tasks.v1.theme';
  const $ = id => document.getElementById(id);

  const SECTIONS = [
    ['overdue', 'Quá hạn'], ['today', 'Hôm nay'], ['week', '7 ngày tới'],
    ['later', 'Sau này'], ['none', 'Không có hạn'], ['done', 'Đã xong trong 7 ngày qua']
  ];

  let state;
  let filter = 'all';      // 'all' | 'nogroup' | id nhóm
  let doneOpen = false;
  let editingId = null;
  let snoozingId = null;
  let undoFn = null;
  let toastTimer = null;
  let locked = false;      // true: dữ liệu cũ đọc không được, không được ghi đè

  /* ---------- Lưu trữ ---------- */

  function warn(text) {
    $('warning').textContent = text;
    $('warning').hidden = !text;
  }

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
      state = raw ? L.normalize(JSON.parse(raw)) : L.emptyState();
      locked = false;
    } catch (e) {
      state = L.emptyState();
      locked = true;
      warn('Không đọc được danh sách đã lưu. Dữ liệu cũ được giữ nguyên, các thay đổi lúc này sẽ không được lưu. Mở "Nhóm và sao lưu" để nhập lại từ file sao lưu.');
    }
  }

  function save() {
    if (locked) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      warn('');
    } catch (e) {
      warn('Không lưu được vào máy. Hãy xuất file sao lưu trước khi đóng app.');
    }
  }

  const newId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  const findTask = id => state.tasks.find(t => t.id === id);

  /* ---------- Hoàn tác ---------- */

  function commit(message, undo) {
    save();
    render();
    undoFn = undo;
    $('toastText').textContent = message;
    /* Hộp thoại đang mở nằm ở lớp trên cùng, nên thông báo phải nằm trong đó mới bấm được. */
    (document.querySelector('dialog[open]') || document.body).appendChild($('toast'));
    $('toast').hidden = false;
    const bar = $('toastBar');
    bar.classList.remove('run');
    void bar.offsetWidth;
    bar.classList.add('run');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 4000);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    $('toast').hidden = true;
    undoFn = null;
  }

  $('undoBtn').addEventListener('click', () => {
    const fn = undoFn;
    hideToast();
    if (!fn) return;
    fn();
    save();
    render();
    if ($('manageDialog').open) renderGroups();
  });

  /* Sửa một số trường của một việc, kèm cách hoàn tác. */
  function patchTask(id, patch, message) {
    const task = findTask(id);
    if (!task) return;
    const before = {};
    Object.keys(patch).forEach(k => { before[k] = task[k]; });
    Object.assign(task, patch);
    commit(message, () => { const t = findTask(id); if (t) Object.assign(t, before); });
  }

  function removeTask(id) {
    const index = state.tasks.findIndex(t => t.id === id);
    if (index < 0) return;
    const [task] = state.tasks.splice(index, 1);
    commit('Đã bỏ việc', () => state.tasks.splice(index, 0, task));
  }

  /* ---------- Hiển thị ---------- */

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  }

  const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  function dueLabel(due, now) {
    if (!due) return '';
    const d = L.parseDue(due);
    let day;
    if (due.date === L.ymd(now)) day = 'Hôm nay';
    else if (due.date === L.ymd(L.addDays(now, 1))) day = 'Ngày mai';
    else if (due.date === L.ymd(L.addDays(now, -1))) day = 'Hôm qua';
    else {
      day = WEEKDAYS[d.getDay()] + ', ' + String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
      if (d.getFullYear() !== now.getFullYear()) day += '/' + d.getFullYear();
    }
    return due.time ? day + ' lúc ' + due.time : day;
  }

  function taskRow(task, now) {
    const group = state.groups.find(g => g.id === task.groupId);
    const body = el('button', { type: 'button', className: 'body', title: 'Bấm để sửa' },
      el('span', { className: 'title', textContent: task.title }),
      el('span', { className: 'meta' },
        task.due && el('span', { className: 'due', textContent: dueLabel(task.due, now) }),
        el('span', { textContent: group ? group.name : 'Chưa phân nhóm' })));
    body.dataset.act = 'edit';

    const button = (act, text) => {
      const b = el('button', { type: 'button', textContent: text });
      b.dataset.act = act;
      return b;
    };
    const buttons = el('div', { className: 'buttons' },
      ...(task.doneAt
        ? [button('reopen', 'Làm lại'), button('drop', 'Bỏ')]
        : [button('done', 'Xong'), button('snooze', 'Dời lịch'), button('drop', 'Bỏ')]));

    const li = el('li', { className: 'task' }, body, buttons);
    li.dataset.id = task.id;
    return li;
  }

  function renderFilters() {
    const items = [['all', 'Tất cả'], ...state.groups.map(g => [g.id, g.name])];
    if (state.tasks.some(t => !t.groupId)) items.push(['nogroup', 'Chưa phân nhóm']);
    if (!items.some(([id]) => id === filter)) filter = 'all';
    $('filters').replaceChildren(...items.map(([id, name]) => {
      const b = el('button', { type: 'button', textContent: name });
      b.dataset.filter = id;
      b.setAttribute('aria-pressed', String(id === filter));
      return b;
    }));
  }

  function render() {
    const now = new Date();
    renderFilters();
    const visible = state.tasks.filter(t => filter === 'all' || (filter === 'nogroup' ? !t.groupId : t.groupId === filter));
    const blocks = [];

    SECTIONS.forEach(([key, name]) => {
      const tasks = visible.filter(t => L.sectionOf(t, now) === key).sort(L.compare);
      if (!tasks.length) return;
      const list = el('ul', { className: 'tasks' }, ...tasks.map(t => taskRow(t, now)));
      const count = el('span', { className: 'count', textContent: tasks.length });
      let inner;
      if (key === 'done') {
        inner = el('details', { open: doneOpen }, el('summary', {}, el('span', { textContent: name }), count), list);
        inner.addEventListener('toggle', () => { doneOpen = inner.open; });
        blocks.push(el('section', { className: key }, inner));
      } else {
        blocks.push(el('section', { className: key }, el('h2', {}, el('span', { textContent: name }), count), list));
      }
    });

    if (!blocks.length) {
      blocks.push(el('p', { className: 'empty', textContent: filter === 'all'
        ? 'Chưa có việc nào. Bấm N để thêm việc đầu tiên.'
        : 'Nhóm này chưa có việc nào.' }));
    }
    $('list').replaceChildren(...blocks);
    updateBadge(now);
  }

  /* Số việc quá hạn tính trên tất cả nhóm, không phụ thuộc bộ lọc. */
  function updateBadge(now) {
    const n = L.overdueCount(state.tasks, now);
    document.title = n ? '(' + n + ') Tasks' : 'Tasks';
    if (!('setAppBadge' in navigator)) return;
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }

  /* ---------- Thêm và sửa việc ---------- */

  function quickDue(kind) {
    const now = new Date();
    if (kind === 'today18') return { date: L.ymd(now), time: '18:00' };
    if (kind === 'tomorrow9') return L.reschedule('tomorrow9', null, now);
    return null;
  }

  function markQuick() {
    const date = $('fDate').value, time = $('fTime').value;
    $('quick').querySelectorAll('button').forEach(b => {
      const due = quickDue(b.dataset.quick);
      const on = due ? due.date === date && due.time === time : !date && !time;
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function openTask(task) {
    editingId = task ? task.id : null;
    $('taskDialogTitle').textContent = task ? 'Sửa việc' : 'Thêm việc';
    $('saveBtn').textContent = task ? 'Lưu thay đổi' : 'Thêm việc';
    $('fTitle').value = task ? task.title : '';
    $('fGroup').replaceChildren(
      el('option', { value: '', textContent: 'Chưa phân nhóm' }),
      ...state.groups.map(g => el('option', { value: g.id, textContent: g.name })));
    const current = state.groups.some(g => g.id === filter) ? filter : '';
    $('fGroup').value = task ? (task.groupId || '') : current;
    $('fDate').value = task && task.due ? task.due.date : '';
    $('fTime').value = task && task.due && task.due.time ? task.due.time : '';
    $('fError').hidden = true;
    $('quick').querySelector('[data-quick="today18"]').hidden = new Date().getHours() >= 18;
    markQuick();
    $('taskDialog').showModal();
    $('fTitle').focus();
  }

  $('quick').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const due = quickDue(b.dataset.quick);
    $('fDate').value = due ? due.date : '';
    $('fTime').value = due ? due.time : '';
    markQuick();
  });
  $('fDate').addEventListener('input', markQuick);
  $('fTime').addEventListener('input', markQuick);

  $('taskForm').addEventListener('submit', e => {
    e.preventDefault();
    const title = $('fTitle').value.trim();
    const date = $('fDate').value, time = $('fTime').value;
    const error = !title ? 'Nhập nội dung việc.' : (time && !date) ? 'Đã có giờ thì cần chọn ngày.' : '';
    $('fError').textContent = error;
    $('fError').hidden = !error;
    if (error) return;
    const fields = { title, groupId: $('fGroup').value || null, due: date ? { date, time: time || null } : null };
    $('taskDialog').close();
    if (editingId) {
      patchTask(editingId, fields, 'Đã lưu thay đổi');
    } else {
      const task = Object.assign({ id: newId(), createdAt: Date.now(), doneAt: null }, fields);
      state.tasks.push(task);
      commit('Đã thêm việc', () => { state.tasks = state.tasks.filter(t => t.id !== task.id); });
    }
  });

  /* ---------- Dời lịch ---------- */

  function openSnooze(task) {
    snoozingId = task.id;
    $('snoozeTask').textContent = task.title;
    $('pickForm').hidden = true;
    $('pickBtn').setAttribute('aria-expanded', 'false');
    $('pDate').value = task.due ? task.due.date : L.ymd(new Date());
    $('pTime').value = task.due && task.due.time ? task.due.time : '';
    $('snoozeDialog').showModal();
  }

  function applyDue(due) {
    $('snoozeDialog').close();
    patchTask(snoozingId, { due }, due ? 'Đã dời sang ' + dueLabel(due, new Date()) : 'Đã bỏ hạn');
  }

  $('snoozeDialog').addEventListener('click', e => {
    const b = e.target.closest('[data-snooze]');
    if (!b) return;
    if (b.dataset.snooze === 'pick') {
      $('pickForm').hidden = !$('pickForm').hidden;
      b.setAttribute('aria-expanded', String(!$('pickForm').hidden));
      if (!$('pickForm').hidden) $('pDate').focus();
      return;
    }
    const task = findTask(snoozingId);
    if (task) applyDue(L.reschedule(b.dataset.snooze, task.due, new Date()));
  });

  $('pickForm').addEventListener('submit', e => {
    e.preventDefault();
    if ($('pDate').value) applyDue({ date: $('pDate').value, time: $('pTime').value || null });
  });

  /* ---------- Nhóm việc ---------- */

  function groupError(text) {
    $('gError').textContent = text;
    $('gError').hidden = !text;
  }

  const nameTaken = (name, exceptId) => state.groups.some(g => g.id !== exceptId && g.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));

  function renderGroups() {
    $('groupList').replaceChildren(...state.groups.map(g => {
      const input = el('input', { value: g.name, maxLength: 40 });
      input.setAttribute('aria-label', 'Tên nhóm ' + g.name);
      input.addEventListener('change', () => renameGroup(g.id, input));
      input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
      const del = el('button', { type: 'button', textContent: 'Xóa' });
      del.addEventListener('click', () => deleteGroup(g.id));
      return el('li', {}, input, del);
    }));
  }

  function renameGroup(id, input) {
    const group = state.groups.find(g => g.id === id);
    const name = input.value.trim();
    if (!group || name === group.name) return;
    if (!name || nameTaken(name, id)) {
      groupError(name ? 'Đã có nhóm tên này.' : 'Tên nhóm không được để trống.');
      input.value = group.name;
      return;
    }
    groupError('');
    const old = group.name;
    group.name = name;
    commit('Đã đổi tên nhóm', () => { const g = state.groups.find(x => x.id === id); if (g) g.name = old; });
  }

  function deleteGroup(id) {
    const index = state.groups.findIndex(g => g.id === id);
    if (index < 0) return;
    const [group] = state.groups.splice(index, 1);
    const moved = state.tasks.filter(t => t.groupId === id).map(t => t.id);
    moved.forEach(taskId => { findTask(taskId).groupId = null; });
    renderGroups();
    commit('Đã xóa nhóm ' + group.name, () => {
      state.groups.splice(index, 0, group);
      moved.forEach(taskId => { const t = findTask(taskId); if (t) t.groupId = id; });
    });
  }

  $('groupForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('newGroup').value.trim();
    if (!name) return groupError('Nhập tên nhóm.');
    if (nameTaken(name)) return groupError('Đã có nhóm tên này.');
    groupError('');
    const group = { id: newId(), name };
    state.groups.push(group);
    $('newGroup').value = '';
    renderGroups();
    commit('Đã thêm nhóm ' + name, () => {
      state.groups = state.groups.filter(g => g.id !== group.id);
      state.tasks.forEach(t => { if (t.groupId === group.id) t.groupId = null; });
    });
  });

  /* ---------- Sao lưu ---------- */

  $('exportBtn').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    const a = el('a', { href: url, download: 'tasks-sao-luu-' + L.ymd(new Date()) + '.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('importBtn').addEventListener('click', () => $('importFile').click());

  $('importFile').addEventListener('change', async () => {
    const file = $('importFile').files[0];
    $('importFile').value = '';
    if (!file) return;
    let next;
    try {
      next = L.normalize(JSON.parse(await file.text()));
    } catch (e) {
      return groupError('File này không phải file sao lưu của Tasks.');
    }
    if (!confirm('Thay toàn bộ danh sách hiện tại bằng ' + next.tasks.length + ' việc trong file?')) return;
    groupError('');
    const before = state, wasLocked = locked;
    let oldRaw = null;
    try { oldRaw = localStorage.getItem(KEY); } catch (e) {}
    state = next;
    locked = false;
    renderGroups();
    commit('Đã nhập file sao lưu', () => {
      state = before;
      /* Trả lại đúng dữ liệu cũ đang đọc không được, không để mất. */
      if (wasLocked && oldRaw !== null) {
        try { localStorage.setItem(KEY, oldRaw); } catch (e) {}
        load();
      }
    });
  });

  /* ---------- Sự kiện chung ---------- */

  $('list').addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('.task').dataset.id;
    const task = findTask(id);
    if (!task) return;
    const act = b.dataset.act;
    if (act === 'done') patchTask(id, { doneAt: Date.now() }, 'Đã xong');
    else if (act === 'reopen') patchTask(id, { doneAt: null }, 'Đã chuyển về việc chưa xong');
    else if (act === 'drop') removeTask(id);
    else if (act === 'snooze') openSnooze(task);
    else if (act === 'edit') openTask(task);
  });

  $('filters').addEventListener('click', e => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    render();
  });

  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach(d => d.addEventListener('close', () => document.body.appendChild($('toast'))));

  $('addBtn').addEventListener('click', () => openTask(null));
  $('manageBtn').addEventListener('click', () => { groupError(''); renderGroups(); $('manageDialog').showModal(); });

  /* Dùng e.code để phím N vẫn nhận khi đang bật bộ gõ tiếng Việt. */
  document.addEventListener('keydown', e => {
    if (e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (document.querySelector('dialog[open]') || e.target.closest('input, textarea, select')) return;
    e.preventDefault();
    openTask(null);
  });

  /* ---------- Sáng và tối ---------- */

  function showTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    $('themeBtn').textContent = dark ? 'Chế độ sáng' : 'Chế độ tối';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#121820' : '#eef1f4';
  }
  $('themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    showTheme();
  });

  /* ---------- Cài đặt PWA ---------- */

  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('installBtn').hidden = false; });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });
  $('installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('installBtn').hidden = true;
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------- Khởi động ---------- */

  window.addEventListener('storage', e => { if (e.key === KEY) { hideToast(); load(); render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  /* Việc tự chuyển mục khi qua giờ. Không vẽ lại khi đang thao tác bằng bàn phím trong danh sách. */
  setInterval(() => {
    if ($('list').contains(document.activeElement) && document.activeElement.matches(':focus-visible')) updateBadge(new Date());
    else render();
  }, 20000);

  load();
  showTheme();
  render();
})();
