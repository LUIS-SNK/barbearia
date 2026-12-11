const app = document.querySelector('#app');
const manager = location.pathname === '/gestao';
const currency = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money = value => currency.format(value/100);
const date = value => value.split('-').reverse().join('/');
const status = {marcado:'Marcado',concluido:'Concluído',cancelado:'Cancelado'};
const days = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const field = (label,name,type='text',attrs='') => `<label>${label}<input name="${name}" type="${type}" ${attrs} required></label>`;
const message = '<p class="message" role="status"></p>';
const submit = label => `<button class="primary">${label}</button>`;
const entry = (title,detail,right='') => `<div class="entry line between"><div><strong>${title}</strong><small>${detail}</small></div>${right}</div>`;
let catalog;
let month;
let tab = 'Agenda';
async function api(path, body) {
  const response = await fetch('/api/'+path, body === undefined ? {} : {
    method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
function onForm(form, action) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const output = form.querySelector('.message');
    if (output) output.textContent = '';
    const button = form.querySelector('button.primary');
    button.disabled = true;
    try { await action(new FormData(form)); }
    catch (err) { if (output) output.textContent = err.message; }
    finally { button.disabled = false; }
  });
}
function booking() {
  app.className = 'booking';
  app.innerHTML = `<section class="intro"><h1>Agende seu horário</h1><p class="muted">Escolha o serviço, encontre um horário livre e confirme sua visita.</p></section>
    <form class="card stack">
    <label>Serviço<select name="service" required><option value="">Escolha um serviço</option>${catalog.services.map(s=>`<option value="${s.id}">${safe(s.name)} · ${money(s.price)} · ${s.minutes} min</option>`).join('')}</select></label>
    ${field('Data','day','date',`min="${catalog.today}" value="${catalog.today}"`)}
    <div><label id="times-label">Horários disponíveis</label><div class="slots" aria-labelledby="times-label" role="group"></div></div>
    <div class="grid">${field('Seu nome','name','text','autocomplete="name" maxlength="100"')}${field('Telefone com DDD','phone','tel','autocomplete="tel" maxlength="30"')}</div>
    ${message}${submit('Confirmar agendamento')}</form>`;
  const form = app.querySelector('form');
  const slots = form.querySelector('.slots');
  let selected;
  let request = 0;
  async function availability() {
    const current = ++request;
    selected = undefined;
    const {service,day} = form.elements;
    slots.textContent = service.value && day.value ? 'Consultando horários…' : 'Escolha um serviço e uma data.';
    if (!service.value || !day.value) return;
    try {
      const times = await api('slots?'+new URLSearchParams({day:day.value,service:service.value}));
      if (current !== request) return;
      slots.innerHTML = times.map(t=>`<button type="button" aria-pressed="false" data-start="${t.start}">${t.time}</button>`).join('') || 'Sem vagas nessa data. Escolha outro dia.';
    } catch (err) { if (current === request) slots.textContent = err.message; }
  }
  slots.onclick = event => {
    const button = event.target.closest('button[data-start]');
    if (!button) return;
    slots.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    button.setAttribute('aria-pressed','true');
    selected = Number(button.dataset.start);
  };
  form.elements.service.onchange = form.elements.day.onchange = availability;
  availability();
  onForm(form, async values => {
    if (selected === undefined) throw new Error('Escolha um horário disponível.');
    try {
      const result = await api('book',{...Object.fromEntries(values),service:Number(values.get('service')),start:selected});
      app.innerHTML = `<section class="card"><h1>Horário confirmado</h1><p>${safe(result.service)} · ${date(result.day)} às ${result.time}</p><a href="/">Fazer outro agendamento</a></section>`;
    } catch (err) {
      if (err.status===409) await availability();
      throw err;
    }
  });
}
function login() {
  app.className = 'booking';
  app.innerHTML = `<h1>Gestão da barbearia</h1><form class="card stack">${field('Senha','password','password','autocomplete="current-password"')}${message}${submit('Entrar')}</form>`;
  onForm(app.querySelector('form'), async data => { await api('login',{password:data.get('password')}); await dashboard(); });
}
const amount = value => Math.round(Number(value)*100);
function whatsappLink(phone) {
  const digits = String(phone ?? '').replace(/\D/g,'');
  if (!/^[1-9]\d{9,12}$/.test(digits)) return '';
  const number = digits.length <= 11 ? '55' + digits : digits;
  return `<a class="whatsapp-link" href="https://wa.me/${number}" target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>`;
}
function agenda(data) {
  return `<section class="card"><h2>Agendamentos</h2>${data.bookings.map(b=>entry(
    safe(b.name),`${date(b.day)} às ${b.time} · ${safe(b.service)} · ${money(b.price)} · ${safe(b.phone)}`,
    `<div class="line"><span class="muted">${status[b.status]}</span>${whatsappLink(b.phone)}${b.status==='marcado' ? `<button data-book="${b.id}" data-status="concluido">Concluir</button><button data-book="${b.id}" data-status="cancelado">Desmarcar</button>` : ''}</div>`
  )).join('') || '<p class="muted">Nenhum agendamento neste mês.</p>'}</section>
  <form class="card stack" data-action="block">
    <div><h2>Bloquear horários</h2><p class="muted">Para sair mais cedo, bloqueie da hora da saída até o fechamento.</p></div>
    <div class="grid">
      ${field('Data','day','date',`min="${catalog.today}" value="${month > catalog.today.slice(0,7) ? month+'-01' : catalog.today}"`)}
      ${field('Início do bloqueio','from','time')}
      ${field('Fim do bloqueio','until','time',`value="${data.settings.closes}"`)}
    </div>
    ${message}${submit('Bloquear horários')}
  </form>
  <section class="card"><h2>Bloqueios do mês</h2>${data.blocks.map(block=>entry(
    date(block.day),`${block.from} a ${block.until}`,`<button data-unblock="${block.id}">Remover bloqueio</button>`
  )).join('') || '<p class="muted">Nenhum bloqueio neste mês.</p>'}</section>`;
}
function caixa(data) {
  const income = data.cash.reduce((sum,row)=>sum+Math.max(0,row.value),0);
  const expense = data.cash.reduce((sum,row)=>sum+Math.max(0,-row.value),0);
  return `<div class="grid metrics">${[['Entradas',income],['Saídas',expense],['Saldo',income-expense]].map(([name,value])=>`<div class="card">${name}<strong class="metric">${money(value)}</strong></div>`).join('')}</div>
  <form class="card stack" data-action="cash"><h2>Registrar movimentação</h2><div class="grid">
  ${field('Descrição','description','text','maxlength="140"')}${field('Data','day','date',`value="${catalog.today}"`)}
  <label>Tipo<select name="type"><option value="1">Entrada</option><option value="-1">Saída</option></select></label>
  ${field('Valor em reais','value','number','min="0.01" max="10000000" step="0.01"')}</div>${message}${submit('Registrar')}</form>
  <section class="card"><h2>Movimentações</h2>${data.cash.map(row=>entry(safe(row.description),date(row.day),`<strong class="amount">${money(row.value)}</strong>`)).join('') || '<p class="muted">Nenhuma movimentação neste mês.</p>'}</section>`;
}
function estoque(data) {
  return `<form class="card stack" data-action="material"><h2>Movimentar material</h2><div class="grid">
  ${field('Material','name','text','list="materials" maxlength="100"')}<datalist id="materials">${data.materials.map(item=>`<option value="${safe(item.name)}"></option>`).join('')}</datalist>
  <label>Tipo<select name="type"><option value="1">Entrada</option><option value="-1">Saída</option></select></label>
  ${field('Quantidade','quantity','number','min="1" max="1000000" step="1"')}</div>${message}${submit('Registrar')}</form>
  <div class="grid"><section class="card"><h2>Estoque atual</h2>${data.materials.map(item=>entry(safe(item.name),`${item.quantity} un.`)).join('') || '<p class="muted">Nenhum material cadastrado.</p>'}</section>
  <section class="card"><h2>Histórico do mês</h2>${data.stock.map(row=>entry(safe(row.name),date(row.day),`<strong>${row.delta > 0 ? '+' : ''}${row.delta} un.</strong>`)).join('') || '<p class="muted">Nenhuma movimentação neste mês.</p>'}</section></div>`;
}
function configuracao(data) {
  const {settings} = data;
  return `<form class="card stack" data-action="settings"><h2>Funcionamento</h2><div class="grid">
  ${field('Nome da barbearia','name','text',`maxlength="80" value="${safe(settings.name)}"`)}
  ${field('Abertura','opens','time',`step="900" value="${settings.opens}"`)}
  ${field('Fechamento','closes','time',`step="900" value="${settings.closes}"`)}</div>
  <div class="line">${days.map((day,i)=>`<label class="checkbox"><input type="checkbox" name="days" value="${i}" ${settings.days.split(',').includes(String(i))?'checked':''}>${day}</label>`).join('')}</div>
  ${message}${submit('Salvar funcionamento')}</form>`;
}
function servicos(data) {
  const serviceForm = (s = {}) => `<form class="card stack" data-action="service" data-id="${s.id || ''}">
  <h2>${s.id ? safe(s.name) : 'Cadastrar serviço'}</h2>
  <div class="grid">${field('Nome do serviço','name','text',`maxlength="80" value="${safe(s.name)}"`)}
  ${field('Preço em reais','price','number',`min="0" max="1000000" step=".01" value="${s.id ? s.price/100 : ''}"`)}
  ${field('Duração em minutos','minutes','number',`min="15" max="480" step="15" value="${s.minutes || 30}"`)}</div>
  ${s.id ? `<label class="checkbox"><input type="checkbox" name="active" ${s.active?'checked':''}>Disponível para agendamento</label>` : ''}
  ${message}${submit(s.id ? 'Salvar alterações' : 'Adicionar serviço')}</form>`;
  return `${serviceForm()}<section aria-label="Serviços cadastrados">${data.services.map(serviceForm).join('')}</section>`;
}
const views = {Agenda:agenda,'Serviços':servicos,Caixa:caixa,Estoque:estoque,'Configurações':configuracao};
let dashboardRequest = 0;
async function dashboard() {
  const request = ++dashboardRequest;
  let data;
  try { data = await api('admin/data?'+new URLSearchParams({month})); }
  catch (err) { if (request === dashboardRequest && err.status===401) return login(); throw err; }
  if (request !== dashboardRequest) return;
  document.querySelector('#brand').textContent = data.settings.name;
  app.className = '';
  app.innerHTML = `<div class="line between"><h1>Gestão</h1>${data.localAdmin ? '' : '<button id="logout">Sair</button>'}</div>
  <nav class="tabbar" aria-label="Seções da gestão">${Object.keys(views).map(name=>`<button data-tab="${name}" aria-pressed="${tab===name}">${name}</button>`).join('')}</nav>
  ${['Agenda','Caixa','Estoque'].includes(tab) ? `<div class="line between"><label>Mês de consulta<input id="month" type="month" value="${month}"></label><button id="refresh">Atualizar</button></div>` : ''}
  <p id="panel-message" class="message" role="status"></p>${views[tab](data)}`;
  const run = action => async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await action(event); }
    catch (err) { app.querySelector('#panel-message').textContent = err.message; }
    finally { button.disabled = false; }
  };
  app.querySelector('#logout')?.addEventListener('click',run(async()=>{ await api('admin/logout',{}); login(); }));
  const picker = app.querySelector('#month');
  if (picker) {
    picker.onchange = run(async()=>{ if (picker.value) {month=picker.value; await dashboard();} });
    app.querySelector('#refresh').onclick = run(dashboard);
  }
  app.querySelectorAll('[data-tab]').forEach(button=>button.onclick=run(async()=>{tab=button.dataset.tab; await dashboard();}));
  app.querySelectorAll('[data-book]').forEach(button=>button.onclick=run(async()=>{
    const {book,status} = button.dataset;
    if (!confirm(status==='concluido' ? 'Concluir o atendimento e lançar o valor no caixa?' : 'Desmarcar este cliente e liberar o horário para outro agendamento?')) return;
    await api('admin/booking',{id:Number(book),status});
    await dashboard();
  }));
  app.querySelectorAll('[data-unblock]').forEach(button=>button.onclick=run(async()=>{
    await api('admin/unblock',{id:Number(button.dataset.unblock)});
    await dashboard();
    app.querySelector('#panel-message').textContent = 'Bloqueio removido.';
  }));
  app.querySelectorAll('form[data-action]').forEach(form=>onForm(form, async fields=>{
    const values = Object.fromEntries(fields);
    const action = form.dataset.action;
    const bodies = {
      block:()=>values,
      cash:()=>({...values,value:amount(values.value)*Number(values.type)}),
      material:()=>({name:values.name,delta:Number(values.quantity)*Number(values.type)}),
      service:()=>({...values,id:Number(form.dataset.id),price:amount(values.price),minutes:Number(values.minutes),active:fields.has('active')}),
      settings:()=>({...values,days:fields.getAll('days').map(Number)})
    };
    await api('admin/'+action,bodies[action]());
    if (action==='block') month = values.day.slice(0,7);
    await dashboard();
    app.querySelector('#panel-message').textContent = 'Registro salvo.';
  }));
}
try {
  catalog = await api('catalog');
  document.querySelector('#brand').textContent = catalog.name;
  month = catalog.today.slice(0,7);
  if (manager) {
    const link = document.querySelector('#switch');
    link.href = '/';
    link.textContent = 'Página de agendamento';
    await dashboard();
  } else booking();
} catch (err) { app.textContent = err.message; }
