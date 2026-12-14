'use strict';
const URL_BASE = 'https://wgzxexhsfgurhkegdbym.supabase.co';
const KEY = 'sb_publishable_-0LSdTPFzPcD-D6Z09dbYQ_O4R-VHBc';
const STORE = 'my-money-v2-session', $ = id => document.getElementById(id), yen = n => '¥' + n.toLocaleString('ja-JP');
const monthNow = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
let month = monthNow(), session = null, remember = false, refreshPromise = null, categories = [], entries = [], drafts = new Map(), busy = false, loading = false, editId = null, editKind = 'income', generation = 0;
const status = s => {
    $('status').textContent = s;
};
class ApiError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
// Supabase API / サーバー通信
async function request(path, { method = 'GET', body, token, prefer } = {}) {
    const headers = { apikey: KEY, Accept: 'application/json' };
    if (token)
        headers.Authorization = 'Bearer ' + token;
    if (body !== undefined)
        headers['Content-Type'] = 'application/json';
    if (prefer)
        headers.Prefer = prefer;
    const r = await fetch(URL_BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
    const txt = await r.text();
    let data;
    try {
        data = txt ? JSON.parse(txt) : null;
    }
    catch {
        data = null;
    }
    if (!r.ok)
        throw new ApiError(r.status, data?.msg || data?.message || data?.error_description || 'HTTP ' + r.status);
    return data;
}
// Нэвтрэлт / ログイン
function persist(data) {
    session = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600), user: data.user || session?.user };
    if (remember) {
        try {
            localStorage.setItem(STORE, JSON.stringify(session));
        }
        catch {
        }
    }
}
function clearSession() {
    generation++;
    clearTimeout(autoTimer);
    autoTimer = null;
    autoSavingKey = null;
    document.documentElement.classList.remove('autosave-error');
    session = null;
    remember = false;
    try {
        localStorage.removeItem(STORE);
    }
    catch {
    }
    categories = [];
    entries = [];
    drafts.clear();
    $('budget').hidden = true;
    $('login').hidden = false;
    $('incomeRows').replaceChildren();
    $('expenseRows').replaceChildren();
    $('annual').replaceChildren();
    for (const id of ['income', 'expense', 'balance'])
        $(id).textContent = '¥0';
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
}
async function token(force = false) {
    if (!session)
        throw new ApiError(401, 'Нэвтэрнэ үү / ログインしてください');
    if (!force && session.expires_at > Date.now() / 1000 + 60)
        return session.access_token;
    if (!refreshPromise) {
        const g = generation;
        refreshPromise = request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } }).then(d => {
            if (g !== generation)
                throw Error('Session changed');
            persist(d);
            return session.access_token;
        }).catch(e => {
            if (g === generation && e instanceof ApiError && [400, 401, 403].includes(e.status))
                clearSession();
            throw e;
        }).finally(() => {
            refreshPromise = null;
        });
    }
    return refreshPromise;
}
async function rest(path, opt = {}) {
    const g = generation;
    let t = await token();
    if (g !== generation)
        throw Error('Session changed');
    try {
        return await request('/rest/v1/' + path, { ...opt, token: t });
    }
    catch (e) {
        if (e.status !== 401 || g !== generation)
            throw e;
        t = await token(true);
        if (g !== generation)
            throw Error('Session changed');
        return request('/rest/v1/' + path, { ...opt, token: t });
    }
}
const err = e => {
    if (e instanceof ApiError && e.status === 401)
        return 'Нэвтрэх эрхээ шалгана уу / ログイン情報を確認してください。';
    if (e instanceof ApiError && e.status === 403)
        return 'Хандах эрхгүй / アクセス権限がありません。';
    return 'Алдаа / エラー: ' + (e instanceof ApiError ? e.message : 'Интернэтээ шалгана уу / インターネット接続を確認してください。');
};
async function pages(path) {
    let out = [];
    for (let offset = 0;; offset += 500) {
        const p = await rest(path + '&limit=500&offset=' + offset);
        out.push(...p);
        if (p.length < 500)
            return out;
    }
}
// Синхрончлол / 同期
async function load(force = false) {
    if (!session || loading || busy || (!force && (drafts.size || document.querySelector('dialog[open]') || document.activeElement?.matches('input'))))
        return;
    loading = true;
    const g = generation;
    try {
        const m = await rest('budget_members?select=user_id&limit=1');
        if (g !== generation)
            return;
        if (!m.length) {
            clearSession();
            status('Хамтын бүртгэлийн эрхгүй / 共有家計簿へのアクセス権限がありません。');
            return;
        }
        const y = month.slice(0, 4);
        const [c, e] = await Promise.all([pages('budget_categories?select=*&order=sort_order.asc,id.asc'), pages(`budget_entries?select=*&month=gte.${y}-01-01&month=lte.${y}-12-31&order=id.asc`)]);
        if (g !== generation || y !== month.slice(0, 4))
            return;
        if (!force && (drafts.size || document.querySelector('dialog[open]') || document.activeElement?.matches('input')))
            return;
        categories = c;
        entries = e;
        render();
        $('login').hidden = true;
        $('budget').hidden = false;
        status('✓ Синхрончлогдсон / 同期済み · ' + new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }));
    }
    catch (e) {
        if (g === generation)
            status(err(e));
    }
    finally {
        loading = false;
    }
}
const draftKey = (id, m = month) => m + '|' + id;
const original = (id, m = month) => entries.find(e => e.category_id === id && e.month === m + '-01') || { amount: 0, note: '' };
const value = (id, m = month) => ({ ...original(id, m), ...drafts.get(draftKey(id, m)) });
// Тооцоолол / 収支計算
function totals(m) {
    let income = 0, expense = 0;
    for (const c of categories) {
        const n = Number(value(c.id, m).amount) || 0;
        if (c.kind === 'income')
            income += n;
        else
            expense += n;
    }
    return { income, expense, balance: income - expense };
}
function summary() {
    const t = totals(month);
    for (const k of ['income', 'expense', 'balance'])
        $(k).textContent = yen(t[k]);
    const a = $('annual');
    a.replaceChildren();
    const row = (vals, negative = false) => {
        const d = document.createElement('div');
        d.className = 'annual-row';
        vals.forEach((v, i) => {
            const s = document.createElement('span');
            s.textContent = v;
            if (i === 3 && negative)
                s.className = 'negative';
            d.append(s);
        });
        a.append(d);
    };
    row(['Сар / 月', 'Орлого / 収入', 'Зарлага / 支出', 'Үлдэгдэл / 残高']);
    let i = 0, e = 0;
    for (let n = 1; n <= 12; n++) {
        const v = totals(month.slice(0, 4) + '-' + String(n).padStart(2, '0'));
        i += v.income;
        e += v.expense;
        row([`${n} сар / ${n}月`, yen(v.income), yen(v.expense), yen(v.balance)], v.balance < 0);
    }
    row(['Нийт / 合計', yen(i), yen(e), yen(i - e)], i < e);
}
function make(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls)
        e.className = cls;
    if (text !== undefined)
        e.textContent = text;
    return e;
}
let autoTimer = null;
let autoSavingKey = null;
function setControls(disabled) {
    document.querySelectorAll('#budget button, #budget input').forEach(e => e.disabled = disabled);
    if (!disabled)
        document.querySelectorAll('.save-row').forEach(b => b.disabled = !drafts.has(draftKey(b.dataset.id)));
}
// Дэлгэц / 画面表示
function render() {
    if (!$('budget'))
        return;
    $('month').value = month;
    for (const kind of ['income', 'expense']) {
        const parent = $(kind + 'Rows');
        parent.replaceChildren();
        for (const c of categories.filter(c => c.kind === kind && (!c.archived || entries.some(e => e.category_id === c.id && e.month === month + '-01')))) {
            const v = value(c.id), row = make('div', 'entry'), name = make('span', 'name', c.name + (c.archived ? ' (Архив / アーカイブ)' : '')), amount = make('input', 'amount'), more = make('button', 'more', '⋯'), note = make('input', 'note'), save = make('button', 'save-row', 'Дахин хадгалах / 再保存');
            save.dataset.id = c.id;
            save.disabled = !drafts.has(draftKey(c.id));
            save.onclick = () => saveEntry(c.id);
            amount.type = 'text';
            amount.inputMode = 'numeric';
            amount.maxLength = 12;
            amount.placeholder = '¥0';
            amount.value = v.amount ? String(v.amount) : '';
            amount.setAttribute('aria-label', c.name + ' дүн / 金額');
            amount.oninput = () => {
                amount.value = amount.value.replace(/[^0-9]/g, '').slice(0, 12);
                change(c.id, 'amount', Number(amount.value) || 0, save);
            };
            more.setAttribute('aria-label', c.name + ' засах / 編集');
            more.onclick = () => openCategoryMenu(kind, c);
            note.placeholder = 'Тайлбар / メモ';
            note.maxLength = 300;
            note.value = v.note ?? '';
            note.setAttribute('aria-label', c.name + ' тайлбар / メモ');
            note.oninput = () => change(c.id, 'note', note.value, save);
            row.append(name, amount, more, note);
            note.setAttribute('autocomplete', 'off');
            row.append(save);
            parent.append(row);
        }
    }
    summary();
}
// Ангилал / 項目編集
function edit(kind, c) {
    if (busy || loading || drafts.size) {
        status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
        return;
    }
    editId = c?.id || null;
    editKind = kind;
    $('categoryName').value = c?.name || '';
    $('editDialog').showModal();
}
async function categoryPatch(id, body) {
    if (busy || loading || drafts.size) {
        status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
        return;
    }
    busy = true;
    setControls(true);
    try {
        const r = await rest(id ? 'budget_categories?id=eq.' + id : 'budget_categories', { method: id ? 'PATCH' : 'POST', body, prefer: 'return=representation' });
        if (!r.length)
            throw Error('No changes');
        if ($('editDialog').open)
            $('editDialog').close();
        status('✓ Хадгалагдсан / 保存済み');
    }
    catch (e) {
        status(err(e));
        return;
    }
    finally {
        busy = false;
        setControls(false);
    }
    await load(true);
}
async function go(m) {
    if (loading || busy || drafts.size) {
        $('month').value = month;
        status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
        return;
    }
    const changed = m.slice(0, 4) !== month.slice(0, 4);
    month = m;
    if (changed) {
        $('budget').hidden = true;
        await load(true);
        if ($('budget').hidden && session) {
            const msg = $('status').textContent;
            clearSession();
            status(msg + ' · Дахин нэвтэрнэ үү / 再ログインしてください。');
        }
    }
    else
        render();
}
function move(delta) {
    const [y, m] = month.split('-').map(Number), d = new Date(y, m - 1 + delta, 1);
    go(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
}
function download(name, content, type) {
    const u = window.URL.createObjectURL(new Blob([content], { type })), a = make('a');
    a.href = u;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(u), 30000);
}
// Товчлуур / イベント
function wire() {
    $('archiveList').onclick = openArchiveList;
    $('loginForm').onsubmit = async (e) => {
        e.preventDefault();
        if (busy)
            return;
        busy = true;
        const b = e.target.querySelector('button');
        b.disabled = true;
        status('Нэвтэрч байна / ログイン中…');
        try {
            const d = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: $('email').value.trim(), password: $('password').value } });
            remember = $('remember').checked;
            persist(d);
            $('password').value = '';
        }
        catch (e) {
            status(err(e));
            return;
        }
        finally {
            busy = false;
            b.disabled = false;
        }
        await load(true);
        if (session && $('budget').hidden) {
            const msg = $('status').textContent;
            clearSession();
            status(msg);
        }
    };
    $('logout').onclick = async () => {
        if (busy || loading)
            return;
        if (drafts.size && !confirm('Хадгалаагүй өөрчлөлтийг орхих уу? / 未保存の変更を破棄しますか？'))
            return;
        busy = true;
        try {
            if (session)
                await request('/auth/v1/logout?scope=local', { method: 'POST', token: await token() });
        }
        catch {
        }
        finally {
            clearSession();
            busy = false;
            status('Гарсан / ログアウト済み');
        }
    };
    $('refresh').onclick = () => {
        if (drafts.size) {
            status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
            return;
        }
        load(true);
    };
    $('prev').onclick = () => move(-1);
    $('next').onclick = () => move(1);
    $('month').onchange = () => {
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test($('month').value))
            go($('month').value);
    };
    document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => edit(b.dataset.add));
    $('cancel').onclick = () => $('editDialog').close();
    $('categoryForm').onsubmit = e => {
        e.preventDefault();
        const name = $('categoryName').value.trim();
        if (name)
            categoryPatch(editId, editId ? { name } : { name, kind: editKind, sort_order: Math.max(0, ...categories.filter(c => c.kind === editKind).map(c => c.sort_order)) + 1 });
    };
    $('theme').onclick = () => {
        const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = t;
        try {
            localStorage.setItem('my-money-theme', t);
        }
        catch {
        }
    };
    $('backup').onclick = async () => {
        if (busy || loading || drafts.size)
            return;
        busy = true;
        setControls(true);
        try {
            const [c, e] = await Promise.all([pages('budget_categories?select=*&order=id.asc'), pages('budget_entries?select=*&order=id.asc')]);
            download('my-money-shared-backup.json', JSON.stringify({ version: 2, categories: c, entries: e }, null, 2), 'application/json');
        }
        catch (e) {
            status(err(e));
        }
        finally {
            busy = false;
            setControls(false);
        }
    };
    $('csv').onclick = () => {
        if (drafts.size) {
            status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
            return;
        }
        const q = x => '"' + String(x ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"', rows = [['Сар / 月', 'Төрөл / 種別', 'Ангилал / 項目', 'Дүн / 金額 (JPY)', 'Тайлбар / メモ']];
        for (const e of entries) {
            const c = categories.find(c => c.id === e.category_id);
            if (c)
                rows.push([e.month, c.kind === 'income' ? 'Орлого / 収入' : 'Зарлага / 支出', c.name, e.amount, e.note]);
        }
        download('my-money-' + month.slice(0, 4) + '.csv', '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    };
    window.addEventListener('online', () => load());
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden)
            load();
    });
    setInterval(() => {
        if (!document.hidden)
            load();
    }, 10000);
}
// Ангиллын цэс / 項目メニュー
function openCategoryMenu(kind, c) {
    if (busy || loading || drafts.size) {
        status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
        return;
    }
    const menu = make('dialog', 'category-menu');
    menu.setAttribute('aria-label', c.name + ' / 項目編集');
    const title = make('h2', '', c.name);
    const rename = make('button', '', '✎ Нэр өөрчлөх / 名前変更');
    const archive = make('button', 'archive-btn', c.archived ? 'Сэргээх / 復元' : 'Архивлах / アーカイブ');
    const cancel = make('button', '', 'Цуцлах / キャンセル');
    rename.onclick = () => {
        menu.close();
        edit(kind, c);
    };
    archive.onclick = () => {
        menu.close();
        if (confirm(c.archived ? 'Ангиллыг сэргээх үү? / 項目を復元しますか？' : 'Архивлах уу? Хуучин дүн үлдэнэ. / アーカイブしますか？過去の金額は残ります。')) {
            categoryPatch(c.id, {
                archived: !c.archived
            });
        }
    };
    cancel.onclick = () => menu.close();
    menu.addEventListener('close', () => menu.remove(), { once: true });
    menu.append(title, rename, archive, cancel);
    document.body.append(menu);
    menu.showModal();
}
function openArchiveList() {
    if (busy || loading || drafts.size) {
        status('Хадгалалт дуусаагүй / 保存完了後に操作してください。');
        return;
    }
    const menu = make('dialog', 'archive-menu');
    menu.setAttribute('aria-label', 'Архив / アーカイブ');
    menu.append(make('h2', '', 'Архивласан ангиллууд / アーカイブ済み項目'));
    const archived = categories.filter(c => c.archived);
    if (archived.length === 0) {
        menu.append(make('p', '', 'Архив хоосон / アーカイブ済み項目はありません。'));
    }
    archived.forEach(c => {
        const row = make('div', 'archive-row');
        const name = make('span', '', c.name);
        const restore = make('button', 'restore-btn', 'Сэргээх / 復元');
        restore.onclick = () => {
            menu.close();
            categoryPatch(c.id, { archived: false });
        };
        row.append(name, restore);
        menu.append(row);
    });
    const close = make('button', 'archive-close', 'Хаах / 閉じる');
    close.onclick = () => menu.close();
    menu.append(close);
    menu.addEventListener('close', () => menu.remove());
    document.body.append(menu);
    menu.showModal();
}
// Автомат хадгалалт / 自動保存
function queueAutoSave(delay = 1000) {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
        autoTimer = null;
        if (!session || !drafts.size)
            return;
        if (busy || loading) {
            queueAutoSave(300);
            return;
        }
        const key = drafts.keys().next().value;
        saveEntry(key.split('|')[1]);
    }, delay);
}
function change(id, field, v, button) {
    const k = draftKey(id);
    const d = { ...drafts.get(k), [field]: v };
    if (v === original(id)[field] && autoSavingKey !== k) {
        delete d[field];
    }
    if (Object.keys(d).length)
        drafts.set(k, d);
    else
        drafts.delete(k);
    button.disabled = !drafts.has(k);
    summary();
    if (!drafts.size)
        document.documentElement.classList.remove('autosave-error');
    status(drafts.size ? 'Хадгалах гэж байна / 自動保存待機中…' : '✓ Өөрчлөлтгүй / 変更なし');
    queueAutoSave();
}
async function saveEntry(id) {
    if (!session || busy || loading)
        return;
    const m = month;
    const k = draftKey(id);
    const g = generation;
    if (!drafts.has(k))
        return;
    const d = { ...drafts.get(k) };
    busy = true;
    autoSavingKey = k;
    let success = false;
    status('Хадгалж байна / 保存中…');
    try {
        const filter = `budget_entries?category_id=eq.${id}&month=eq.${m}-01`;
        let result = await rest(filter, {
            method: 'PATCH',
            body: d,
            prefer: 'return=representation'
        });
        if (!result.length) {
            try {
                result = await rest('budget_entries', {
                    method: 'POST',
                    body: {
                        category_id: id,
                        month: m + '-01',
                        ...d
                    },
                    prefer: 'return=representation'
                });
            }
            catch (e) {
                if (e.status !== 409)
                    throw e;
                result = await rest(filter, {
                    method: 'PATCH',
                    body: d,
                    prefer: 'return=representation'
                });
            }
        }
        if (g !== generation)
            return;
        if (!result.length)
            throw Error('Save failed');
        entries = entries.filter(e => !(e.category_id === id &&
            e.month === m + '-01'));
        entries.push(result[0]);
        const pending = { ...drafts.get(k) };
        for (const field of Object.keys(d)) {
            if (pending[field] === d[field]) {
                delete pending[field];
            }
        }
        if (Object.keys(pending).length) {
            drafts.set(k, pending);
        }
        else {
            drafts.delete(k);
        }
        document.documentElement.classList.remove('autosave-error');
        summary();
        success = true;
        status(drafts.size
            ? 'Хадгалалт үргэлжилж байна / 保存中…'
            : '✓ Автоматаар хадгалагдсан / 自動保存済み');
    }
    catch (e) {
        if (g === generation) {
            document.documentElement.classList.add('autosave-error');
            status(err(e) + ' · Дахин оролдоно уу / 再保存してください。');
        }
    }
    finally {
        busy = false;
        autoSavingKey = null;
        document.querySelectorAll('.save-row').forEach(b => {
            b.disabled = !drafts.has(draftKey(b.dataset.id));
        });
        if (success && drafts.size && autoTimer === null) {
            queueAutoSave();
        }
    }
}
window.addEventListener('online', () => {
    if (drafts.size)
        queueAutoSave();
});
window.addEventListener('beforeunload', e => {
    if (drafts.size) {
        e.preventDefault();
        e.returnValue = '';
    }
});
(async () => {
    wire();
    try {
        document.documentElement.dataset.theme = localStorage.getItem('my-money-theme') || 'light';
        const s = JSON.parse(localStorage.getItem(STORE) || 'null');
        if (s?.access_token && s?.refresh_token) {
            session = s;
            remember = true;
            await load(true);
            if (session && $('budget').hidden) {
                const msg = $('status').textContent;
                clearSession();
                status(msg);
            }
        }
    }
    catch {
        clearSession();
    }
    if ('serviceWorker' in navigator)
        navigator.serviceWorker.register('./sw.js').catch(() => {
        });
})();
