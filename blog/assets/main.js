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
const picker = $('.theme-picker');
const choices = all('#themes button');
function setTheme(name) {
    const selected = choices.find(item => item.dataset.choice === name) || choices[0];
    root.dataset.theme = selected.dataset.choice;
    for (const item of choices) item.setAttribute('aria-pressed', String(item === selected));
    label(theme, '切换主题，当前为' + selected.textContent.trim());
}
function showThemes(open) {
    $('#themes').hidden = !open;
    theme.setAttribute('aria-expanded', String(open));
    if (open) $('[aria-pressed="true"]', picker).focus();
}
setTheme(root.dataset.theme);
theme.onclick = () => showThemes($('#themes').hidden);
for (const item of choices) {
    item.onclick = () => {
        setTheme(item.dataset.choice);
        try { localStorage.setItem('cxy-blog-theme', root.dataset.theme); } catch {}
        showThemes(false);
        theme.focus({preventScroll:true});
    };
}
picker.addEventListener('keydown', e => {
    if ($('#themes').hidden) return;
    if (e.key === 'Escape') {
        showThemes(false);
        theme.focus();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const index = choices.indexOf(document.activeElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        choices[(index + step + choices.length) % choices.length].focus();
    }
});
for (const type of ['pointerdown', 'focusin']) {
    document.addEventListener(type, e => {
        if (!$('#themes').hidden && !picker.contains(e.target)) showThemes(false);
    });
}
addEventListener('storage', e => {
    if (e.key === 'cxy-blog-theme') setTheme(e.newValue);
});
addEventListener('pageshow', e => {
    if (e.persisted) {
        showThemes(false);
        try { setTheme(localStorage.getItem('cxy-blog-theme')); } catch {}
    }
});

const sidebar = $('#sidebar');
const openerButton = $('#open-nav');
const narrow = matchMedia('(max-width:820px)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const menu=$('.tree, .outline', sidebar);
const homeTree=menu.classList.contains('tree');
const firstRow=menu.firstElementChild;
const rootRows=all(homeTree ? '.folder > .row' : '.toc > li > a', menu);

// Reserve all top-level rows before sizing an open list. If the rows alone
// fill the viewport, the middle navigation also scrolls, never the footer.
function sizeLists() {
  if (!menu.clientHeight) return;
  const occupied=firstRow.getBoundingClientRect().height + parseFloat(getComputedStyle(firstRow).marginBottom)
    + rootRows.reduce((height,row)=>height+row.getBoundingClientRect().height+
      parseFloat(getComputedStyle(row.parentElement).marginTop),0);
  const rem=parseFloat(getComputedStyle(root).fontSize);
  const available=Math.floor(menu.clientHeight-occupied-(homeTree ? .875*rem : 0));
  const fallback=Math.min(17.5*rem,Math.floor(menu.clientHeight*.48));
  const space=available>=3*rem ? available : fallback;
  menu.style.setProperty('--list-space',space+'px');
}
const menuObserver=new ResizeObserver(sizeLists);
for (const element of [menu,firstRow,...rootRows]) menuObserver.observe(element);
sizeLists();

function revealBranch(link, room, smooth=true) {
  if (!link || !menu.clientHeight) return;
  const behavior=smooth && !reduceMotion.matches ? 'smooth' : 'instant';
  function reveal(container,node,space) {
    if (container.scrollHeight<=container.clientHeight) return;
    const rect=node.getBoundingClientRect();
    const offset=rect.top-container.getBoundingClientRect().top;
    const needed=Math.min(container.clientHeight,Math.max(rect.height,space));
    if (offset<0 || offset+needed>container.clientHeight) {
      const inset=Math.min(container.clientHeight/4,container.clientHeight-needed);
      container.scrollTo({top:container.scrollTop+offset-inset,behavior});
    }
  }
  const sublist=link.closest('.toc > li > .branch > .toc-child');
  if (sublist) reveal(sublist,link,room);
  reveal(menu,sublist || link,room);
}
// A folding sibling can move the selection even if it started in view.
sidebar.addEventListener('transitionend',event=>{
  if (event.propertyName!=='grid-template-rows') return;
  revealBranch($('.folder:not(.closed) .row, .outline .here',sidebar),130);
});
function showNav(open) {
  document.body.classList.toggle('show-nav',open);
  $('#overlay').hidden = !open;
  $('#main').inert = $('.mast').inert = open;
  openerButton.setAttribute('aria-expanded',String(open));
  if (open) {
    sizeLists();
    $('#close-nav').focus({preventScroll:true});
    revealBranch($('.outline .here, .folder:not(.closed) .row',sidebar),130,false);
  }
}
openerButton.onclick = () => showNav(true);
$('#close-nav').onclick = $('#overlay').onclick = () => {
  showNav(false);
  openerButton.focus({preventScroll:true});
};
narrow.addEventListener('change', ()=>showNav(false));
sidebar.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link || event.defaultPrevented || event.button!==0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (narrow.matches) showNav(false);
  const section=sections.find(([anchor])=>anchor===link);
  if (section) {
    event.preventDefault();
    if (location.hash!==link.hash) history.pushState(null,'',link.hash);
    if (event.detail===0 || narrow.matches) {
      const target=section[1];
      target.tabIndex=-1;
      target.focus({preventScroll:true});
    }
    scrollPage(section);
    return;
  }
  if (link.hasAttribute('data-filter') && link.href===location.href) scrollPage();
});

if ($('#articles')) {
  const folders = all('.folder');
  function expandOnly(target) {
    for (const folder of folders) {
      const open = folder === target;
      $('.branch',folder).inert = !open;
      $('button',folder).setAttribute('aria-expanded',String(open));
      folder.classList.toggle('closed',!open);
    }
    if (target) revealBranch($('.row',target),130);
  }
  for (const folder of folders) {
    $('button',folder).onclick=()=>expandOnly(folder.classList.contains('closed') ? folder : null);
    $('a',folder).onclick=()=>expandOnly(folder);
  }

  const list = $('#articles');
  const limit = Number(list.dataset.limit);
  const entries = all('.entry',list);
  const remaining = $('#remaining',list);
  if (remaining) entries.push(...all('.entry',remaining.content));
  entries.sort((a,b)=>b.dataset.time-a.dataset.time);
  const feed = $('.feed');
  const order = $('#order');
  const pager = $('.pager');
  let compact = false, reverse = false, filter = '';

  function pageHref(page,ascending=reverse) {
    const parts=[];
    if (filter==='archive') parts.push(filter);
    else if (filter) {
      const split=filter.indexOf('=')+1;
      parts.push(filter.slice(0,split)+encodeURIComponent(filter.slice(split)));
    }
    if (ascending) parts.push('order=asc');
    if (page>1 || !parts.length) parts.push('page='+page);
    return '#'+parts.join('&');
  }
  function showPages(page,total) {
    pager.hidden=total<=1;
    $('#page-status').textContent=total>1 ? page+' / '+total : '';
    if (pager.hidden) return;
    for (const [rel,n] of [['prev',page-1],['next',page+1]]) {
      const link=$('[rel='+rel+']',pager);
      if (n<1 || n>total) link.removeAttribute('href');
      else link.href=pageHref(n);
    }
    const links=$('.pages',pager);
    links.replaceChildren();
    for (let n=1;n<=total;n++) {
      const nearby=Math.abs(n-page)<=1 || (page<=4 && n<=5) || (page>=total-3 && n>=total-4);
      if (total>7 && n!==1 && n!==total && !nearby) {
        if (links.lastElementChild?.tagName!=='SPAN') {
          const ellipsis=document.createElement('span');
          ellipsis.textContent='…';
          links.append(ellipsis);
        }
        continue;
      }
      const link=document.createElement('a');
      link.textContent=n;
      link.setAttribute('aria-label','第 '+n+' 页');
      if (n===page) link.setAttribute('aria-current','page');
      else link.href=pageHref(n);
      links.append(link);
    }
  }
  function archiveGroups(items) {
    const groups=document.createDocumentFragment();
    let year, month, rows;
    for (const entry of items) {
      // Use the publication date in the site's timezone, even outside China.
      const date=$('time',entry).dateTime.slice(0,10);
      const [yyyy,mm,dd]=date.split('-');
      if (yyyy!==year) {
        year=yyyy;
        month=null;
        const heading=document.createElement('h2');
        heading.className='year';
        heading.textContent=year;
        groups.append(heading);
      }
      if (mm!==month) {
        month=mm;
        const group=document.createElement('section');
        group.className='month-group';
        const heading=document.createElement('h3');
        heading.className='month';
        setMixedText(heading,month+'月');
        rows=document.createElement('div');
        rows.className='month-posts';
        group.append(heading,rows);
        groups.append(group);
      }
      const row=document.createElement('article');
      row.className='entry';
      row.dataset.time=entry.dataset.time;
      const time=document.createElement('time');
      time.dateTime=time.title=date;
      setMixedText(time,dd+'日');
      const title=document.createElement('h4');
      title.append($('h2 a',entry).cloneNode(true));
      row.append(time,title);
      rows.append(row);
    }
    return groups;
  }
  function render(syncFolders=false) {
    const params=new URLSearchParams(location.hash.slice(1));
    filter=params.has('archive') ? 'archive' : params.has('topic') ? 'topic='+params.get('topic')
      : params.has('tag') ? 'tag='+params.get('tag') : '';
    // Preserve bookmarks to the two former categories, including paged links.
    if (filter==='topic=数学' || filter==='topic=算法笔记') filter='topic=学习笔记';
    reverse=params.get('order')==='asc';
    const archive = filter === 'archive';
    const selected = entries.filter(e=>
      'topic='+e.dataset.topic===filter || JSON.parse(e.dataset.tags).some(t=>'tag='+t===filter));
    if (!archive && !selected.length) filter='';
    const items = selected.length ? selected : entries.slice();
    if (reverse) items.reverse();
    if (!archive) items.sort((a,b)=>Number(b.hasAttribute('data-pinned'))-Number(a.hasAttribute('data-pinned')));
    if (syncFolders) expandOnly(folders.find(f=>$('a',f).dataset.filter===filter));
    setMixedText($('#heading'), archive ? '时间归档' : filter ? filter.slice(filter.indexOf('=')+1) : reverse ? '全部文章' : '最新文章');
    all('[data-filter]').forEach(el=>{
      if (el.dataset.filter===filter) {
        el.setAttribute('aria-current','page');
      }
      else el.removeAttribute('aria-current');
    });
    feed.classList.toggle('slim',!archive && compact);
    feed.classList.toggle('archive',archive);
    $('#preview').setAttribute('aria-pressed',String(!compact));
    $('#compact').setAttribute('aria-pressed',String(compact));
    order.classList.toggle('reverse',reverse);
    $('span',order).textContent = reverse ? '最早优先' : '最新优先';
    label(order,reverse ? '切换为最新优先' : '切换为最早优先');
    if (archive) {
      list.replaceChildren(archiveGroups(items));
      showPages(1,1);
      return;
    }
    const total=Math.max(1,Math.ceil(items.length/limit));
    const page=Math.min(total,Math.max(1,Math.floor(Number(params.get('page')) || 1)));
    list.replaceChildren(...items.slice((page-1)*limit,page*limit));
    showPages(page,total);
    requestAnimationFrame(fitFormulas);
  }
  $('#compact').onclick = ()=>{compact=true;render()};
  $('#preview').onclick = ()=>{compact=false;render()};
  order.onclick = ()=>{location.hash=pageHref(1,!reverse)};
  window.addEventListener('hashchange',()=>{
    if (location.hash==='#main') return;
    const paging=pager.contains(document.activeElement);
    render(true);
    if (paging) $('#main').focus({preventScroll:true});
    scrollPage();
  });
  render(true);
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
      const response = await fetch(root.dataset.root+'assets/search.json?v=3');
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

// KaTeX subscripts may paint slightly outside their layout box. Compare
// actual formula widths, not scrollWidth, before making a scroll container.
function fitFormulas() {
  const formulas=all('.prose eq > .katex');
  const wide=formulas.map(math=>math.getBoundingClientRect().width >
    math.parentElement.getBoundingClientRect().width + 0.5);
  formulas.forEach((math,i)=>math.parentElement.classList.toggle('wide',wide[i]));
}
document.fonts.ready.then(fitFormulas);
new ResizeObserver(fitFormulas).observe($('#articles') || $('.post .prose'));

const toTop=$('#to-top');
const progress=$('#progress');
const sections=all('.outline a').map(a=>[a,document.getElementById(decodeURIComponent(a.hash.slice(1)))]).filter(pair=>pair[1]);
const branches=all('.outline .branch');
// Keep the current link and the beginning of its sublist in view without
// scrolling the article itself, including when opening the mobile drawer.
let active=$('.outline .here');
active?.setAttribute('aria-current','location');
function revealSection() {
  revealBranch(active,active?.nextElementSibling ? 175 : 65);
}
function selectSection(current) {
  if (current===active) return;
  active?.classList.remove('here');
  active?.removeAttribute('aria-current');
  active=current;
  active.classList.add('here');
  active.setAttribute('aria-current','location');
  for (const branch of branches) {
    const collapsed=!branch.parentElement.contains(active);
    if (branch.inert!==collapsed) branch.inert=collapsed;
  }
  const children=current.nextElementSibling?.firstElementChild;
  if (children) children.scrollTop=0;
  revealSection();
}

// Bound the duration even for very long notes. Keep the destination selected
// during the trip so intermediate sections don't open and close in passing.
let scrollFrame=null;
function scrollPage(section=sections[0]) {
  if (scrollFrame!==null) cancelAnimationFrame(scrollFrame);
  if (section) selectSection(section[0]);
  const start=scrollY;
  const target=section?.[1];
  const end=target && target.id!=='main'
    ? start+target.getBoundingClientRect().top-parseFloat(getComputedStyle(root).scrollPaddingTop)
    : 0;
  const distance=Math.max(0,Math.min(end,root.scrollHeight-innerHeight))-start;
  const duration=reduceMotion.matches || Math.abs(distance)<2
    ? 0 : Math.min(560,210+4*Math.sqrt(Math.abs(distance)));
  const began=performance.now();
  function step(now) {
    const t=duration ? Math.min(1,Math.max(0,(now-began)/duration)) : 1;
    window.scrollTo({top:start+distance*t*t*(3-2*t),behavior:'instant'});
    scrollFrame=t<1 ? requestAnimationFrame(step) : null;
    if (scrollFrame===null) track();
  }
  step(began);
}
function interruptScroll() {
  if (scrollFrame===null) return;
  cancelAnimationFrame(scrollFrame);
  scrollFrame=null;
  track();
}
for (const type of ['wheel','touchstart','pointerdown']) {
  document.addEventListener(type,e=>{
    if (!sidebar.contains(e.target)) interruptScroll();
  },{passive:true});
}
document.addEventListener('keydown',e=>{
  if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' ','Escape'].includes(e.key)) interruptScroll();
});
addEventListener('popstate',interruptScroll);
addEventListener('pagehide',interruptScroll);
toTop.onclick=()=>scrollPage();
function track() {
  toTop.hidden=scrollY<420;
  if (!progress) return;
  const limit=Math.max(1,root.scrollHeight-innerHeight);
  progress.style.transform='scaleX('+Math.min(1,scrollY/limit)+')';
  if (scrollFrame!==null) return;
  // Find the last heading above the reading line, including nested headings.
  let lo=0, hi=sections.length;
  const line=parseFloat(getComputedStyle(root).scrollPaddingTop)+22;
  while (lo+1<hi) {
    const mid=(lo+hi)>>1;
    if (sections[mid][1].getBoundingClientRect().top<=line) lo=mid;
    else hi=mid;
  }
  if (scrollY>0 && scrollY>=limit-1) {
    const anchor=sections.findIndex(([link])=>link.hash===location.hash);
    lo=anchor>=lo && anchor>0 ? anchor : sections.length-1;
  }
  selectSection(sections[lo][0]);
}
addEventListener('scroll',track,{passive:true});
addEventListener('hashchange',track);
addEventListener('resize',()=>{track();revealSection()});
addEventListener('load',()=>{track();revealSection()});
track();
