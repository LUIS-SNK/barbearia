import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';

const directory = process.env.DATA_DIR || 'data';
mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(resolve(directory, 'barbearia.sqlite'));
db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, name TEXT, days TEXT, opens TEXT, closes TEXT);
  INSERT OR IGNORE INTO settings VALUES (1, 'Minha Barbearia', '1,2,3,4,5,6', '09:00', '18:00');
  CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, name TEXT, price INTEGER, minutes INTEGER, active INTEGER DEFAULT 1);
  INSERT OR IGNORE INTO services VALUES (1,'Corte',4500,30,1),(2,'Barba',3000,30,1),(3,'Corte e barba',7000,60,1);
  CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY, day TEXT, start INTEGER, finish INTEGER, name TEXT, phone TEXT, service TEXT, price INTEGER, status TEXT DEFAULT 'marcado');
  CREATE INDEX IF NOT EXISTS booking_day ON bookings(day, status, start);
  CREATE TABLE IF NOT EXISTS agenda_blocks (
    id INTEGER PRIMARY KEY, day TEXT NOT NULL, start INTEGER NOT NULL, finish INTEGER NOT NULL,
    CHECK (start >= 0 AND start < finish AND finish < 1440), UNIQUE(day, start, finish)
  );
  CREATE TABLE IF NOT EXISTS cash (id INTEGER PRIMARY KEY, day TEXT, description TEXT, value INTEGER, booking INTEGER UNIQUE REFERENCES bookings(id));
  CREATE TABLE IF NOT EXISTS materials (id INTEGER PRIMARY KEY, name TEXT COLLATE NOCASE UNIQUE, quantity INTEGER CHECK(quantity >= 0));
  CREATE TABLE IF NOT EXISTS stock (id INTEGER PRIMARY KEY, day TEXT, material INTEGER REFERENCES materials(id), delta INTEGER);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER);
`);
const q = sql => db.prepare(sql);
const now = () => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short'
}).format(new Date());
const clock = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const time = value => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2,'0')).join(':');
const setting = () => q('SELECT * FROM settings WHERE id=1').get();
const active = () => q('SELECT * FROM services WHERE active=1 ORDER BY id').all();
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
function slots(day, service) {
  const current = now();
  const settings = setting();
  const limit = new Date(current.slice(0,10));
  limit.setUTCDate(limit.getUTCDate() + 30);
  if (!validDay(day) || day < current.slice(0,10) || day > limit.toISOString().slice(0,10) ||
      !settings.days.split(',').includes(String(new Date(day).getUTCDay())) || !service) return [];
  const occupied = q(`
    SELECT start,finish FROM bookings WHERE day=? AND status!='cancelado'
    UNION ALL SELECT start,finish FROM agenda_blocks WHERE day=?
  `).all(day,day);
  const available = [];
  for (let start = clock(settings.opens); start + service.minutes <= clock(settings.closes); start += 15) {
    if (day + ' ' + time(start) <= current) continue;
    if (!occupied.some(row => start < row.finish && start + service.minutes > row.start)) available.push(start);
  }
  return available;
}
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function label(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('Confira os campos preenchidos.');
  return value.trim();
}
function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail('Confira os valores informados.');
  return value;
}
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
async function input(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail('Formato inválido.', 415);
  req.setEncoding('utf8');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 8192) fail('Dados acima do limite.', 413);
  }
  try {
    const data = JSON.parse(body);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {}
  fail('Dados inválidos.');
}
const password = process.env.ADMIN_PASSWORD;
const localAdmin = process.env.LOCAL_ADMIN_NO_PASSWORD === '1';
const host = process.env.HOST || '127.0.0.1';
if (localAdmin && (host !== '127.0.0.1' || process.env.SECURE_COOKIE === '1')) {
  console.error('O modo sem senha exige execução local em 127.0.0.1.');
  process.exit(1);
}
if (!localAdmin && (!password || password.length < 12)) {
  console.error('Defina ADMIN_PASSWORD com pelo menos 12 caracteres.');
  process.exit(1);
}
const secure = process.env.SECURE_COOKIE === '1' ? '; Secure' : '';
const sessionCookie = token => 'gestao=' + token + '; Path=/api; HttpOnly; SameSite=Strict' + secure;
const loginAttempts = new Map();
function loggedIn(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)gestao=([a-f0-9]{64})(?:;|$)/)?.[1];
  return token && q('SELECT token FROM sessions WHERE token=? AND expires>?').get(token,Date.now())?.token;
}
const pages = new Map([
  ['/', ['index.html','text/html']], ['/gestao',['index.html','text/html']],
  ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]
]);
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const send = (value, status = 200) => {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify(value));
  };
  try {
    const { pathname: path, searchParams: params } = new URL(req.url,'http://localhost');
    if (req.method === 'GET' && pages.has(path)) {
      const [file,type] = pages.get(path);
      res.writeHead(200, {'Content-Type':type + '; charset=utf-8'});
      return res.end(readFileSync(new URL('./public/' + file, import.meta.url)));
    }
    if (req.method === 'GET' && path === '/api/catalog') return send({ name:setting().name, services:active(), today:now().slice(0,10) });
    if (req.method === 'GET' && path === '/api/slots') {
      const service = active().find(row => row.id === Number(params.get('service')));
      return send(slots(params.get('day'),service).map(start => ({start, time:time(start)})));
    }
    if (req.method === 'POST' && path === '/api/book') {
      const data = await input(req);
      const name = label(data.name,100);
      const phone = label(data.phone,30).replace(/\D/g,'');
      if (phone.length < 10 || phone.length > 13) fail('Informe um telefone válido com DDD.');
      return send(transaction(() => {
        const service = active().find(row => row.id === data.service);
        if (!slots(data.day,service).includes(data.start)) fail('Esse horário está indisponível. Escolha outro.',409);
        q('INSERT INTO bookings(day,start,finish,name,phone,service,price) VALUES (?,?,?,?,?,?,?)')
          .run(data.day,data.start,data.start+service.minutes,name,phone,service.name,service.price);
        return {day:data.day,time:time(data.start),service:service.name};
      }),201);
    }
    if (req.method === 'POST' && path === '/api/login') {
      if (localAdmin) fail('Login indisponível no modo local.',404);
      const { password: supplied } = await input(req);
      const address = req.socket.remoteAddress;
      const timestamp = Date.now();
      for (const [key, attempt] of loginAttempts) {
        if (attempt.until <= timestamp) loginAttempts.delete(key);
      }
      const attempt = loginAttempts.get(address) || { count:0, until:timestamp+600000 };
      if (attempt.count >= 10) fail('Aguarde alguns minutos e tente novamente.',429);
      const guess = Buffer.from(typeof supplied === 'string' ? supplied : '');
      const expected = Buffer.from(password);
      if (guess.length !== expected.length || !timingSafeEqual(guess,expected)) {
        attempt.count++;
        loginAttempts.set(address,attempt);
        fail('Senha inválida.',401);
      }
      loginAttempts.delete(address);
      const token = randomBytes(32).toString('hex');
      q('DELETE FROM sessions WHERE expires<=?').run(timestamp);
      q('INSERT INTO sessions VALUES (?,?)').run(token,timestamp+28800000);
      res.setHeader('Set-Cookie',sessionCookie(token)+'; Max-Age=28800');
      return send({ok:true});
    }
    if (!path.startsWith('/api/admin/')) fail('Página não encontrada.',404);
    const session = localAdmin ? null : loggedIn(req);
    if (localAdmin) {
      const port = req.socket.localPort;
      if (req.socket.remoteAddress !== '127.0.0.1' ||
          ![`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host)) {
        fail('A gestão sem senha só pode ser aberta neste computador.',403);
      }
    } else if (!session) fail('Entre para acessar a gestão.',401);
    if (req.method === 'GET' && path === '/api/admin/data') {
      const month = params.get('month') || now().slice(0,7);
      if (!validDay(month+'-01')) fail('Escolha um mês válido.');
      const byMonth = month + '-%';
      return send({
        localAdmin,
        settings:setting(), services:q('SELECT * FROM services ORDER BY id').all(),
        bookings:q('SELECT * FROM bookings WHERE day LIKE ? ORDER BY day,start').all(byMonth).map(row=>({...row,time:time(row.start)})),
        blocks:q('SELECT * FROM agenda_blocks WHERE day LIKE ? ORDER BY day,start').all(byMonth)
          .map(row=>({id:row.id,day:row.day,from:time(row.start),until:time(row.finish)})),
        cash:q('SELECT * FROM cash WHERE day LIKE ? ORDER BY day DESC,id DESC').all(byMonth),
        materials:q('SELECT * FROM materials ORDER BY name').all(),
        stock:q('SELECT stock.*,materials.name FROM stock JOIN materials ON materials.id=stock.material WHERE day LIKE ? ORDER BY day DESC,stock.id DESC').all(byMonth)
      });
    }
    if (req.method !== 'POST') fail('Página não encontrada.',404);
    const data = await input(req);
    transaction(() => {
      const today = now().slice(0,10);
      switch (path) {
        case '/api/admin/logout':
          if (localAdmin) fail('Não há sessão para encerrar no modo local.',404);
          q('DELETE FROM sessions WHERE token=?').run(session);
          res.setHeader('Set-Cookie',sessionCookie('')+'; Max-Age=0');
          break;
        case '/api/admin/booking': {
          const row = q('SELECT * FROM bookings WHERE id=?').get(integer(data.id,1,1e9));
          if (!row || row.status !== 'marcado') fail('Este agendamento já foi atualizado.',409);
          if (!['concluido','cancelado'].includes(data.status)) fail('Status inválido.');
          q('UPDATE bookings SET status=? WHERE id=?').run(data.status,row.id);
          if (data.status==='concluido') q('INSERT INTO cash(day,description,value,booking) VALUES (?,?,?,?)')
            .run(today,row.service+' · '+row.name,row.price,row.id);
          break;
        }
        case '/api/admin/block': {
          const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
          if (!validDay(data.day) || !validTime(data.from) || !validTime(data.until) || data.from >= data.until)
            fail('Informe uma data e um horário final posterior ao inicial.');
          if (data.day + ' ' + data.until <= now()) fail('Escolha um período que ainda não terminou.');
          const start = clock(data.from);
          const finish = clock(data.until);
          const conflict = q("SELECT start FROM bookings WHERE day=? AND status='marcado' AND start<? AND finish>? ORDER BY start LIMIT 1")
            .get(data.day,finish,start);
          if (conflict) fail('Existe um agendamento às ' + time(conflict.start) + ' nesse período. Desmarque o cliente ou ajuste o bloqueio.',409);
          q('INSERT INTO agenda_blocks(day,start,finish) VALUES (?,?,?) ON CONFLICT(day,start,finish) DO NOTHING')
            .run(data.day,start,finish);
          break;
        }
        case '/api/admin/unblock':
          q('DELETE FROM agenda_blocks WHERE id=?').run(integer(data.id,1,1e9));
          break;
        case '/api/admin/cash':
          if (!validDay(data.day)) fail('Informe uma data válida.');
          if (data.value === 0) fail('Informe um valor maior que zero.');
          q('INSERT INTO cash(day,description,value) VALUES (?,?,?)').run(
            data.day,label(data.description,140),integer(data.value,-1e9,1e9));
          break;
        case '/api/admin/material': {
          const name = label(data.name,100);
          const delta = integer(data.delta,-1e6,1e6);
          if (!delta) fail('Informe uma quantidade diferente de zero.');
          const material = q('SELECT * FROM materials WHERE name=?').get(name);
          if ((material?.quantity ?? 0)+delta < 0) fail('Quantidade insuficiente em estoque.');
          let id = material?.id;
          if (material) q('UPDATE materials SET quantity=quantity+? WHERE id=?').run(delta,id);
          else id = q('INSERT INTO materials(name,quantity) VALUES (?,?)').run(name,delta).lastInsertRowid;
          q('INSERT INTO stock(day,material,delta) VALUES (?,?,?)').run(today,id,delta);
          break;
        }
        case '/api/admin/service': {
          const name = label(data.name,80);
          const price = integer(data.price,0,1e8);
          const minutes = integer(data.minutes,15,480);
          if (minutes%15) fail('Use uma duração em múltiplos de 15 minutos.');
          if (data.id) q('UPDATE services SET name=?,price=?,minutes=?,active=? WHERE id=?')
            .run(name,price,minutes,data.active ? 1 : 0,integer(data.id,1,1e9));
          else q('INSERT INTO services(name,price,minutes) VALUES (?,?,?)').run(name,price,minutes);
          break;
        }
        case '/api/admin/settings': {
          const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(value);
          if (!validTime(data.opens) || !validTime(data.closes) || data.opens >= data.closes ||
              !Array.isArray(data.days) || !data.days.length || data.days.some(day=>!Number.isInteger(day)||day<0||day>6))
            fail('Confira os dias e use horários em intervalos de 15 minutos.');
          q('UPDATE settings SET name=?,days=?,opens=?,closes=? WHERE id=1')
            .run(label(data.name,80),[...new Set(data.days)].join(','),data.opens,data.closes);
          break;
        }
        default: fail('Página não encontrada.',404);
      }
    });
    send({ok:true});
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send({error:error.status ? error.message : 'Erro interno. Tente novamente.'},error.status || 500);
  }
});
server.listen(Number(process.env.PORT || 3000),host,() => {
  console.log('Barbearia em http://'+server.address().address+':'+server.address().port);
});
