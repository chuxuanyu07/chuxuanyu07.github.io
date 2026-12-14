'use strict';
const $ = (selector, node=document) => node.querySelector(selector);
const all = (selector, node=document) => Array.from(node.querySelectorAll(selector));
const root = document.documentElement;

// Plain text only, including snippets from the search index.
function setMixedText(element, value) {
  let cursor=0;
  element.replaceChildren();
  mixedSpacing((a,b,insert)=>{
    if (a>cursor) element.append(value.slice(cursor,a));
    if (insert) {
      const gap=document.createElement('span');
      gap.className='mix-gap';
      gap.textContent=' ';
      element.append(gap);
    }
    cursor=b;
  }).text(value);
  element.append(value.slice(cursor));
}
const label = (el, value) => {
  el.title = value;
  el.setAttribute('aria-label',value);
};
const theme = $('#theme');
function setTheme(name) {
  root.dataset.theme = name;
  label(theme, name === 'dark' ? '切换到浅色模式' : '切换到深色模式');
}
setTheme(root.dataset.theme);
theme.onclick = () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  try {localStorage.setItem('cxy-theme',root.dataset.theme)} catch {}
};

const sidebar = $('#sidebar');
const openerButton = $('#open-nav');
const narrow = matchMedia('(max-width:820px)');
function showNav(open) {
  document.body.classList.toggle('show-nav',open);
  $('#overlay').hidden = !open;
  $('#main').inert = $('.mast').inert = open;
  openerButton.setAttribute('aria-expanded',String(open));
  if (open) $('#close-nav').focus();
}
openerButton.onclick = () => showNav(true);
$('#close-nav').onclick = $('#overlay').onclick = () => {
  showNav(false);
  openerButton.focus();
};
narrow.addEventListener('change', ()=>showNav(false));
sidebar.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  if (narrow.matches) showNav(false);
  if (link.href===location.href) window.scrollTo(0,0);
});

if ($('#articles')) {
  const folders = all('.folder');
  const fold = $('#fold');
  function expand(folder, open) {
    $('ul',folder).hidden = !open;
    $('button',folder).setAttribute('aria-expanded',String(open));
    folder.classList.toggle('closed',!open);
    const closed = folders.every(f=>f.classList.contains('closed'));
    fold.classList.toggle('closed',closed);
    label(fold,closed ? '展开全部分类' : '折叠全部分类');
  }
  folders.forEach(folder=>{
    if (all('li',folder).length>6) expand(folder,false);
    $('button',folder).onclick=()=>expand(folder,$('ul',folder).hidden);
    $('a',folder).onclick=()=>expand(folder,true);
  });
  fold.onclick=()=>{
    const open=fold.classList.contains('closed');
    folders.forEach(f=>expand(f,open));
  };

  const list = $('#articles');
  const entries = all('.entry',list);
  const feed = $('.feed');
  const order = $('#order');
  let compact = false, reverse = false;
  function render() {
    let filter;
    try { filter=decodeURIComponent(location.hash.slice(1)); } catch { filter=''; }
    const archive = filter === 'archive';
    const selected = entries.filter(e=>
      'topic='+e.dataset.topic===filter || JSON.parse(e.dataset.tags).some(t=>'tag='+t===filter));
    if (!archive && !selected.length) filter='';
    const items = selected.length ? selected : entries.slice();
    if (reverse) items.reverse();
    setMixedText($('#heading'), archive ? '时间归档' : filter ? filter.slice(filter.indexOf('=')+1) : reverse ? '全部文章' : '最新文章');
    all('[data-filter]').forEach(el=>{
      if (el.dataset.filter===filter) {
        el.setAttribute('aria-current','page');
        if (el.closest('.folder')) expand(el.closest('.folder'),true);
      }
      else el.removeAttribute('aria-current');
    });
    feed.classList.toggle('slim',archive||compact);
    feed.classList.toggle('archive',archive);
    $('#preview').setAttribute('aria-pressed',String(!compact));
    $('#compact').setAttribute('aria-pressed',String(compact));
    order.classList.toggle('reverse',reverse);
    $('span',order).textContent = reverse ? '最早优先' : '最新优先';
    label(order,reverse ? '切换为最新优先' : '切换为最早优先');
    let year;
    list.replaceChildren();
    for (const e of items) {
      if (archive && year!==e.dataset.year) {
        const group=document.createElement('h2');
        year=group.textContent=e.dataset.year;
        group.className='year';
        list.append(group);
      }
      list.append(e);
    }
  }
  $('#compact').onclick = ()=>{compact=true;render()};
  $('#preview').onclick = ()=>{compact=false;render()};
  order.onclick = ()=>{reverse=!reverse;render()};
  window.addEventListener('hashchange',()=>{ render();window.scrollTo(0,0) });
  render();
}

const finder = $('#finder');
const query = $('input',finder);
const matches = $('#matches');
let corpus;
if(!/Mac|iPhone|iPad/.test(navigator.platform)) $('kbd').textContent='Ctrl K';
function drawMatches() {
  if (!corpus) return;
  const key = query.value.trim().toLowerCase();
  const words = key.split(/\s+/);
  matches.replaceChildren();
  for (const p of corpus) {
    const text = [p.title,p.tags.join(' '),p.topic,p.date,p.description,p.text].join(' ').toLowerCase();
    if (!words.every(word=>text.includes(word))) continue;
    const row=document.createElement('a');
    row.href=p.url;
    setMixedText(row,p.title);
    const line=document.createElement('small');
    const i=p.text.toLowerCase().indexOf(words[0]);
    setMixedText(line,key && i>=0 ? (i>18?'…':'')+p.text.slice(Math.max(i-18,0),i+42)+'…' : p.date+' · '+p.topic);
    row.append(line);
    matches.append(row);
  }
  if(!matches.children.length) matches.innerHTML='<p>没有找到匹配的文章，试试其他关键词。</p>';
}
async function openFinder() {
  showNav(false);
  finder.showModal();
  query.focus();
  query.select();
  if(!corpus){
    matches.innerHTML='<p>正在加载文章…</p>';
    try{
      const response = await fetch(root.dataset.root+'assets/search.json');
      if (!response.ok) throw new Error();
      corpus=await response.json();
    }catch{
      matches.innerHTML='<p>未能加载索引，请重新打开搜索。</p>';
      return;
    }
  }
  drawMatches();
}
$('#open-search').onclick=openFinder;
$('#close-search').onclick=()=>finder.close();
finder.addEventListener('click',e=>{if(e.target===finder || e.target.closest('a'))finder.close()});
query.oninput=drawMatches;
document.addEventListener('keydown', e=>{
  if (e.isComposing) return;
  if ((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
    e.preventDefault();
    if(finder.open) finder.close();
    else openFinder();
  } else if (e.key==='Escape' && !$('#overlay').hidden) $('#close-nav').click();
  else if(finder.open) {
    const results=all('a',matches);
    const i=results.indexOf(document.activeElement);
    if (e.key==='Enter' && document.activeElement===query) {e.preventDefault();results[0]?.click()}
    if (e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      (results[i+(e.key==='ArrowDown'?1:-1)]||query).focus();
    }
  }
});

const toTop=$('#to-top');
const progress=$('#progress');
const sections=all('.outline a').map(a=>[a,document.getElementById(decodeURIComponent(a.hash.slice(1)))]).filter(pair=>pair[1]);
toTop.onclick=()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
function track() {
  toTop.hidden=scrollY<420;
  if (!progress) return;
  const limit=Math.max(1,root.scrollHeight-innerHeight);
  progress.style.transform='scaleX('+Math.min(1,scrollY/limit)+')';
  const current=sections.filter(([a,node])=>node.getBoundingClientRect().top<=135).pop()||sections[0];
  if (current && !current[0].classList.contains('here')) {
    $('.outline .here')?.classList.remove('here');
    current[0].classList.add('here');
    const pos=current[0].getBoundingClientRect();
    if (!narrow.matches && (pos.top<90||pos.bottom>innerHeight-10)) sidebar.scrollTop+=pos.top-innerHeight/2;
  }
}
addEventListener('scroll',track,{passive:true});
addEventListener('resize',track);
addEventListener('load',track);
track();
