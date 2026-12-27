const AlexaRemote = require('alexa-remote2');
const http = require('http');
const fs = require('fs');
const AUTH = __dirname + '/auth.json';
const KEY = process.env.TARS_KEY || '';
let alexa = null, ready = false;
function init(cookieData) {
  alexa = new AlexaRemote();
  alexa.init({
    cookie: cookieData ? cookieData.cookie : '',
    formerRegistrationData: cookieData ? cookieData.formerRegistrationData : undefined,
    proxyOwnIp: process.env.PUBLIC_DOMAIN || process.env.RAILWAY_PUBLIC_DOMAIN || '127.0.0.1',
    proxyPort: 3457,
    amazonPage: 'amazon.es', baseAmazonPage: 'amazon.es',
    alexaServiceHost: 'layla.amazon.com', acceptLanguage: 'es-ES',
    usePushConnection: false,
  }, (err) => {
    if (err) { console.log('init:', err.message || err); return; }
    ready = true;
    fs.writeFileSync(AUTH, JSON.stringify(alexa.cookieData), { mode: 0o600 });
    console.log('READY devices', (alexa.devices || []).length);
  });
}
init(fs.existsSync(AUTH) ? JSON.parse(fs.readFileSync(AUTH)) : null);
// API on same port is handled by proxy; use second listener via env API_PORT if set
const api = http.createServer((req, res) => {
  if (KEY && req.headers['x-tars-key'] !== KEY) { res.writeHead(401); return res.end(); }
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const j = body ? JSON.parse(body) : {};
    res.setHeader('content-type', 'application/json');
    if (!ready) { res.writeHead(503); return res.end('{"ready":false}'); }
    if (req.url === '/devices') return res.end(JSON.stringify((alexa.devices || []).map(d => ({ name: d.accountName, type: d.deviceType, serial: d.serialNumber }))));
    const dev = (alexa.devices || []).find(d => d.serialNumber === j.serial) || (alexa.devices || [])[0];
    if (!dev) { res.writeHead(404); return res.end('{}'); }
    if (req.url === '/speak') alexa.sendSequenceCommand(dev.serialNumber, 'speak', j.text, () => res.end('{"ok":true}'));
    else if (req.url === '/command') alexa.sendSequenceCommand(dev.serialNumber, 'textCommand', j.text, () => res.end('{"ok":true}'));
    else if (req.url === '/volume') alexa.setDeviceVolume(dev.serialNumber, j.volume, () => res.end('{"ok":true}'));
    else { res.writeHead(404); res.end('{}'); }
  });
});
api.listen(process.env.PORT || 3458);
// forward everything else to alexa login proxy
const orig = api.listeners('request')[0];
api.removeAllListeners('request');
api.on('request', (req, res) => {
  if (req.url.startsWith('/tars/')) { req.url = req.url.slice(5); return orig(req, res); }
  const p = http.request({host:'127.0.0.1',port:3457,path:req.url.replace(/https%3A%2F%2F((?:www|alexa)\.amazon\.[a-z.]+)/gi,'https%3A%2F%2Falexatars-par507yy.back4.app%2F$1'),method:req.method,headers:{...req.headers,host:'127.0.0.1:3457','accept-encoding':'identity','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36'}}, r => { const h={...r.headers}; if(h.location) h.location=h.location.replace(':3457','').replace('http://alexatars-par507yy.back4.app','https://alexatars-par507yy.back4.app').replace(/^https?:\/\/(www\.amazon\.[a-z.]+|alexa\.amazon\.[a-z.]+)/,'/$1'); delete h['content-length']; delete h['content-encoding']; res.writeHead(r.statusCode, h); const chunks=[]; r.on('data',c=>chunks.push(c)); r.on('end',()=>{ let b=Buffer.concat(chunks); if(/text|javascript|json/.test(h['content-type']||'')){ b=Buffer.from(b.toString().replace(/https?:\/\/((?:www|alexa|api|layla|pitangui|eu-api-alexa)\.amazon\.[a-z.]+)/g,'/$1').replace(/http:\/\/alexa-tars-production\.up\.railway\.app:3457/g,'').replace(/https%3A%2F%2F((?:www|alexa)\.amazon\.[a-z.]+)/gi,'https%3A%2F%2Falexatars-par507yy.back4.app%2F$1')); } res.end(b); }); });
  p.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(p);
});
