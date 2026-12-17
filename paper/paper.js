'use strict';
const $ = id => document.getElementById(id);
function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
}
function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(ns, 'use');
    use.setAttribute('href', 'icons.svg#' + name);
    svg.append(use);
    return svg;
}
document.querySelectorAll('[data-icon]').forEach(n => n.prepend(icon(n.dataset.icon)));
let timer;
function message(text) {
    clearTimeout(timer);
    $('toast').hidden = false;
    $('toast').textContent = text;
    timer = setTimeout(() => $('toast').hidden = true, 3800);
}
function get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}
function theme(value) {
    document.documentElement.dataset.theme = value;
    $('theme').replaceChildren(icon(value === 'dark' ? 'sun' : 'moon'));
}
theme(get('cxy-theme') === 'light' ? 'light' : 'dark');
$('theme').onclick = () => {
    theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    try { localStorage.setItem('cxy-theme', document.documentElement.dataset.theme); } catch {}
};
function drawer(open) {
    document.body.classList.toggle('open', open);
    $('shade').hidden = !open;
    $('menu').setAttribute('aria-expanded', open);
    document.querySelector('main').inert = document.querySelector('header').inert = open;
    if (open) $('close').focus();
}
$('menu').onclick = () => drawer(true);
$('close').onclick = $('shade').onclick = () => drawer(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') drawer(false); });
matchMedia('(max-width:820px)').addEventListener('change', () => drawer(false));
$('manage').onclick = $('settings').onclick = () => {
    drawer(false);
    report();
    $('prefs').showModal();
};
$('dismiss').onclick = () => $('prefs').close();

// Login requires the current credential from the relay.
const api = 'https://xuanyu-paper-sync-6d785c6.chuxuanyu07.workers.dev';
const salt = 'cxy-paper-2026-v1-' + location.hostname;
const bytes = new TextEncoder();
const hex = a => Array.from(new Uint8Array(a), n => n.toString(16).padStart(2,'0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(h => parseInt(h,16)));
let token, vault, book = {}, lastBackup;
const queue = new Map(), busy = new Set(), writes = new Map();
const hasNote = item => Boolean(item?.note?.trim());
function entry(id) {
    return book[id] ||= {note:'',read:false,saved:false,rev:0};
}
const base64 = s => Uint8Array.from(atob(s),x => x.charCodeAt(0));
const decoder = new TextDecoder();
async function readJSON(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(),7000);
    try {
        const result = await fetch(url,{cache:'no-cache',credentials:'omit',signal:ctrl.signal});
        if (!result.ok) throw Error('network');
        return await result.json();
    } finally { clearTimeout(timer); }
}
async function readArchive(archiveKey) {
    const keys = new Map();
    async function openArchiveKey(version) {
        if (keys.has(version)) return keys.get(version);
        if (![1,2].includes(version)) throw Error('Unknown archive version');
        const wrapped = unhex(version === 1 ? (await readJSON('vault.json')).key : archiveKey);
        const raw = await crypto.subtle.decrypt({
            name:'AES-GCM',iv:wrapped.slice(0,12),additionalData:bytes.encode('paper-private-key-v' + version)
        },vault,wrapped.slice(12));
        const secret = await crypto.subtle.importKey('pkcs8',raw,{name:'RSA-OAEP',hash:'SHA-256'},false,['unwrapKey']);
        keys.set(version,secret);
        return secret;
    }
    const requests = [readJSON('issues.json')];
    if (location.hostname === 'chuxuanyu07.github.io') {
        requests.push(readJSON('https://raw.githubusercontent.com/chuxuanyu07/chuxuanyu07.github.io/main/paper/issues.json?v=' + Math.floor(Date.now()/300000)));
    }
    const results = await Promise.allSettled(requests);
    const archive = new Map();
    for (const item of results) {
        if (item.status === 'fulfilled') for (const d of item.value) archive.set(d.date,d);
    }
    if (!archive.size) throw Error('network');
    if (results[1]?.status === 'rejected') message('暂时无法检查最新一期，已打开站内存档。');
    const feed = [], seen = new Set();
    for (const date of [...archive.keys()].sort().reverse()) {
        const day = archive.get(date);
        const secret = await openArchiveKey(day.keyId || 1);
        const key = await crypto.subtle.unwrapKey('raw',base64(day.key),secret,{name:'RSA-OAEP'},{name:'AES-GCM'},false,['decrypt']);
        const payload = base64(day.data);
        const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:payload.slice(0,12),additionalData:bytes.encode(day.date)},key,payload.slice(12));
        const issue = JSON.parse(decoder.decode(plain));
        issue.papers = issue.papers.filter(p => !seen.has(p.id) && seen.add(p.id));
        if (issue.papers.length) feed.push(issue);
    }
    return feed;
}

// The relay only indexes opaque identifiers, encrypted records and revision numbers.
async function opaque(id) {
    return hex(await crypto.subtle.digest('SHA-256',bytes.encode('paper-index-v1:' + indexKey + ':' + id)));
}
async function unpack(row) {
    const data = unhex(row.note);
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:bytes.encode('paper-record-v1:' + row.id)},vault,data.slice(12));
    const item = JSON.parse(decoder.decode(plain));
    if (await opaque(item.id) !== row.id) throw Error('identifier');
    return {...item,rev:row.rev};
}
async function pushChange(id,change) {
    const slot = await opaque(id);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const payload = bytes.encode(JSON.stringify({id,note:change.note,read:change.read,saved:change.saved}));
    const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes.encode('paper-record-v1:' + slot)},vault,payload);
    const result = await request('/record',{id:slot,rev:change.rev,note:hex(iv) + hex(data)});
    if (result.conflict) result.conflict = await unpack(result.conflict);
    return result;
}
async function library(loaded) {
    const data = loaded || await request('/library');
    const feed = await readArchive(data.archiveKey);
    const entries = await Promise.all(Object.values(data.records).map(unpack));
    const records = Object.fromEntries(entries.map(item => [item.id,item]));
    return {...data,records,feed};
}
async function request(path, body, auth = token) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),path === '/logout' ? 3000 : 15000);
    try {
        const r = await fetch(api + path,{
            method:body ? 'POST' : 'GET',
            headers:{...(auth ? {Authorization:auth} : {}), ...(body ? {'Content-Type':'application/json'} : {})},
            body:body && JSON.stringify(body),credentials:'omit',redirect:'error',
            cache:'no-store',signal:controller.signal,keepalive:path === '/logout' || (path === '/record' && body.note.length < 60000)
        });
        if (r.status === 401 && token && auth === token && token.startsWith('Session ') && path !== '/logout') {
            expireTab();
        }
        if (!r.ok) throw Error(String(r.status));
        return await r.json();
    } finally { clearTimeout(timer); }
}
const cached = new Set();
function unsaved() { return [...queue.keys()].some(id => !cached.has(id)); }
function report() {
    $('pending').hidden = !queue.size;
    $('pending').textContent = busy.size ? '保存中…' : queue.size + ' 条记录待同步，点此重试';
    $('syncstate').textContent = (queue.size ? '待同步 ' + queue.size + ' 条' : '网页端已保存') + '\n' +
        (lastBackup ? 'Mac 最近写入时间 ' + new Date(lastBackup).toLocaleString() : '等待 Mac 首次同步');
}
function status(id,text) {
    const field = document.getElementById('status-' + id);
    if (field) field.textContent = text;
    report();
}
const prefix = 'paper-draft-v1:';
async function cacheDraft(id, change) {
    try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes.encode(id)},vault,bytes.encode(JSON.stringify(change)));
        if (queue.get(id) === change) {
            localStorage.setItem(prefix + id,hex(iv) + hex(data));
            cached.add(id);
        }
    } catch { if (queue.has(id)) status(id,'本机无法暂存，请保持页面打开直到同步成功'); }
}
async function recover() {
    try {
        for (const k of Object.keys(localStorage).filter(s => s.startsWith(prefix))) {
            const id = k.slice(prefix.length);
            if (!/^\d{4}\.\d{4,5}$/.test(id)) continue;
            const raw = get(k);
            const data = await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(raw.slice(0,24)),additionalData:bytes.encode(id)},vault,unhex(raw.slice(24)));
            const change = JSON.parse(new TextDecoder().decode(data));
            cached.add(id);
            queue.set(id,change);
            book[id] = {...change};
        }
    } catch { message('当前浏览器中有暂存记录无法读取。'); }
}
function save(id) {
    cached.delete(id);
    const change = {...entry(id)};
    queue.set(id,change);
    cacheDraft(id,change);
    counts();
    clearTimeout(writes.get(id));
    writes.set(id,setTimeout(() => flush(id),450));
    status(id,'正在保存…');
}
function mergeConflict(local,remote) {
    const same = local.note === remote.note;
    return {
        note: same ? local.note : [remote.note,local.note].filter(Boolean).join('\n\n—— 另一设备的编辑 ——\n\n'),
        saved:remote.saved || local.saved,read:remote.read || local.read,rev:remote.rev
    };
}
async function flush(id) {
    if (!queue.has(id) || busy.has(id)) return;
    busy.add(id);
    report();
    try {
        while (queue.has(id)) {
            const change = queue.get(id);
            const result = await pushChange(id,change);
            if (result.conflict) {
                const merged = mergeConflict(entry(id),result.conflict);
                if (merged.note.length > 24000) throw Error('merge too long');
                book[id] = merged;
                const field = $('note-' + id);
                if (field) field.value = merged.note;
                message('检测到其他设备的编辑，已合并保留。');
                counts();
                if (merged.note === result.conflict.note && merged.saved === result.conflict.saved && merged.read === result.conflict.read) {
                    queue.delete(id);
                    try { localStorage.removeItem(prefix + id); } catch {}
                    status(id,'已保存，Mac 将自动同步');
                    continue;
                }
                save(id);
                continue;
            }
            entry(id).rev = result.rev;
            if (queue.get(id) !== change) {
                queue.get(id).rev = result.rev;
                cacheDraft(id,queue.get(id));
            } else {
                queue.delete(id);
                try { localStorage.removeItem(prefix + id); } catch {}
                status(id,'已保存，Mac 将自动同步');
            }
        }
    } catch { status(id,'未同步，请检查网络后重试'); }
    finally { busy.delete(id); report(); }
}
function retry() { return Promise.all([...queue.keys()].map(flush)); }
$('pending').onclick = () => queue.size ? retry() : $('refresh').click();
window.addEventListener('online',retry);
window.addEventListener('beforeunload',e => {
    if (unsaved()) { e.preventDefault(); e.returnValue = true; }
});
document.addEventListener('visibilitychange',() => { if (document.hidden) retry(); });
setInterval(retry,20000);
// Authentication and data encryption have separate lifetimes. A password change
// only rewraps the original material, preserving record IDs and the Mac client.
let indexKey;
async function derive(password, loginSalt) {
    const key = await crypto.subtle.importKey('raw',bytes.encode(password),'PBKDF2',false,['deriveBits']);
    const context = loginSalt ? salt + '/login/' + loginSalt : salt;
    return new Uint8Array(await crypto.subtle.deriveBits({
        name:'PBKDF2',hash:'SHA-256',iterations:600000,salt:bytes.encode(context)
    },key,512));
}
const dataKey = material => crypto.subtle.importKey('raw',material.slice(32),'AES-GCM',false,['encrypt','decrypt']);
function wrapOptions(iv) {
    return {name:'AES-GCM',iv,additionalData:bytes.encode('paper-login-v1:' + location.hostname)};
}
async function openKeys(material, wrapped) {
    if (wrapped === null) return material;
    const data = unhex(wrapped);
    const raw = await crypto.subtle.decrypt(wrapOptions(data.slice(0,12)),await dataKey(material),data.slice(12));
    if (raw.byteLength !== 64) throw Error('Invalid key');
    return new Uint8Array(raw);
}
// The tab has the random session token and a separate key. The relay has
// the token hash and an encrypted envelope, never the tab's decryption key.
const tabKey = 'cxy.papers.tab.v1';
const tabOptions = iv => ({name:'AES-GCM',iv,additionalData:bytes.encode(tabKey + ':' + location.origin)});
function forgetTab() {
    try { sessionStorage.removeItem(tabKey); } catch {}
}
function readTab() {
    try {
        const raw = sessionStorage.getItem(tabKey);
        if (raw && /^[a-f0-9]{128}$/.test(raw)) return unhex(raw);
    } catch {}
    return null;
}
async function useKeys(keys) {
    indexKey = hex(keys.slice(0,32));
    vault = await dataKey(keys);
}
async function rememberTab(keys) {
    const random = crypto.getRandomValues(new Uint8Array(64));
    const auth = hex(random.slice(0,32));
    const id = hex(await crypto.subtle.digest('SHA-256',bytes.encode(auth)));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(tabOptions(iv),await dataKey(random),keys);
    const session = await request('/session',{id,wrapped:hex(iv)+hex(encrypted)});
    sessionStorage.setItem(tabKey,hex(random));
    token = 'Session ' + auth;
    scheduleExpiry(session.expires);
}
let expiryTimer;
function scheduleExpiry(expires) {
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(expireTab,Math.max(0,expires-Date.now()));
}
function expireTab() {
    forgetTab();
    if (unsaved()) {
        $('pending').hidden = false;
        $('pending').textContent = '登录已过期，正在暂存笔记。若无法保存，请先导出备份。';
        expiryTimer = setTimeout(expireTab,2000);
        return;
    }
    location.reload();
}
async function resumeTab(random) {
    const auth = 'Session ' + hex(random.slice(0,32));
    const data = await request('/library',null,auth);
    if (!data.session) throw Error('401');
    const sealed = unhex(data.session.wrapped);
    const keys = await crypto.subtle.decrypt(tabOptions(sealed.slice(0,12)),
        await dataKey(random),sealed.slice(12));
    await useKeys(new Uint8Array(keys));
    token = auth;
    scheduleExpiry(data.session.expires);
    return library(data);
}
async function unlock(password) {
    const info = await request('/auth',null,null);
    const material = await derive(password,info.salt);
    const auth = 'Bearer ' + hex(material.slice(0,32));
    const data = await request('/library',null,auth);
    const keys = await openKeys(material,data.wrapped);
    await useKeys(keys);
    token = auth;
    const result = await library(data);
    try {
        await rememberTab(keys);
    } catch {
        forgetTab();
        message('未能保留本次登录，刷新后需要重新输入密码。');
    }
    return result;
}
const change = $('change');
function resetChange() {
    change.reset();
    $('change-message').textContent = '';
}
$('prefs').addEventListener('close',resetChange);
$('change-panel').addEventListener('toggle',() => {
    if (!$('change-panel').open) resetChange();
});
change.onsubmit = async e => {
    e.preventDefault();
    const old = $('current-password').value;
    const next = $('new-password').value;
    const report = msg => { $('change-message').textContent = msg; };
    if (next !== $('repeat-password').value) return report('两次输入的新密码不一致。');
    if (next === old) return report('新密码与当前密码相同。');
    if (next.trim().length < 15) return report('新密码至少需要 15 个字符。');
    if (queue.size || busy.size) return report('请先等笔记同步完成。');
    const submit = $('change-submit');
    submit.disabled = true;
    $('dismiss').disabled = true;
    let submitted = false;
    report('正在验证当前密码…');
    try {
        const info = await request('/auth',null,null);
        const material = await derive(old,info.salt);
        const currentAuth = 'Bearer ' + hex(material.slice(0,32));
        let wrapped;
        try {
            ({wrapped} = await request('/library',null,currentAuth));
        } catch (error) {
            if (error.message !== '401') throw error;
            $('current-password').value = '';
            return report('当前密码不正确。');
        }
        const activeKeys = await openKeys(material,wrapped);
        const newSalt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const replacement = await derive(next,newSalt);
        const newToken = hex(replacement.slice(0,32));
        const verifier = hex(await crypto.subtle.digest('SHA-256',bytes.encode(newToken)));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt(wrapOptions(iv),await dataKey(replacement),activeKeys);
        const sealed = hex(iv) + hex(data);
        const check = await openKeys(replacement,sealed);
        if (hex(check) !== hex(activeKeys)) throw Error('Key verification failed');
        submitted = true;
        const result = await request('/password',{verifier,salt:newSalt,wrapped:sealed},currentAuth);
        if (!result.ok) throw Error('Update failed');
        change.reset();
        forgetTab();
        history.replaceState(null,'',location.pathname + location.search + '#password-changed');
        location.reload();
    } catch (err) {
        if (err.message === '401' || err.message === '409') {
            report('登录已失效，请刷新并重新登录。');
        } else {
            report(submitted ? '未能确认修改结果。请刷新后先尝试新密码。' : '未修改密码，请检查网络后重试。');
        }
    } finally {
        submit.disabled = false;
        $('dismiss').disabled = false;
    }
};
$('prefs').addEventListener('cancel',e => { if ($('change-submit').disabled) e.preventDefault(); });
if (location.hash === '#password-changed') {
    history.replaceState(null,'',location.pathname + location.search);
    $('error').textContent = '密码已更新，请用新密码登录。';
    $('error').className = 'success';
}
async function signIn(saved) {
    $('submit').disabled = true;
    $('error').className = '';
    $('error').textContent = '正在验证…';
    try {
        const data = await (saved ? resumeTab(saved) : unlock($('password').value));
        book = data.records;
        lastBackup = data.backup;
        await recover();
        $('gate').hidden = true;
        document.body.classList.remove('locked');
        document.querySelector('.workspace').hidden = false;
        display(data.feed);
        retry();
        report();
    } catch (error) {
        token = vault = indexKey = null;
        clearTimeout(expiryTimer);
        if (error.message === '401' || error.name === 'OperationError') {
            forgetTab();
            $('error').textContent = saved ? '登录已失效，请重新输入密码。' : '密码不正确，请重试。';
        } else {
            $('error').textContent = '暂时无法连接论文库，请稍后刷新重试。';
        }
    } finally {
        $('password').value = '';
        $('submit').disabled = false;
        $('login').hidden = false;
        $('resuming').hidden = true;
    }
}
$('login').onsubmit = e => {
    e.preventDefault();
    if (!$('submit').disabled) signIn(null);
};
$('refresh').onclick = async () => {
    try {
        await retry();
        if (queue.size) return report();
        const data = await library();
        if (queue.size) return;
        book = data.records;
        lastBackup = data.backup;
        display(data.feed);
        report();
    } catch { $('syncstate').textContent = '同步失败，请检查网络。'; }
};
$('logout').onclick = async () => {
    if (unsaved()) { $('syncstate').textContent = '正在加密暂存，请稍后退出。'; return; }
    if (queue.size && !confirm('部分记录已加密暂存在此设备，下次登录后继续同步。现在退出？')) return;
    forgetTab();
    clearTimeout(expiryTimer);
    $('prefs').close();
    document.body.classList.add('locked');
    document.querySelector('.workspace').hidden = true;
    if (token?.startsWith('Session ')) await request('/logout',{}).catch(() => {});
    token = vault = indexKey = null;
    location.reload();
};
$('export').onclick = () => {
    const data = JSON.stringify({version:1,records:book,issues},null,2);
    const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const a = el('a');
    a.download = 'papers-' + new Date().toISOString().slice(0,10) + '.json';
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),5000);
};
const dailyIds = new Set();
let issues = [], papers = [], view = 'today', results = [], shown = 0;
const views = {
    today:['每日选读','newspaper', p => dailyIds.has(p.id)],
    all:['全部论文','library', () => true],
    saved:['我的收藏','bookmark', p => book[p.id]?.saved],
    notes:['我的笔记','notebook-pen', p => hasNote(book[p.id])],
    read:['已读','book-open', p => book[p.id]?.read]
};
function counts() {
    for (const [name, [,,test]] of Object.entries(views)) {
        if ($('n-' + name)) $('n-' + name).textContent = papers.filter(test).length;
    }
}
function navRow(name, title, symbol, n) {
    const a = el('a','row');
    a.href = '#' + name;
    a.dataset.view = name;
    const count = el('small','',String(n));
    count.id = 'n-' + name;
    a.append(icon(symbol),title,count);
    a.onclick = () => { if (view === name) navigate(); };
    $('nav').append(a);
}
function navigate() {
    drawer(false);
    const name = location.hash.slice(1);
    view = Object.hasOwn(views,name) || issues.some(d => d.date === name) ? name : 'today';
    $('nav').querySelectorAll('a').forEach(a => {
        if (a.dataset.view === view) a.setAttribute('aria-current','page');
        else a.removeAttribute('aria-current');
    });
    $('query').value = $('topic').value = '';
    window.scrollTo(0,0);
    render();
}
window.addEventListener('pageshow',e => { if (e.persisted) location.reload(); });
window.addEventListener('hashchange', () => { if (issues.length) navigate(); });
function link(name,url,symbol) {
    const a = el('a','',name);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (symbol) a.append(icon(symbol));
    return a;
}
function card(p) {
    const node = el('article');
    const tags = el('div','tags');
    tags.append(...p.tags.map(t => el('span','',t)), el('small','',p.date + ' · ' + p.id));
    const title = el('h3');
    const abs = 'https://arxiv.org/abs/' + p.id;
    title.append(link(p.title,abs));
    const authors = p.authors.split(', ');
    const short = authors.length > 5 ? authors.slice(0,4).join(', ') + ' 等 ' + authors.length + ' 人' : p.authors;
    node.append(tags,title,el('p','by',short));
    const brief = p.brief || p.translation;
    node.append(el('p','brief',brief || p.excerpt));
    if (brief || short !== p.authors) {
        const more = el('details');
        const label = [brief && '摘要原句', short !== p.authors && '全部作者'].filter(Boolean).join('与');
        more.append(el('summary','',(p.translation && !p.brief ? '机译 · ' : '') + label));
        if (brief) more.append(el('p','',p.excerpt));
        if (short !== p.authors) more.append(el('p','',p.authors));
        node.append(more);
    }
    const bar = el('div','actions');
    bar.append(link('arXiv',abs,'arrow-up-right'),link('PDF','https://arxiv.org/pdf/' + p.id,'file-text'));
    function toggle(field, on, off, symbol) {
        const b = el('button');
        function update() {
            const active = !!book[p.id]?.[field];
            b.setAttribute('aria-pressed',active);
            b.replaceChildren(icon(active ? (field === 'read' ? 'check' : 'bookmark-check') : symbol),active ? on : off);
        }
        update();
        b.onclick = () => {
            const item = entry(p.id);
            item[field] = !item[field];
            save(p.id);
            update();
            if (!item[field] && view === field) render();
        };
        bar.append(b);
    }
    toggle('read','已读','读完','book-open');
    toggle('saved','已收藏','收藏','bookmark');
    const edit = el('button');
    const box = el('div','note');
    const area = el('textarea');
    area.maxLength = 12000;
    area.value = book[p.id]?.note || '';
    area.placeholder = '记下想法、疑问或值得复现的细节…';
    area.id = 'note-' + p.id;
    const label = el('label','','我的笔记');
    label.htmlFor = area.id;
    const status = el('div','save',queue.has(p.id) ? '待同步' : '自动保存 · 同步到 Mac');
    status.id = 'status-' + p.id;
    const preview = el('p');
    function show(open) {
        edit.setAttribute('aria-expanded',open);
        edit.replaceChildren(icon('pencil-line'), open ? '收起' : '笔记');
        box.hidden = !open && !hasNote(book[p.id]);
        preview.textContent = area.value;
        box.replaceChildren(...(open ? [label,area,status] : [el('strong','','我的笔记'),preview]));
        if (open) {
            area.value = book[p.id]?.note || '';
            area.focus();
        }
    }
    area.oninput = () => {
        entry(p.id).note = area.value;
        save(p.id);
    };
    edit.onclick = () => {
        const open = edit.getAttribute('aria-expanded') !== 'true';
        show(open);
        if (!open && view === 'notes' && !hasNote(book[p.id])) render();
    };
    show(false);
    bar.append(edit);
    node.append(bar,box);
    return node;
}
function more() {
    const batch = results.slice(shown,shown + 16);
    $('list').append(...batch.map(card));
    shown += batch.length;
    $('more').hidden = shown >= results.length;
}
$('more').onclick = more;
function render() {
    const query = $('query').value.toLowerCase().trim();
    const topic = $('topic').value;
    const scope = query && view === 'today' ? 'all' : view;
    const [heading,,test] = views[scope] || ['时间归档',null,p => p.date === scope];
    $('heading').textContent = heading;
    $('date').textContent = scope === 'today' ? issues[0]?.date || '' : views[scope] ? '' : scope;
    results = papers.filter(p => test(p) && (!topic || p.tags.includes(topic)) && (!query ||
        [p.title,p.authors,p.id,p.brief,p.translation,p.excerpt,...p.tags,book[p.id]?.note].join(' ').toLowerCase().includes(query)));
    const hint = {notes:'点击论文下的「笔记」开始记录',saved:'点击「收藏」把论文放到这里',read:'读完后点击「读完」做标记'};
    $('info').textContent = results.length ? results.length + ' 篇' + (scope === 'today' ? ' · 按研究方向匹配度排序' : '') :
        (query || topic ? '没有匹配的论文，试试其他关键词或方向。' : hint[scope] || '暂无论文');
    shown = 0;
    $('list').replaceChildren();
    more();
}
$('query').oninput = $('topic').onchange = render;

function display(data) {
    issues = data;
    // Keep older, longer issues in the archive. Only explicit additions extend the daily view.
    const latest = issues[0];
    dailyIds.clear();
    for (const paper of latest?.papers.slice(0, latest.dailyCount ?? 3) || []) dailyIds.add(paper.id);
    papers = issues.flatMap(d => d.papers.map(p => ({...p,date:d.date})));
    $('nav').replaceChildren();
    for (const [name,[title,symbol]] of Object.entries(views)) navRow(name,title,symbol,0);
    counts();
    $('nav').append(el('h2','subhead','时间归档'));
    issues.forEach(d => navRow(d.date,d.date,'calendar-days',d.papers.length));
    $('topic').options.length = 1;
    for (const t of new Set(papers.flatMap(p => p.tags))) $('topic').add(new Option(t,t));
    navigate();
}

const savedTab = readTab();
if (savedTab) {
    $('resuming').hidden = false;
    signIn(savedTab);
} else {
    $('login').hidden = false;
}
