'use strict';
// Compatibility with the existing hexo-blog-encrypt 3.1.9 payload.
// No password, key, or decrypted text is written to storage.
(() => {
  const form = document.querySelector('#unlock');
  const input = form.querySelector('input');
  const message = form.querySelector('small');
  const {mac,ciphertext} = JSON.parse(document.querySelector('#encrypted').textContent);
  const fromHex = value => Uint8Array.from(value.match(/../g), byte => parseInt(byte,16));
  const encode = value => new TextEncoder().encode(value);
  async function decrypt(password) {
    const web = crypto.subtle;
    const base = await web.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
    const derive = (salt,iterations,n) => web.deriveBits(
      {name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations},base,n);
    const raw = await derive('hexo-blog-encrypt的作者们都是大帅比!',1024,256);
    const iv = await derive('hexo-blog-encrypt是地表最强Hexo加密插件!',512,128);
    const key = await web.importKey('raw',raw,'AES-CBC',false,['decrypt']);
    const signing = await web.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const bytes = await web.decrypt({name:'AES-CBC',iv},key,fromHex(ciphertext));
    if (!await web.verify('HMAC',signing,fromHex(mac),bytes)) throw new Error();
    return new TextDecoder().decode(bytes);
  }
  function content(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const allowed = new Set(['P','BR','EM','B','STRONG','DEL','S','BLOCKQUOTE','UL','OL','LI','HR','I','U','CODE']);
    const out = document.createDocumentFragment();
    function copy(from,to) {
      for (const node of from.childNodes) {
        if (node.nodeType===3) {
          if (!node.data.trim() || to.nodeName==='CODE') {to.append(node.data); continue}
          const span=document.createElement('span');
          setMixedText(span,node.data);
          to.append(...span.childNodes);
        } else if (allowed.has(node.nodeName)) {
          const child=document.createElement(node.nodeName);
          copy(node,child);
          to.append(child);
        } else if (!['SCRIPT','STYLE'].includes(node.nodeName)) copy(node,to);
      }
    }
    copy(template.content,out);
    return out;
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (!crypto.subtle) {message.textContent='请通过 HTTPS 打开文章。';return}
    const button=form.querySelector('button');
    button.disabled=true;
    try {
      const result = content(await decrypt(input.value));
      const lock=document.createElement('button');
      lock.className='back';
      lock.textContent='重新锁定';
      lock.onclick=()=>location.reload();
      form.replaceWith(result,lock);
      window.addEventListener('pagehide',()=>document.querySelector('.prose').replaceChildren(),{once:true});
      window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
    } catch {
      message.textContent='密码错误或文章校验失败，请重试。';
      input.focus();
    } finally {
      input.value='';
      button.disabled=false;
    }
  });
})();
