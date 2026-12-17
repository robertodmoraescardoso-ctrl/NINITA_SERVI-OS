/* ===== Villa Ninita - Controle de Producao ===== */
'use strict';

const $ = id => document.getElementById(id);
const CFG_KEY = 'vn_cfg', FILA_KEY = 'vn_fila', CACHE_KEY = 'vn_cache';
let sb = null;
const S = { papel:'encarregado', nome:'', colab:[], serv:[], loc:[], precos:[], modo:'equipe',
            sel:new Map(), progSel:new Set(),
            tem006:null,          // banco tem o vinculo automatico (migracao 006)
            lanc:new Map(),       // lancamentos ja buscados, por atividade
            abertos:new Set(),    // andares abertos no esquema vertical
            obraVisao:'esquema',  // aba Obra: 'esquema' (pilha) ou 'tabela'
            ativVisao:'cartoes' };// aba Atividades: 'cartoes' ou 'linha' (gantt)

/* ---------- utilitarios ---------- */
const nf = (n,d=2) => (n==null||n===''||isNaN(n)) ? '-' :
  Number(n).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const money = n => (n==null||isNaN(n)) ? '-' :
  Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const hojeISO = () => { const d=new Date(); d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
  return d.toISOString().slice(0,10); };
const dmy = s => !s ? '-' : s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4);
const dow = s => ['dom','seg','ter','qua','qui','sex','sab'][new Date(s+'T12:00:00').getDay()];
const esc = s => String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const eng = () => S.papel === 'engenharia';
// erro de tabela/coluna que ainda nao existe no banco (migracao nao rodada)
const semView = e => /does not exist|não existe|nao existe|schema cache|42P01|42703|PGRST20[02]/i
  .test((e && (e.message||e.code||'')) + ' ' + (e && e.code || ''));
const clsSt = s => s==='Em andamento' ? 's-and' : s==='Concluída' ? 's-con'
                 : s==='Paralisada'  ? 's-par' : '';
const primeiroNome = n => String(n||'').split(/\s+/).slice(0,2).join(' ');
const frac = v => v==null||isNaN(v) ? null : Math.max(0, Math.min(1, Number(v)));
/* A torre e o andar valem pela coluna do cadastro; se ela estiver vazia,
   leem-se do proprio nome do local ("2º pavimento - Torre BC"). Assim o
   esquema monta certo mesmo com o cadastro pela metade. */
function torreDoLocal(l){
  const col = (l.torre||'').trim();
  if(col) return col;
  const u = unidadePeloNome(l);
  if(u) return u.torre;
  const m = String(l.nome||'').match(/torre\s+([A-Za-zÀ-ÿ0-9]+)\s*$/i);
  return m ? m[1].toUpperCase() : '';
}
function nivelDoLocal(l){
  if(l.nivel != null && l.nivel !== '' && !isNaN(l.nivel)) return Number(l.nivel);
  const u = unidadePeloNome(l);
  if(u) return u.nivel;
  const txt = ((l.pavimento||'') + ' ' + (l.nome||'')).toLowerCase();
  if(/subsolo/.test(txt)) return -1;
  if(/t[ée]rreo/.test(txt)) return 0;
  if(/cobert/.test(txt))   return 90;
  const m = txt.match(/(-?\d+)\s*[ºo°]?\s*(pav|and)/) || txt.match(/^\s*(-?\d+)\s*[ºo°]/);
  return m ? Number(m[1]) : null;
}
// nome do andar sem repetir a torre, que ja esta no cabecalho
const nomeCurto = l => String(l.nome||'').replace(/\s*[-–]\s*torre\s+\S+\s*$/i,'').trim() || l.nome;

/* Hierarquia dos locais (migracao 008):
     pavimento  "2º pavimento - Torre BC"  -> apontamento macro, do andar inteiro
     unidade    "201 B", "202 C"           -> apontamento de um apartamento
     area       Periferia, Guarita         -> fora da pilha de andares
   A unidade guarda o pavimento em pai_id. Quem nao tem pai_id e pavimento ou
   area, exatamente como era antes da 008 - o app funciona dos dois jeitos. */
/* O nome ja diz tudo: "201 B" e o apartamento 01 do 2º pavimento da Torre B;
   "001 A" e o 01 do terreo da Torre A. Dai o app monta a hierarquia sozinho,
   mesmo que as colunas tipo e pai_id ainda nao existam no banco - o cadastro
   do apartamento e um INSERT comum, sem migracao nenhuma. */
function unidadePeloNome(l){
  const m = String(l.nome||'').trim().match(/^(\d)(\d{2})\s*([A-Ca-c])$/);
  if(!m) return null;
  const t = m[3].toUpperCase();
  // Torre B e Torre C dividem o pavimento "... - Torre BC"
  return {nivel: Number(m[1]), apto: m[2], torre: t, torrePav: t==='A' ? 'A' : 'BC'};
}
// candidato a pavimento: nao e unidade por nenhum dos tres caminhos
const ehPavimento = l => (l.tipo||'')!=='unidade' && l.pai_id == null && !unidadePeloNome(l);
function paiDaUnidade(u){
  if(u.pai_id != null) return Number(u.pai_id);
  const d = unidadePeloNome(u);
  if(!d) return 0;
  const p = S.loc.find(l => ehPavimento(l)
    && String(torreDoLocal(l)||'').toUpperCase() === d.torrePav
    && nivelDoLocal(l) === d.nivel);
  return p ? Number(p.id) : 0;
}
// apartamento orfao (sem o pavimento cadastrado) fica como local comum, para
// nao sumir da tela enquanto o pavimento nao existir
const ehUnidade = l => (l.tipo||'')==='unidade' || l.pai_id != null
  || (!!unidadePeloNome(l) && paiDaUnidade(l) !== 0);
const locaisPai = () => S.loc.filter(l => !ehUnidade(l));
function unidadesPorPai(){
  const m = new Map();
  S.loc.filter(ehUnidade).forEach(u=>{
    const k = paiDaUnidade(u);
    if(!m.has(k)) m.set(k, []);
    m.get(k).push(u);
  });
  m.forEach(v => v.sort((a,b)=>
    String(a.torre||'').localeCompare(String(b.torre||''),'pt-BR') ||
    String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR')));
  return m;
}
// menor/maior data em texto ISO, ignorando vazio
const menorD = (a,b) => !b ? a : !a ? b : (b < a ? b : a);
const maiorD = (a,b) => !b ? a : !a ? b : (b > a ? b : a);

/* Opcoes de local agrupadas por torre, com as unidades indentadas sob o
   seu pavimento. O mesmo HTML serve ao lancamento, a semana, a atividade
   e ao filtro - assim escolher "201 B" ou "2º pavimento inteiro" e um
   gesto so, na mesma lista. */
function htmlOpcoesLocal(){
  const unid = unidadesPorPai(), torres = new Map();
  locaisPai().forEach(l=>{
    const t = torreDoLocal(l) || '—';
    if(!torres.has(t)) torres.set(t, []);
    torres.get(t).push(l);
  });
  const nomes = [...torres.keys()].sort((a,b)=>
    a==='—' ? 1 : b==='—' ? -1 : a.localeCompare(b,'pt-BR'));
  return nomes.map(t=>{
    // de baixo para cima na lista de digitacao: terreo primeiro
    const andares = torres.get(t).slice().sort((a,b)=>-ordenaAndar(a,b));
    const corpo = andares.map(l=>{
      const us = unid.get(l.id) || [];
      return `<option value="${l.id}">${esc(l.nome)}${us.length?' · pavimento inteiro':''}</option>`
        + us.map(u=>`<option value="${u.id}">${esc(u.nome)}</option>`).join('');
    }).join('');
    return `<optgroup label="${esc(t==='—' ? 'Outros locais' : 'Torre '+t)}">${corpo}</optgroup>`;
  }).join('');
}

// rotulo curto do andar no esquema vertical
function rotuloNivel(n){
  if(n==null || n==='' || isNaN(n)) return '—';
  n = Number(n);
  if(n >= 90) return 'COB';
  if(n === 0)  return 'T';
  if(n < 0)    return 'S'+Math.abs(n);
  return n+'º';
}
function duracao(a){
  if(!a.data_inicio) return '-';
  const fim = a.data_fim_real ? new Date(a.data_fim_real+'T12:00:00') : new Date();
  const d = Math.floor((fim - new Date(a.data_inicio+'T12:00:00'))/86400000) + 1;
  return d > 0 ? d + (a.data_fim_real ? ' dias' : ' dias em curso') : '-';
}
// completa os campos que a view traz e o cadastro simples nao tem
function normAtiv(a){
  const s = S.serv.find(x=>x.id===a.servico_id), l = S.loc.find(x=>x.id===a.local_id);
  return Object.assign({}, a, {
    servico_codigo: a.servico_codigo ?? (s ? s.codigo : null),
    servico:        a.servico        ?? (s ? s.nome : null),
    unidade:        a.unidade        ?? (s ? s.unidade : ''),
    local:          a.local          ?? (l ? l.nome : null),
    torre:          a.torre          ?? (l ? l.torre : null),
    pavimento:      a.pavimento      ?? (l ? l.pavimento : null),
    nivel:          a.nivel          ?? (l ? l.nivel : null),
    local_ordem:    a.local_ordem    ?? (l ? l.ordem : null),
    local_pai_id:   a.local_pai_id   ?? (l ? (l.pai_id ?? null) : null),
    local_tipo:     a.local_tipo     ?? (l ? (l.tipo   ?? null) : null)
  });
}

function toast(msg, erro){
  document.querySelectorAll('.toast').forEach(t=>t.remove());
  const t = document.createElement('div');
  t.className = 'toast' + (erro ? ' e' : '');
  t.textContent = msg; document.body.appendChild(t);
  setTimeout(()=>t.remove(), erro ? 5200 : 2600);
}
function msgBox(id, texto, ok){
  const b = $(id); if(!b) return;
  b.innerHTML = texto ? `<div class="msg ${ok?'o':'e'}">${esc(texto)}</div>` : '';
}
function ratear(total, n){
  if(!n) return [];
  const base = Math.floor((total/n)*1000)/1000;
  const a = Array(n).fill(base);
  a[0] = Math.round((a[0] + (total - base*n))*1000)/1000;
  return a;
}


/* ---------- fila offline ---------- */
const novoUid = () => Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
function fila(){ try { return JSON.parse(localStorage.getItem(FILA_KEY)||'[]'); } catch(e){ return []; } }
function setFila(f){ localStorage.setItem(FILA_KEY, JSON.stringify(f)); atualizarBarra(); }
function enfileirar(p){ const f = fila(); f.push(p); setFila(f); }

function gravarCache(){
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({colab:S.colab, serv:S.serv, loc:S.loc, em:Date.now()})); }
  catch(e){}
}
function lerCache(){ try { return JSON.parse(localStorage.getItem(CACHE_KEY)||'null'); } catch(e){ return null; } }

function atualizarBarra(estado){
  const b = $('barra-sync'); if(!b) return;
  const n = fila().length, off = !navigator.onLine;
  if(!n && !off){ b.classList.add('hide'); return; }
  b.classList.remove('hide');
  b.className = 'sync' + (off ? ' off' : '');
  $('sync-txt').textContent =
    estado === 'enviando' ? 'Enviando lançamentos guardados...' :
    off ? (n ? 'Sem conexão - ' + n + ' lançamento(s) guardado(s) neste aparelho'
             : 'Sem conexão - o que você lançar fica guardado e sobe sozinho depois') :
    n + ' lançamento(s) aguardando envio';
  $('sync-ja').classList.toggle('hide', off || !n || estado === 'enviando');
}

// envia um pacote; devolve {ok} | {rede:true} | {erro}
async function enviarPacote(p){
  if(!navigator.onLine || !sb) return {rede:true};
  try {
    let apId;
    const ins = await sb.from('prod_apontamentos').insert(p.ap).select('id').single();
    if(ins.error){
      if(ins.error.code === '23505'){            // ja foi gravado num envio anterior
        const r = await sb.from('prod_apontamentos').select('id').eq('uid_local', p.ap.uid_local).maybeSingle();
        if(!r.data) return {erro: ins.error.message};
        apId = r.data.id;
      } else return {erro: ins.error.message};
    } else apId = ins.data.id;
    const { error } = await sb.from('prod_apontamento_itens')
      .upsert(p.itens.map(i => ({...i, apontamento_id: apId})), {onConflict:'apontamento_id,colaborador_id'});
    if(error) return {erro: error.message};
    return {ok:true};
  } catch(e){ return {rede:true}; }
}

let sincronizando = false;
async function sincronizar(manual){
  if(sincronizando) return;
  const f = fila();
  if(!f.length){ atualizarBarra(); if(manual) toast('Nada na fila'); return; }
  if(!navigator.onLine || !sb){ atualizarBarra(); if(manual) toast('Ainda sem conexão', true); return; }
  sincronizando = true; atualizarBarra('enviando');
  const restam = []; let ok = 0, err = null;
  for(const p of f){
    const r = await enviarPacote(p);
    if(r.ok) ok++;
    else { if(r.erro) err = r.erro; restam.push(r.erro ? {...p, erro:r.erro} : p); }
  }
  sincronizando = false; setFila(restam);
  if(ok) S.lanc.clear();
  if(ok) toast(ok + (ok===1 ? ' lançamento enviado' : ' lançamentos enviados'));
  else if(err) toast('Nao enviado: ' + err, true);
  else if(manual) toast('Ainda sem conexão', true);
  carregarHoje();
}

/* ---------- configuracao e sessao ---------- */
function getCfg(){
  try { const s = JSON.parse(localStorage.getItem(CFG_KEY)||'null');
        if(s && s.url && s.key) return s; } catch(e){}
  const g = window.VN_CONFIG;                       // padrao do config.js
  if(g && g.SUPABASE_URL && g.SUPABASE_CHAVE) return {url:g.SUPABASE_URL, key:g.SUPABASE_CHAVE};
  return null;
}
// se a logo nao existir nesta hospedagem, mostra o selo VN
(function(){ const i = document.getElementById('logo-img');
  if(i) i.onerror = () => { i.remove(); const m = document.getElementById('logo-mark');
    if(m) m.classList.remove('hide'); }; })();

async function boot(){
  const cfg = getCfg();
  if(!cfg || !cfg.url || !cfg.key){ $('setup').classList.remove('hide'); return; }
  try { sb = supabase.createClient(cfg.url, cfg.key); }
  catch(e){ $('setup').classList.remove('hide'); msgBox('setup-msg','Dados inválidos: '+e.message); return; }
  const { data } = await sb.auth.getSession();
  if(data && data.session) await iniciarApp(); else $('login').classList.remove('hide');
}

$('cfg-salvar').onclick = () => {
  const url = $('cfg-url').value.trim().replace(/\/+$/,''), key = $('cfg-key').value.trim();
  if(!/^https:\/\/.+\.supabase\.co$/.test(url)) return msgBox('setup-msg','URL deve ser https://xxxx.supabase.co');
  if(key.length < 20) return msgBox('setup-msg','Chave pública inválida');
  localStorage.setItem(CFG_KEY, JSON.stringify({url,key}));
  location.reload();
};
$('lg-reset').onclick = () => { localStorage.removeItem(CFG_KEY); location.reload(); };

$('lg-entrar').onclick = async () => {
  msgBox('login-msg','');
  const email = $('lg-mail').value.trim(), password = $('lg-senha').value;
  if(!email || !password) return msgBox('login-msg','Informe e-mail e senha');
  $('lg-entrar').disabled = true;
  const { error } = await sb.auth.signInWithPassword({email,password});
  $('lg-entrar').disabled = false;
  if(error) return msgBox('login-msg', error.message);
  $('login').classList.add('hide'); await iniciarApp();
};
$('lg-criar').onclick = async () => {
  msgBox('login-msg','');
  const email = $('lg-mail').value.trim(), password = $('lg-senha').value;
  if(!email || password.length < 6) return msgBox('login-msg','E-mail válido e senha com 6+ caracteres');
  const { error } = await sb.auth.signUp({email,password});
  if(error) return msgBox('login-msg', error.message);
  msgBox('login-msg','Conta criada. Se a confirmação por e-mail estiver ativa, confirme e depois entre.', true);
};
$('btn-sair').onclick = async () => { await sb.auth.signOut(); location.reload(); };

/* ---------- inicializacao ---------- */
async function iniciarApp(){
  $('app').classList.remove('hide');
  const { data:u } = await sb.auth.getUser();
  const uid = u && u.user ? u.user.id : null;
  if(uid){
    const { data:p } = await sb.from('prod_perfis').select('nome,papel').eq('id',uid).maybeSingle();
    if(p){ S.papel = p.papel || 'encarregado'; S.nome = p.nome || ''; }
  }
  $('chip-papel').textContent = eng() ? 'Engenharia' : 'Encarregado';
  document.querySelectorAll('.eng-only').forEach(e=>{ if(!eng()) e.classList.add('hide'); });

  await detectar006();
  await carregarCadastros();
  const h = hojeISO();
  $('f-data').value = h; $('f-data').max = h;
  $('hoje').textContent = dmy(h) + ' (' + dow(h) + ')';
  $('p-mes').value = h.slice(0,7);
  $('l-de').value = addDias(h, -59); $('l-ate').value = h; $('l-ate').max = h;
  renderColab(); verificarData(); atualizarRateio();
  atualizarBarra(); carregarHoje(); sincronizar();
}

/* o banco ja tem o vinculo automatico lancamento -> atividade -> semana? */
async function detectar006(){
  try {
    const r = await sb.from('prod_atividades').select('origem').limit(1);
    S.tem006 = !r.error;
  } catch(e){ S.tem006 = null; return; }      // sem conexao: nao da para saber
  if(S.tem006 === false) avisar006();
}
function avisar006(){
  const t = 'Este banco ainda não tem a migração 006. O lançamento não entra sozinho na '
          + 'atividade nem na Semana, e o esquema vertical fica sem dados. Rode '
          + 'migracoes/006_atividades_automaticas.sql no SQL Editor do Supabase.';
  ['a-aviso','o-aviso'].forEach(id => msgBox(id, t));
}

async function carregarCadastros(){
  let c=null,s=null,l=null;
  try {
    [c,s,l] = await Promise.all([
      sb.from('prod_colaboradores').select('*').eq('ativo',true).order('categoria').order('nome'),
      sb.from('prod_servicos').select('*').eq('ativo',true).order('codigo'),
      sb.from('prod_locais').select('*').eq('ativo',true).order('ordem').order('nome')
    ]);
  } catch(e){ c = {error:{message:e.message}}; }
  if(c && !c.error && c.data && c.data.length){
    S.colab = c.data; S.serv = (s&&s.data)||[]; S.loc = (l&&l.data)||[];
    gravarCache();
  } else {
    const cache = lerCache();
    if(cache && cache.colab && cache.colab.length){
      S.colab = cache.colab; S.serv = cache.serv||[]; S.loc = cache.loc||[];
      toast('Sem conexão: usando os cadastros salvos neste aparelho');
    } else if(c && c.error){
      return toast('Erro ao carregar cadastros: '+c.error.message, true);
    }
  }
  if(eng()){
    try { const pr = await sb.from('prod_precos').select('*'); S.precos = pr.data||[]; } catch(e){}
  }
  const opt = (v,t) => `<option value="${v}">${esc(t)}</option>`;
  $('f-servico').innerHTML = S.serv.map(x=>opt(x.id, x.codigo+' - '+x.nome)).join('');
  $('f-local').innerHTML = '<option value="">Não informado</option>' + htmlOpcoesLocal();
  $('p-servico').innerHTML = '<option value="">Todos</option>' + S.serv.map(x=>opt(x.id, x.codigo+' - '+x.nome)).join('');
  $('a-servico').innerHTML = '<option value="">-</option>' + S.serv.map(x=>opt(x.id, x.codigo+' - '+x.nome)).join('');
  $('a-local').innerHTML = '<option value="">-</option>' + htmlOpcoesLocal();
  $('a-filtro-loc').innerHTML = '<option value="">Todos os locais</option>' + htmlOpcoesLocal();
  $('o-servico').innerHTML = '<option value="">Todos os serviços</option>' +
    S.serv.map(x=>opt(x.id, x.codigo+' - '+x.nome)).join('');
  servicoAtualInfo();
}
const servicoSel = () => S.serv.find(x=>String(x.id)===$('f-servico').value);
function servicoAtualInfo(){
  const s = servicoSel();
  $('h-servico').textContent = s ? [s.material, s.meta_dia?('meta '+nf(s.meta_dia)+' '+s.unidade+'/dia'):null]
    .filter(Boolean).join(' | ') : '';
  $('un-total').textContent = s ? '('+s.unidade+')' : '';
  atualizarRateio();
}
$('f-servico').onchange = servicoAtualInfo;

/* ---------- navegacao ---------- */
document.querySelectorAll('nav button').forEach(b=>{
  b.onclick = () => {
    document.querySelectorAll('nav button').forEach(x=>x.classList.remove('on'));
    b.classList.add('on');
    document.querySelectorAll('.view').forEach(v=>v.classList.remove('on'));
    $('view-'+b.dataset.view).classList.add('on');
    window.scrollTo(0,0);
    const v = b.dataset.view;
    if(v==='semana') carregarSemana();
    if(v==='producao') carregarProducao();
    if(v==='atividades') atualizarAtiv();
    if(v==='obra') carregarObra();
    if(v==='cadastros') renderCadastros();
  };
});
// troca de aba a partir de um botao de dentro de outra tela
function irPara(view){
  const b = document.querySelector('nav button[data-view="'+view+'"]');
  if(b) b.click();
}
// "Lancar aqui": abre a aba Lancar com o local (e o servico) ja escolhidos
function lancarEm(localId, servicoId){
  if(localId && S.loc.some(l=>String(l.id)===String(localId))) $('f-local').value = localId;
  if(servicoId && S.serv.some(s=>String(s.id)===String(servicoId))) $('f-servico').value = servicoId;
  servicoAtualInfo();
  irPara('lancar');
  carregarHoje();
  const l = S.loc.find(x=>String(x.id)===String(localId));
  if(l) toast('Lançando em ' + l.nome);
}
document.querySelectorAll('#c-abas button').forEach(b=>{
  b.onclick = () => {
    document.querySelectorAll('#c-abas button').forEach(x=>x.classList.remove('on'));
    b.classList.add('on');
    ['colab','serv','loc'].forEach(k=>$('c-'+k).classList.toggle('hide', k!==b.dataset.aba));
  };
});

/* ---------- LANCAR ---------- */
function verificarData(){
  const v = $('f-data').value, e = $('e-data');
  if(v && new Date(v+'T12:00:00').getDay()===0){
    e.textContent = 'A obra não trabalha aos domingos. Escolha outra data.';
    e.classList.remove('hide'); return false;
  }
  e.classList.add('hide'); return !!v;
}
$('f-data').onchange = () => { verificarData(); carregarHoje(); };

document.querySelectorAll('#f-modo button').forEach(b=>{
  b.onclick = () => {
    document.querySelectorAll('#f-modo button').forEach(x=>x.classList.remove('on'));
    b.classList.add('on'); S.modo = b.dataset.modo;
    $('box-total').classList.toggle('hide', S.modo==='individual');
    renderColab(); atualizarRateio();
  };
});

function colabVisiveis(){
  const q = $('f-busca').value.trim().toLowerCase(), f = $('f-filtro').value;
  return S.colab.filter(c =>
    (!f || c.categoria===f) &&
    (!q || c.nome.toLowerCase().includes(q) || String(c.matricula).includes(q)));
}
function renderColab(){
  const lista = colabVisiveis();
  if(!lista.length){ $('lista-colab').innerHTML = '<div class="empty">Nenhum colaborador encontrado.</div>'; return; }
  $('lista-colab').innerHTML = lista.map(c=>{
    const on = S.sel.has(c.id), it = S.sel.get(c.id) || {};
    const tag = c.categoria==='Profissional' ? '<span class="tag p">Prof</span>' : '<span class="tag s">Serv</span>';
    const qtd = (S.modo==='individual' && on)
      ? `<div class="qt"><input type="number" step="0.001" min="0" inputmode="decimal"
           data-q="${c.id}" value="${it.quantidade??''}" placeholder="qtd"></div>` : '';
    return `<label class="pk ${on?'on':''}">
      <input type="checkbox" data-c="${c.id}" ${on?'checked':''}>
      <div class="who"><b>${esc(c.nome)}</b><small>${c.matricula} | ${esc(c.funcao||c.categoria)}</small></div>
      ${qtd}${tag}</label>`;
  }).join('');
  $('lista-colab').querySelectorAll('[data-c]').forEach(cb=>{
    cb.onchange = () => {
      const id = Number(cb.dataset.c);
      if(cb.checked) S.sel.set(id, S.sel.get(id) || {quantidade:''}); else S.sel.delete(id);
      renderColab(); atualizarRateio();
    };
  });
  $('lista-colab').querySelectorAll('[data-q]').forEach(inp=>{
    inp.oninput = () => {
      const id = Number(inp.dataset.q);
      S.sel.set(id, {quantidade: inp.value});
      atualizarRateio();
    };
  });
  $('cont-sel').textContent = S.sel.size + (S.sel.size===1?' selecionado':' selecionados');
}
$('f-busca').oninput = renderColab;
$('f-filtro').onchange = renderColab;
$('b-todos').onclick = () => { colabVisiveis().forEach(c=>{ if(!S.sel.has(c.id)) S.sel.set(c.id,{quantidade:''}); });
  renderColab(); atualizarRateio(); };
$('b-limpar').onclick = () => { S.sel.clear(); renderColab(); atualizarRateio(); };

function atualizarRateio(){
  const box = $('box-rateio'), s = servicoSel(), n = S.sel.size;
  if(S.modo==='individual'){
    let t = 0; S.sel.forEach(v=>t += Number(v.quantidade||0));
    box.classList.toggle('hide', !n);
    box.innerHTML = `Total informado: <b>${nf(t,3)} ${s?s.unidade:''}</b> em ${n} colaborador(es).`;
    return;
  }
  const total = Number($('f-total').value||0);
  if(!n || !total){ box.classList.add('hide'); return; }
  const q = ratear(total, n);
  const meta = s && s.meta_dia ? Number(s.meta_dia) : null;
  const med = total/n;
  const aviso = meta ? ` Meta: ${nf(meta)} ${s.unidade}/dia (${med>=meta?'atingida':'abaixo em '+nf(meta-med)+' '+s.unidade}).` : '';
  box.classList.remove('hide');
  box.innerHTML = `Rateio igual: <b>${nf(q[0],3)} ${s?s.unidade:''}</b> para cada um dos ${n}`
    + (q[1]!==undefined && q[0]!==q[1] ? ` (o 1º fica com ${nf(q[0],3)} e os demais com ${nf(q[1],3)} para fechar o total)` : '')
    + '.' + aviso;
}
$('f-total').oninput = atualizarRateio;

$('b-salvar').onclick = async () => {
  msgBox('lanc-msg','');
  if(!verificarData()) return toast('Verifique a data', true);
  const s = servicoSel();
  if(!s) return toast('Escolha o serviço', true);
  if(!S.sel.size) return toast('Selecione quem executou', true);
  const horas = Number($('f-horas').value||0);
  let total = 0, itens = [];
  if(S.modo==='equipe'){
    total = Number($('f-total').value||0);
    if(total<=0) return toast('Informe a quantidade total', true);
    const ids = [...S.sel.keys()], q = ratear(total, ids.length);
    itens = ids.map((id,i)=>({colaborador_id:id, quantidade:q[i], horas}));
  } else {
    S.sel.forEach((v,id)=>{ const q = Number(v.quantidade||0); total += q;
      itens.push({colaborador_id:id, quantidade:q, horas}); });
    if(total<=0) return toast('Informe a quantidade de cada um', true);
  }
  const loc = S.loc.find(x=>String(x.id)===$('f-local').value);
  const pacote = {
    ap: { uid_local: novoUid(), data: $('f-data').value, servico_id: s.id,
          local_id: $('f-local').value ? Number($('f-local').value) : null,
          modo: S.modo, quantidade_total: Math.round(total*1000)/1000,
          observacao: $('f-obs').value.trim() || null },
    itens,
    resumo: { servico: s.codigo+' - '+s.nome, unidade: s.unidade, local: loc?loc.nome:null,
              total: Math.round(total*1000)/1000, n: itens.length, data: $('f-data').value }
  };
  $('b-salvar').disabled = true;
  const r = await enviarPacote(pacote);
  $('b-salvar').disabled = false;
  if(r.erro) return toast('Erro: '+r.erro, true);
  if(r.rede){
    enfileirar(pacote);
    toast('Sem conexão: guardado no aparelho, sobe sozinho quando a internet voltar');
  } else {
    toast('Lançamento salvo: '+nf(total,3)+' '+s.unidade+' / '+itens.length+' colaborador(es)'
          + (S.tem006 === false ? '' : ' | entrou na Semana e na atividade'));
  }
  S.lanc.clear();                       // a lista de lancamentos da atividade mudou
  S.sel.clear(); $('f-total').value=''; $('f-obs').value='';
  renderColab(); atualizarRateio(); carregarHoje();
};

async function carregarHoje(){
  const d = $('f-data').value || hojeISO();
  const box = $('hoje-lista');
  // 1. o que ainda esta guardado neste aparelho
  const pend = fila().filter(p => p.ap.data === d);
  let html = pend.map((p,idx)=>`<div class="act pend">
      <span class="st">${p.erro?'Nao enviado':'Aguardando envio'}</span>
      <h4>${esc(p.resumo.servico)}</h4>
      <div class="sub">${esc(p.resumo.local||'Local não informado')} | ${p.resumo.n} colaborador(es) | ${p.ap.modo==='equipe'?'rateio igual':'individual'}</div>
      <div class="row"><div><i>Total</i>${nf(p.resumo.total,3)} ${esc(p.resumo.unidade)}</div>
        <div><i>Por pessoa</i>${nf(p.resumo.total/p.resumo.n,3)} ${esc(p.resumo.unidade)}</div></div>
      ${p.erro?`<div class="sub" style="margin:8px 0 0;color:var(--warn)">Recusado: ${esc(p.erro)}</div>`:''}
      <div class="acts-b"><button class="btn sec sm" data-descarta="${idx}">Descartar</button></div>
    </div>`).join('');

  // 2. o que ja esta no banco
  let data=null, error=null;
  try { const r = await sb.from('vw_prod_producao').select('*').eq('data',d).order('apontamento_id');
        data=r.data; error=r.error; }
  catch(e){ error={message:'Sem conexão: mostrando apenas o que está guardado neste aparelho'}; }

  if(error){
    box.innerHTML = html + `<div class="empty">${esc(error.message)}</div>`;
  } else if(!data || !data.length){
    box.innerHTML = html + (html ? '' : '<div class="empty">Nenhum lançamento em '+dmy(d)+'.</div>');
  } else {
    const grupos = {};
    data.forEach(r=>{ (grupos[r.apontamento_id] = grupos[r.apontamento_id] || {r, itens:[]}).itens.push(r); });
    html += Object.values(grupos).map(g=>{
      const t = g.itens.reduce((a,b)=>a+Number(b.quantidade),0);
      return `<div class="act">
        <h4>${esc(g.r.servico_codigo)} - ${esc(g.r.servico)}</h4>
        <div class="sub">${esc(g.r.local||'Local não informado')} | ${g.itens.length} colaborador(es) | ${g.r.modo==='equipe'?'rateio igual':'individual'}</div>
        <div class="row"><div><i>Total</i>${nf(t,3)} ${esc(g.r.unidade)}</div>
          <div><i>Por pessoa</i>${nf(t/g.itens.length,3)} ${esc(g.r.unidade)}</div>
          <div><i>Horas</i>${nf(g.r.horas)} h</div></div>
        ${g.r.observacao?`<div class="sub" style="margin:8px 0 0">Obs.: ${esc(g.r.observacao)}</div>`:''}
        <div class="acts-b"><button class="btn sec sm" data-del="${g.r.apontamento_id}">Excluir</button></div>
      </div>`;
    }).join('');
    box.innerHTML = html;
  }

  box.querySelectorAll('[data-descarta]').forEach(b=>{
    b.onclick = () => {
      if(!confirm('Descartar este lançamento guardado? Ele não sera enviado.')) return;
      const alvo = pend[Number(b.dataset.descarta)];
      setFila(fila().filter(x => x.ap.uid_local !== alvo.ap.uid_local));
      toast('Lançamento descartado'); carregarHoje();
    };
  });
  box.querySelectorAll('[data-del]').forEach(b=>{
    b.onclick = async () => {
      if(!confirm('Excluir este lançamento?')) return;
      const { error } = await sb.from('prod_apontamentos').delete().eq('id', Number(b.dataset.del));
      if(error) return toast('Não foi possível excluir: '+error.message, true);
      toast('Lançamento excluído'); carregarHoje();
    };
  });
}

/* ---------- PRODUCAO ---------- */
let PROD = [];
function periodo(){
  const m = $('p-mes').value || hojeISO().slice(0,7);
  const [y,mm] = m.split('-').map(Number);
  const fim = new Date(y, mm, 0);
  return { ini: m+'-01', fim: m+'-'+String(fim.getDate()).padStart(2,'0'), rot:m };
}
async function carregarProducao(){
  const p = periodo();
  let q = sb.from('vw_prod_valores').select('*').gte('data',p.ini).lte('data',p.fim)
            .order('data').order('colaborador');
  if($('p-servico').value) q = q.eq('servico_id', Number($('p-servico').value));
  if($('p-cat').value) q = q.eq('categoria', $('p-cat').value);
  let data=null, error=null;
  try { const r = await q; data=r.data; error=r.error; }
  catch(e){ error = {message:'Sem conexão. A consulta de produção precisa de internet.'}; }
  if(error){ $('p-kpis').innerHTML=''; $('p-serv').innerHTML=''; $('p-lanc').innerHTML='';
    $('p-colab').innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  PROD = data||[];
  renderKpis(); renderPorColab(); renderPorServico(); renderRup(); renderLanc();
}
$('p-buscar').onclick = carregarProducao;
$('p-mes').onchange = carregarProducao;
$('p-servico').onchange = carregarProducao;
$('p-cat').onchange = carregarProducao;
$('p-imprimir').onclick = () => window.print();

function renderKpis(){
  const dias = new Set(PROD.map(r=>r.data)).size;
  const pessoas = new Set(PROD.map(r=>r.colaborador_id)).size;
  const hh = PROD.reduce((a,b)=>a+Number(b.horas||0),0);
  const val = PROD.reduce((a,b)=>a+Number(b.valor||0),0);
  let k = `<div class="kpi"><span>Dias com produção</span><b>${dias}</b></div>
    <div class="kpi"><span>Colaboradores</span><b>${pessoas}</b></div>
    <div class="kpi"><span>Horas apontadas</span><b>${nf(hh,1)}</b><small>HH no período</small></div>`;
  k += eng()
    ? `<div class="kpi ac"><span>Valor do período</span><b>${money(val)}</b><small>produção x preço unit.</small></div>`
    : `<div class="kpi"><span>Lançamentos</span><b>${PROD.length}</b></div>`;
  $('p-kpis').innerHTML = k;
}
function renderPorColab(){
  if(!PROD.length) return $('p-colab').innerHTML = '<div class="empty">Sem produção no período.</div>';
  const m = new Map();
  PROD.forEach(r=>{
    const k = r.colaborador_id;
    if(!m.has(k)) m.set(k,{nome:r.colaborador, mat:r.matricula, cat:r.categoria, fun:r.funcao,
      dias:new Set(), hh:0, val:0, serv:new Map()});
    const o = m.get(k);
    o.dias.add(r.data); o.hh += Number(r.horas||0); o.val += Number(r.valor||0);
    const sk = r.servico_codigo;
    if(!o.serv.has(sk)) o.serv.set(sk,{q:0, un:r.unidade});
    o.serv.get(sk).q += Number(r.quantidade||0);
  });
  const linhas = [...m.values()].sort((a,b)=>b.val-a.val || a.nome.localeCompare(b.nome));
  const tv = eng();
  $('p-colab').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Matrícula</th><th>Colaborador</th><th>Função</th><th class="n">Dias</th>
    <th class="n">HH</th><th>Produção</th>${tv?'<th class="n">Valor</th>':''}</tr></thead><tbody>
    ${linhas.map(o=>`<tr>
      <td>${esc(o.mat)}</td><td>${esc(o.nome)}</td><td>${esc(o.fun||o.cat)}</td>
      <td class="n">${o.dias.size}</td><td class="n">${nf(o.hh,1)}</td>
      <td>${[...o.serv].map(([c,v])=>c+': '+nf(v.q,2)+' '+v.un).join(' | ')}</td>
      ${tv?`<td class="n val">${money(o.val)}</td>`:''}</tr>`).join('')}
    </tbody>${tv?`<tfoot><tr><td colspan="6">TOTAL</td>
      <td class="n">${money(linhas.reduce((a,b)=>a+b.val,0))}</td></tr></tfoot>`:''}
    </table></div>`;
}
function renderPorServico(){
  if(!PROD.length) return $('p-serv').innerHTML = '';
  const m = new Map();
  PROD.forEach(r=>{
    const k = r.servico_codigo;
    if(!m.has(k)) m.set(k,{nome:r.servico, un:r.unidade, meta:r.meta_dia, q:0, hh:0, val:0, dias:new Set()});
    const o = m.get(k);
    o.q += Number(r.quantidade||0); o.hh += Number(r.horas||0);
    o.val += Number(r.valor||0); o.dias.add(r.data);
  });
  const tv = eng();
  $('p-serv').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Código</th><th>Serviço</th><th class="n">Quantidade</th><th>Un.</th>
    <th class="n">HH</th><th class="n">un/HH</th><th class="n">Meta/dia</th>${tv?'<th class="n">Valor</th>':''}
    </tr></thead><tbody>
    ${[...m].map(([c,o])=>{
      const prod = o.hh ? o.q/o.hh : null;
      return `<tr><td>${esc(c)}</td><td>${esc(o.nome)}</td>
        <td class="n">${nf(o.q,2)}</td><td>${esc(o.un)}</td>
        <td class="n">${nf(o.hh,1)}</td><td class="n">${nf(prod,3)}</td>
        <td class="n">${nf(o.meta)}</td>${tv?`<td class="n val">${money(o.val)}</td>`:''}</tr>`;
    }).join('')}</tbody></table></div>`;
}
function renderLanc(){
  if(!PROD.length) return $('p-lanc').innerHTML = '';
  const tv = eng();
  $('p-lanc').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Data</th><th>Dia</th><th>Colaborador</th><th>Serviço</th><th>Local</th>
    <th class="n">Qtd</th><th>Un.</th><th class="n">HH</th>${tv?'<th class="n">Valor</th>':''}
    </tr></thead><tbody>
    ${PROD.map(r=>`<tr><td>${dmy(r.data)}</td><td>${dow(r.data)}</td>
      <td>${esc(r.colaborador)}</td><td>${esc(r.servico_codigo)}</td><td>${esc(r.local||'-')}</td>
      <td class="n">${nf(r.quantidade,3)}</td><td>${esc(r.unidade)}</td><td class="n">${nf(r.horas,1)}</td>
      ${tv?`<td class="n val">${money(r.valor)}</td>`:''}</tr>`).join('')}
    </tbody></table></div>`;
}
$('p-csv').onclick = () => {
  if(!PROD.length) return toast('Nada para exportar', true);
  const tv = eng();
  const cab = ['Data','Dia','Matrícula','Colaborador','Categoria','Função','Código','Serviço',
    'Local','Quantidade','Unidade','Horas'].concat(tv?['Preço unitário','Valor']:[]);
  const linhas = PROD.map(r=>[r.data, dow(r.data), r.matricula, r.colaborador, r.categoria,
    r.funcao||'', r.servico_codigo, r.servico, r.local||'', String(r.quantidade).replace('.',','),
    r.unidade, String(r.horas).replace('.',',')]
    .concat(tv?[String(r.preco_unitario??'').replace('.',','), String(r.valor??'').replace('.',',')]:[]));
  const csv = '﻿' + [cab, ...linhas].map(l=>l.map(c=>`"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download = 'producao_villa_ninita_'+periodo().rot+'.csv'; a.click();
  toast('CSV gerado');
};


/* ---------- SEMANA: programacao e realizado ---------- */
let PROG = [], PRODSEM = [];
const diaMs = 86400000;
function segunda(iso){
  const d = new Date((iso||hojeISO())+'T12:00:00');
  const w = d.getDay();                        // 0 dom ... 6 sab
  d.setDate(d.getDate() - (w === 0 ? 6 : w - 1));
  return d.toISOString().slice(0,10);
}
function diasSemana(iso){
  const ini = new Date(segunda(iso)+'T12:00:00'), out = [];
  for(let i=0;i<6;i++){                        // segunda a sabado, sem domingo
    const d = new Date(ini.getTime() + i*diaMs);
    out.push(d.toISOString().slice(0,10));
  }
  return out;
}
async function carregarSemana(){
  if(!$('w-ref').value) $('w-ref').value = hojeISO();
  const dias = diasSemana($('w-ref').value);
  $('w-periodo').textContent = 'De ' + dmy(dias[0]) + ' (seg) a ' + dmy(dias[5]) + ' (sáb) - domingo sem produção';
  $('w-dia').innerHTML = dias.map(d=>`<option value="${d}">${dow(d)} ${dmy(d).slice(0,5)}</option>`).join('');
  $('w-local').innerHTML = '<option value="">Não informado</option>' + htmlOpcoesLocal();
  $('w-servico').innerHTML = S.serv.map(x=>`<option value="${x.id}">${esc(x.codigo+' - '+x.nome)}</option>`).join('');
  let data=null, error=null;
  try {
    const [p,l] = await Promise.all([
      sb.from('vw_prod_programado').select('*').gte('data',dias[0]).lte('data',dias[5]).order('data'),
      sb.from('vw_prod_producao').select('*').gte('data',dias[0]).lte('data',dias[5]).order('data')
    ]);
    data = p.data; error = p.error; PRODSEM = (l && l.data) || [];
  }
  catch(e){ error={message:'Sem conexão. A programação precisa de internet.'}; }
  if(error){ $('w-grade').innerHTML = `<div class="empty">${esc(error.message)}</div>`; return; }
  PROG = data||[]; renderSemana(dias);
}
// lancamentos da semana que pertencem a esta linha da programacao
function lancDaProg(p){
  return PRODSEM.filter(x => x.data === p.data && x.servico_id === p.servico_id &&
    (p.local_id == null
      ? true
      : (x.local_id != null ? x.local_id === p.local_id : x.local === p.local)));
}
$('w-ref').onchange = carregarSemana;
$('w-hoje').onclick = () => { $('w-ref').value = hojeISO(); carregarSemana(); };
$('w-ant').onclick  = () => { const d=new Date(segunda($('w-ref').value)+'T12:00:00');
  d.setDate(d.getDate()-7); $('w-ref').value=d.toISOString().slice(0,10); carregarSemana(); };
$('w-prox').onclick = () => { const d=new Date(segunda($('w-ref').value)+'T12:00:00');
  d.setDate(d.getDate()+7); $('w-ref').value=d.toISOString().slice(0,10); carregarSemana(); };

function renderSemana(dias){
  $('w-grade').innerHTML = dias.map(dia=>{
    const itens = PROG.filter(p=>p.data===dia);
    const corpo = itens.length ? itens.map(p=>{
      const at = p.atingimento==null ? null : Number(p.atingimento);
      const cor = at==null ? '' : at>=1 ? 'meta-ok' : 'meta-no';
      const real = p.realizado==null ? 'sem apontamento'
        : nf(p.realizado,2)+' '+p.unidade+(at!=null?` <span class="${cor}">(${nf(at*100,0)}% da meta)</span>`:'');
      const rup = (p.realizado>0 && p.hh_realizado>0) ? nf(p.hh_realizado/p.realizado,3)+' Hh/'+p.unidade : '-';
      const lanc = lancDaProg(p);
      const nap = new Set(lanc.map(x=>x.apontamento_id)).size;
      return `<div class="prog">
        <b>${esc(p.servico_codigo)} - ${esc(p.servico)}
          ${p.origem==='lancamento'?'<span class="selo">lançado sem programação</span>':''}</b>
        <div class="sub">${esc(p.local||'Local não informado')}${
          p.atividade?' &middot; atividade: '+esc(p.atividade):''}</div>
        <div class="row">
          <div><i>Meta</i>${p.meta_quantidade==null?'-':nf(p.meta_quantidade,2)+' '+esc(p.unidade)}</div>
          <div><i>Realizado</i>${real}</div>
          <div><i>Equipe</i>${p.efetivo_previsto} prev. / ${p.efetivo_real||0} real</div>
          <div><i>RUP do dia</i>${rup}</div>
        </div>
        ${p.observacao?`<div class="sub" style="margin-top:7px">${esc(p.observacao)}</div>`:''}
        <div class="acts-b">
          ${nap?`<button class="btn sec sm" data-wlanc="${p.programacao_id}">Lançamentos (${nap})</button>`:''}
          ${p.atividade_id?`<button class="btn sec sm" data-wativ="${p.local_id||''}">Ver atividade</button>`:''}
          ${eng()?`<button class="btn sec sm" data-prog="${p.programacao_id}">Editar</button>`:''}
        </div>
        <div class="lanc hide" data-wbox="${p.programacao_id}"></div>
      </div>`;
    }).join('') : '<div class="empty" style="padding:14px">Nada programado</div>';
    return `<div class="card dia"><h3>${dow(dia)} - ${dmy(dia)}</h3>${corpo}</div>`;
  }).join('');
  $('w-grade').querySelectorAll('[data-prog]').forEach(b=>
    b.onclick = () => abrirProg(Number(b.dataset.prog)));
  $('w-grade').querySelectorAll('[data-wlanc]').forEach(b=>{
    b.onclick = () => {
      const id = Number(b.dataset.wlanc);
      const box = $('w-grade').querySelector(`[data-wbox="${id}"]`);
      const p = PROG.find(x=>x.programacao_id===id);
      if(!box || !p) return;
      const abrir = box.classList.contains('hide');
      box.classList.toggle('hide', !abrir);
      if(abrir && !box.dataset.pronto){
        box.innerHTML = htmlLancTabela(lancDaProg(p), p.unidade);
        box.dataset.pronto = '1';
      }
    };
  });
  $('w-grade').querySelectorAll('[data-wativ]').forEach(b=>{
    b.onclick = () => { $('a-filtro').value = ''; $('a-filtro-loc').value = b.dataset.wativ || '';
      irPara('atividades'); };
  });
}

/* tabela de lancamentos: usada na Semana, nas Atividades e no esquema da obra */
function htmlLancTabela(rows, un){
  if(!rows || !rows.length) return '<div class="empty">Nenhum lançamento ainda.</div>';
  const grupos = new Map();
  rows.forEach(x=>{
    if(!grupos.has(x.apontamento_id)) grupos.set(x.apontamento_id, {...x, itens:[]});
    grupos.get(x.apontamento_id).itens.push(x);
  });
  const lista = [...grupos.values()].sort((a,b)=> a.data < b.data ? -1 : a.data > b.data ? 1 : 0);
  const soma = (g,k) => g.itens.reduce((a,b)=>a+Number(b[k]||0),0);
  const totQ = lista.reduce((a,g)=>a+soma(g,'quantidade'),0);
  const totH = lista.reduce((a,g)=>a+soma(g,'horas'),0);
  return `<div class="tw"><table><thead><tr>
    <th>Data</th><th>Dia</th><th>Local</th><th class="n">Qtd</th>
    <th class="n">Pessoas</th><th class="n">HH</th><th>Equipe</th></tr></thead><tbody>
    ${lista.map(g=>`<tr>
      <td>${dmy(g.data)}</td><td>${dow(g.data)}</td><td>${esc(g.local||'-')}</td>
      <td class="n">${nf(soma(g,'quantidade'),3)} ${esc(g.unidade||un||'')}</td>
      <td class="n">${g.itens.length}</td><td class="n">${nf(soma(g,'horas'),1)}</td>
      <td>${esc(g.itens.map(i=>primeiroNome(i.colaborador)).join(', '))}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">TOTAL</td><td class="n">${nf(totQ,3)}</td>
    <td></td><td class="n">${nf(totH,1)}</td><td></td></tr></tfoot></table></div>`;
}

/* lancamentos de uma atividade, buscados sob demanda e guardados em memoria */
async function lancDaAtividade(id){
  if(S.lanc.has(id)) return S.lanc.get(id);
  let r;
  try { r = await sb.from('vw_prod_producao').select('*').eq('atividade_id', id).order('data'); }
  catch(e){ return {erro:'Sem conexão para buscar os lançamentos.'}; }
  if(r.error) return {erro: semView(r.error)
    ? 'Rode a migração 006 para ver os lançamentos por atividade.' : r.error.message};
  const out = {rows: r.data||[]};
  S.lanc.set(id, out);
  return out;
}

function pickEquipe(sel){
  S.progSel = new Set(sel||[]);
  const render = () => {
    $('w-equipe').innerHTML = S.colab.map(c=>{
      const on = S.progSel.has(c.id);
      const tag = c.categoria==='Profissional'?'<span class="tag p">Prof</span>':'<span class="tag s">Serv</span>';
      return `<label class="pk ${on?'on':''}"><input type="checkbox" data-w="${c.id}" ${on?'checked':''}>
        <div class="who"><b>${esc(c.nome)}</b><small>${c.matricula} | ${esc(c.funcao||c.categoria)}</small></div>${tag}</label>`;
    }).join('');
    $('w-cont').textContent = '(' + S.progSel.size + ')';
    $('w-equipe').querySelectorAll('[data-w]').forEach(cb=> cb.onchange = () => {
      const id = Number(cb.dataset.w);
      cb.checked ? S.progSel.add(id) : S.progSel.delete(id);
      render(); sugerirMeta();
    });
  };
  render();
}
function sugerirMeta(){
  const s = S.serv.find(x=>String(x.id)===$('w-servico').value);
  $('w-un').textContent = s ? '('+s.unidade+')' : '';
  const box = $('w-sugestao'), n = S.progSel ? S.progSel.size : 0;
  if(!s || !s.meta_dia || !n){ box.classList.add('hide'); return; }
  const sug = Number(s.meta_dia) * n;
  box.classList.remove('hide');
  box.innerHTML = `Meta de referência do cadastro: <b>${nf(s.meta_dia)} ${s.unidade}/dia</b> por pessoa.
    Para ${n} colaborador(es): <b>${nf(sug,2)} ${s.unidade}</b> no dia.
    <button class="btn sec sm" id="w-usar" style="margin-left:8px">Usar</button>`;
  $('w-usar').onclick = () => { $('w-meta').value = Math.round(sug*1000)/1000; };
}
$('w-servico').onchange = sugerirMeta;

function abrirProg(id){
  const p = PROG.find(x=>x.programacao_id===id) || {};
  $('w-form-tit').textContent = id ? 'Editar programação' : 'Programar serviço';
  $('w-id').value = p.programacao_id || '';
  if(p.data) $('w-dia').value = p.data;
  $('w-servico').value = p.servico_id || (S.serv[0]&&S.serv[0].id) || '';
  $('w-local').value = '';
  if(p.local){ const l = S.loc.find(x=>x.nome===p.local); if(l) $('w-local').value = l.id; }
  $('w-meta').value = p.meta_quantidade ?? '';
  $('w-horas').value = p.horas_previstas ?? 8;
  $('w-obs').value = p.observacao || '';
  pickEquipe(p.colaborador_ids || []);
  sugerirMeta();
  $('w-excluir').classList.toggle('hide', !id);
  $('w-form').classList.remove('hide');
  $('w-form').scrollIntoView({behavior:'smooth'});
}
$('w-nova').onclick = () => abrirProg(null);
$('w-cancelar').onclick = () => $('w-form').classList.add('hide');
$('w-salvar').onclick = async () => {
  const reg = {
    data: $('w-dia').value,
    servico_id: Number($('w-servico').value),
    local_id: $('w-local').value ? Number($('w-local').value) : null,
    colaborador_ids: [...(S.progSel||[])],
    meta_quantidade: $('w-meta').value === '' ? null : Number($('w-meta').value),
    horas_previstas: Number($('w-horas').value||8),
    observacao: $('w-obs').value.trim() || null
  };
  // linha que a engenharia programou deixa de ser "lançado sem programação"
  if(S.tem006) reg.origem = 'manual';
  if(!reg.data || !reg.servico_id) return toast('Informe o dia e o serviço', true);
  const id = $('w-id').value;
  const { error } = id ? await sb.from('prod_programacao').update(reg).eq('id',Number(id))
                       : await sb.from('prod_programacao').insert(reg);
  if(error){
    if(error.code === '23505') return toast('Esse serviço já está programado nesse dia e local', true);
    return toast(error.message, true);
  }
  toast('Programação salva'); $('w-form').classList.add('hide'); carregarSemana();
};
$('w-excluir').onclick = async () => {
  const id = Number($('w-id').value); if(!id) return;
  if(!confirm('Excluir esta programação?')) return;
  const { error } = await sb.from('prod_programacao').delete().eq('id',id);
  if(error) return toast(error.message, true);
  toast('Programação excluída'); $('w-form').classList.add('hide'); carregarSemana();
};

// no Lancar: puxa a equipe programada para a data e o servico escolhidos
$('b-programada').onclick = async () => {
  const s = servicoSel(); const d = $('f-data').value;
  if(!s || !d) return toast('Escolha a data e o serviço primeiro', true);
  let r;
  try { r = await sb.from('prod_programacao').select('colaborador_ids,meta_quantidade,horas_previstas')
          .eq('data',d).eq('servico_id',s.id).maybeSingle(); }
  catch(e){ return toast('Sem conexão para buscar a programação', true); }
  if(r.error) return toast(r.error.message, true);
  if(!r.data || !r.data.colaborador_ids || !r.data.colaborador_ids.length)
    return toast('Nada programado para esse serviço nesse dia', true);
  S.sel.clear();
  r.data.colaborador_ids.forEach(id => { if(S.colab.some(c=>c.id===id)) S.sel.set(id,{quantidade:''}); });
  if(r.data.horas_previstas) $('f-horas').value = r.data.horas_previstas;
  renderColab(); atualizarRateio();
  toast(S.sel.size + ' colaborador(es) da programação' +
    (r.data.meta_quantidade ? ' | meta do dia: ' + nf(r.data.meta_quantidade,2) + ' ' + s.unidade : ''));
};

/* ---------- RUP (metodo Souza) ---------- */
function calcRup(linhas){
  const porDia = new Map();
  linhas.forEach(r=>{
    const o = porDia.get(r.data) || {q:0,h:0};
    o.q += Number(r.quantidade||0); o.h += Number(r.horas||0);
    porDia.set(r.data,o);
  });
  const dias = [...porDia].map(([d,o])=>({d, q:o.q, h:o.h, rup: o.q>0 ? o.h/o.q : null}))
                          .filter(x=>x.rup!=null).sort((a,b)=> a.d < b.d ? -1 : 1);
  const Q = dias.reduce((a,b)=>a+b.q,0), H = dias.reduce((a,b)=>a+b.h,0);
  const cum = Q>0 ? H/Q : null;
  let pot = null;
  if(cum!=null){
    const bons = dias.filter(x=>x.rup<=cum).map(x=>x.rup).sort((a,b)=>a-b);
    if(bons.length) pot = bons.length%2 ? bons[(bons.length-1)/2]
                       : (bons[bons.length/2-1]+bons[bons.length/2])/2;
  }
  return {dias, Q, H, cum, pot};
}
function renderRup(){
  if(!PROD.length) return $('p-rup').innerHTML = '';
  const porServ = new Map();
  PROD.forEach(r=>{
    if(!porServ.has(r.servico_codigo))
      porServ.set(r.servico_codigo, {nome:r.servico, un:r.unidade, linhas:[]});
    porServ.get(r.servico_codigo).linhas.push(r);
  });
  const linhas = [...porServ].map(([cod,o])=>{
    const k = calcRup(o.linhas);
    const melhor = k.dias.length ? k.dias.reduce((a,b)=> b.rup < a.rup ? b : a) : null;
    const pior   = k.dias.length ? k.dias.reduce((a,b)=> b.rup > a.rup ? b : a) : null;
    const ganho  = (k.cum!=null && k.pot!=null && k.cum>0) ? (k.cum - k.pot)/k.cum : null;
    return {cod, ...o, ...k, melhor, pior, ganho};
  });
  $('p-rup').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Código</th><th>Serviço</th><th class="n">Quantidade</th><th class="n">Hh</th>
    <th class="n">RUP cum.</th><th class="n">RUP pot.</th><th class="n">Melhor dia</th>
    <th class="n">Pior dia</th><th class="n">Ganho possível</th></tr></thead><tbody>
    ${linhas.map(o=>`<tr>
      <td>${esc(o.cod)}</td><td>${esc(o.nome)}</td>
      <td class="n">${nf(o.Q,2)} ${esc(o.un)}</td><td class="n">${nf(o.H,1)}</td>
      <td class="n">${nf(o.cum,3)}</td>
      <td class="n meta-ok">${nf(o.pot,3)}</td>
      <td class="n">${o.melhor?nf(o.melhor.rup,3)+' ('+dmy(o.melhor.d).slice(0,5)+')':'-'}</td>
      <td class="n">${o.pior?nf(o.pior.rup,3)+' ('+dmy(o.pior.d).slice(0,5)+')':'-'}</td>
      <td class="n">${o.ganho!=null?nf(o.ganho*100,1)+'%':'-'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="hint" style="margin-top:8px;font-size:12px;color:var(--muted)">
      Unidade da RUP: Hh por unidade do serviço. Ganho possível é o quanto a RUP cumulativa
      cairia se todos os dias rendessem como os melhores.</div>`;
}

/* ---------- ATIVIDADES ---------- */
let ATIV = [];
async function carregarAtividades(){
  let data=null, error=null;
  // a view traz inicio e fim pelos lancamentos, avanco e RUP
  try { const r = await sb.from('vw_prod_atividades').select('*'); data=r.data; error=r.error; }
  catch(e){ error = {message:'Sem conexão. A lista de atividades precisa de internet.'}; }
  if(error && semView(error)){                 // banco ainda sem a migracao 006
    avisar006();
    try { const r = await sb.from('prod_atividades').select('*'); data=r.data; error=r.error; }
    catch(e){ error = {message:'Sem conexão. A lista de atividades precisa de internet.'}; }
  }
  if(error) return $('a-lista').innerHTML = `<div class="empty">${esc(error.message)}</div>`;
  ATIV = (data||[]).map(normAtiv);
  renderAtividades();
}
const refiltrarAtiv = () => S.ativVisao === 'linha' ? renderLinha() : renderAtividades();
$('a-filtro').onchange = refiltrarAtiv;
$('a-filtro-loc').onchange = refiltrarAtiv;
$('a-atualizar').onclick = () => { S.lanc.clear(); atualizarAtiv(); };
// recarrega a aba inteira respeitando a visao escolhida (cartoes ou linha)
async function atualizarAtiv(){
  await carregarAtividades();
  if(S.ativVisao === 'linha') await carregarLinha();
}

const ordemSt = {'Em andamento':0, 'Paralisada':1, 'Não iniciada':2, 'Concluída':3};
const STATUS = ['Não iniciada','Em andamento','Paralisada','Concluída'];
/* Seletor de status no proprio cartao: marcar "Concluída" ou devolver para
   "Em andamento" sem abrir o formulario de edicao. So a engenharia grava
   atividade (politica ativ_escrita), entao o seletor so aparece para ela. */
function htmlStatusSel(a){
  if(!eng()) return '';
  return `<select class="st-sel" data-st="${a.id}" title="Mudar o status desta atividade">
    ${STATUS.map(x=>`<option${x===a.status?' selected':''}>${esc(x)}</option>`).join('')}
  </select>`;
}
/* Filtrar por um pavimento tem de trazer o que foi apontado nele e tambem
   nos seus apartamentos; senao a unidade some da lista e parece que nao
   foi lancada. Filtrar por uma unidade traz so ela. */
function locaisDoFiltro(id){
  const n = Number(id), ids = new Set([n]);
  S.loc.forEach(l => { if(ehUnidade(l) && paiDaUnidade(l) === n) ids.add(Number(l.id)); });
  return ids;
}
function renderAtividades(){
  const f = $('a-filtro').value, fl = $('a-filtro-loc').value;
  const lista = ATIV
    .filter(a => (!f || a.status===f) && (!fl || locaisDoFiltro(fl).has(Number(a.local_id))))
    .sort((a,b) => (ordemSt[a.status]??9) - (ordemSt[b.status]??9)
      || String(b.ultimo_lancamento||'').localeCompare(String(a.ultimo_lancamento||''))
      || String(a.titulo||'').localeCompare(String(b.titulo||'')));
  if(!lista.length) return $('a-lista').innerHTML =
    '<div class="empty">Nenhuma atividade para este filtro.</div>';
  $('a-lista').innerHTML = lista.map(cardAtividade).join('');
  ligarAcoesAtiv($('a-lista'));
}

function cardAtividade(a){
  const av = frac(a.avanco), n = Number(a.lancamentos||0);
  return `<div class="act ${clsSt(a.status)}">
    <span class="st">${esc(a.status)}</span>
    <h4>${esc(a.titulo)}${a.origem==='lancamento'?'<span class="selo n">automática</span>':''}</h4>
    <div class="sub">${esc(a.local||'Local não informado')}${
      a.servico_codigo?' | '+esc(a.servico_codigo):''}${
      a.responsavel?' | '+esc(a.responsavel):''}</div>
    <div class="row">
      <div><i>Início</i>${dmy(a.data_inicio)}</div>
      <div><i>Fim previsto</i>${dmy(a.data_fim_prevista)}</div>
      <div><i>Fim real</i>${dmy(a.data_fim_real)}</div>
      <div><i>Duração</i>${duracao(a)}</div>
    </div>
    <div class="row" style="margin-top:8px">
      <div><i>1º lançamento</i>${dmy(a.primeiro_lancamento)}</div>
      <div><i>Último lançamento</i>${dmy(a.ultimo_lancamento)}</div>
      <div><i>Dias lançados</i>${a.dias_lancados ?? '-'}</div>
      <div><i>Realizado</i>${a.qtd_realizada!=null
        ? nf(a.qtd_realizada,2)+' '+esc(a.unidade||'') : '-'}</div>
      ${a.quantidade_prevista?`<div><i>Previsto</i>${nf(a.quantidade_prevista,2)} ${esc(a.unidade||'')}</div>`:''}
      ${a.rup!=null?`<div><i>RUP</i>${nf(a.rup,3)} Hh/${esc(a.unidade||'un')}</div>`:''}
    </div>
    ${av!=null?`<div class="pbw">
      <div class="pb ${av>=1?'ok':'ac'}"><i style="width:${(av*100).toFixed(0)}%"></i></div>
      <span class="pct">${nf(av*100,0)}%</span></div>`:''}
    ${a.observacao?`<div class="sub" style="margin:9px 0 0">${esc(a.observacao)}</div>`:''}
    <div class="acts-b">
      ${htmlStatusSel(a)}
      ${n?`<button class="btn sec sm" data-vl="${a.id}">Lançamentos (${n})</button>`:''}
      ${a.local_id?`<button class="btn sec sm" data-lc="${a.local_id}"
        data-sv="${a.servico_id||''}">Lançar aqui</button>`:''}
      ${eng()?`<button class="btn sec sm" data-ed="${a.id}">Editar</button>
      <button class="btn sec sm" data-ex="${a.id}">Excluir</button>`:''}
    </div>
    <div class="lanc hide" data-box="${a.id}"></div>
  </div>`;
}

// liga os botoes dos cartoes de atividade (vale para a aba Atividades e para a aba Obra)
function ligarAcoesAtiv(box){
  box.querySelectorAll('[data-ed]').forEach(b=>b.onclick=()=>abrirAtiv(Number(b.dataset.ed)));
  box.querySelectorAll('[data-ex]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Excluir esta atividade? Os lançamentos continuam no banco, sem atividade.')) return;
    const { error } = await sb.from('prod_atividades').delete().eq('id',Number(b.dataset.ex));
    if(error) return toast(error.message, true);
    toast('Atividade excluída'); S.lanc.clear(); carregarAtividades();
  });
  box.querySelectorAll('[data-st]').forEach(sel=>{
    const antes = sel.value;
    sel.onchange = async () => {
      const id = Number(sel.dataset.st), novo = sel.value;
      const a = ATIV.concat(OBRA).find(x=>x.id===id) || {};
      if(!navigator.onLine){ sel.value = antes;
        return toast('Mudar o status precisa de internet', true); }
      const reg = { status: novo };
      /* Finalizar precisa de data de fim: usa o último dia lançado, que é o
         fim de verdade em obra, e só cai para hoje se não houver lançamento.
         Reabrindo, a data de fim sai - a atividade não terminou mais. */
      if(novo === 'Concluída' && !a.data_fim_real)
        reg.data_fim_real = a.ultimo_lancamento || hojeISO();
      if(novo !== 'Concluída' && a.data_fim_real) reg.data_fim_real = null;
      if(novo === 'Em andamento' && !a.data_inicio)
        reg.data_inicio = a.primeiro_lancamento || hojeISO();
      sel.disabled = true;
      const { error } = await sb.from('prod_atividades').update(reg).eq('id', id);
      sel.disabled = false;
      if(error){ sel.value = antes; return toast(error.message, true); }
      toast(novo === 'Concluída'
        ? 'Atividade concluída em ' + dmy(reg.data_fim_real || a.data_fim_real)
        : 'Status: ' + novo);
      S.lanc.clear();
      sel.closest('#o-predio') ? carregarObra() : carregarAtividades();
    };
  });
  box.querySelectorAll('[data-lc]').forEach(b=>b.onclick=()=>
    lancarEm(b.dataset.lc, b.dataset.sv));
  box.querySelectorAll('[data-vl]').forEach(b=>b.onclick=async()=>{
    const id = Number(b.dataset.vl);
    const alvo = b.closest('.act, .mini').querySelector(`[data-box="${id}"]`);
    if(!alvo) return;
    const abrir = alvo.classList.contains('hide');
    alvo.classList.toggle('hide', !abrir);
    if(!abrir || alvo.dataset.pronto) return;
    alvo.innerHTML = '<div class="carregando">Buscando lançamentos...</div>';
    const a = ATIV.concat(OBRA).find(x=>x.id===id) || {};
    const o = await lancDaAtividade(id);
    alvo.innerHTML = o.erro ? `<div class="empty">${esc(o.erro)}</div>`
                            : htmlLancTabela(o.rows, a.unidade);
    if(!o.erro) alvo.dataset.pronto = '1';
  });
}
function abrirAtiv(id){
  const a = ATIV.find(x=>x.id===id) || {};
  $('a-form-tit').textContent = id ? 'Editar atividade' : 'Nova atividade';
  $('a-id').value = a.id||''; $('a-titulo').value = a.titulo||'';
  $('a-servico').value = a.servico_id||''; $('a-local').value = a.local_id||'';
  $('a-ini').value = a.data_inicio||''; $('a-fimp').value = a.data_fim_prevista||'';
  $('a-fimr').value = a.data_fim_real||''; $('a-status').value = a.status||'Não iniciada';
  $('a-resp').value = a.responsavel||''; $('a-qtd').value = a.quantidade_prevista||'';
  $('a-obs').value = a.observacao||'';
  $('a-form').classList.remove('hide'); $('a-form').scrollIntoView({behavior:'smooth'});
}
$('a-nova').onclick = () => abrirAtiv(null);
$('a-cancelar').onclick = () => $('a-form').classList.add('hide');
$('a-salvar').onclick = async () => {
  const t = $('a-titulo').value.trim();
  if(!t) return toast('Informe o título', true);
  const reg = { titulo:t,
    servico_id: $('a-servico').value?Number($('a-servico').value):null,
    local_id: $('a-local').value?Number($('a-local').value):null,
    data_inicio: $('a-ini').value||null, data_fim_prevista: $('a-fimp').value||null,
    data_fim_real: $('a-fimr').value||null, status: $('a-status').value,
    responsavel: $('a-resp').value.trim()||null,
    quantidade_prevista: $('a-qtd').value?Number($('a-qtd').value):null,
    observacao: $('a-obs').value.trim()||null };
  const id = $('a-id').value;
  const { error } = id ? await sb.from('prod_atividades').update(reg).eq('id',Number(id))
                       : await sb.from('prod_atividades').insert(reg);
  if(error) return toast(error.message, true);
  toast('Atividade salva'); $('a-form').classList.add('hide'); carregarAtividades();
};

/* ---------- LINHA DO TEMPO: inicio e fim de cada atividade ----------
   Poe lado a lado o que foi planejado (inicio e fim previsto da atividade)
   e o que a obra apontou (primeiro e ultimo dia lancado), na mesma escala
   de dias, e fecha a producao de cada colaborador no periodo escolhido.
   Nada de coluna nova no banco: o inicio e o fim ja vem da view
   vw_prod_atividades (datas do cadastro + min/max dos lancamentos) e o
   detalhe por pessoa vem de vw_prod_valores, dia a dia. */
let LINHA = [];
const dtn = s => s ? new Date(s+'T12:00:00').getTime() : null;
const isoDe = ms => { const d = new Date(ms);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const addDias = (iso,n) => isoDe(dtn(iso) + n*diaMs);
const diasEntre = (a,b) => Math.round((dtn(b) - dtn(a)) / diaMs);
// dias uteis (sem domingo) de a ate b, inclusive
function diasUteis(a,b){
  if(!a || !b) return 0;
  let n = 0;
  for(let i=0; i<=diasEntre(a,b); i++) if(new Date(dtn(a)+i*diaMs).getDay() !== 0) n++;
  return n;
}
/* A janela de uma atividade: o que ela prometeu e o que ela entregou.
   Enquanto nao esta concluida a barra do realizado chega ate hoje - e
   assim que se ve, na tela, a atividade que ficou aberta sem apontamento. */
function janela(a){
  const ini      = menorD(a.data_inicio, a.primeiro_lancamento);
  const fimReal  = maiorD(a.data_fim_real, a.ultimo_lancamento);
  const aberta   = a.status !== 'Concluída';
  const fim      = maiorD(maiorD(fimReal, a.data_fim_prevista), ini && aberta ? hojeISO() : null);
  const atrasada = aberta && a.data_fim_prevista && a.data_fim_prevista < hojeISO();
  return { ini, fimReal, fimPrev: a.data_fim_prevista, fim, aberta, atrasada };
}
function periodoLinha(){
  return { de: $('l-de').value || '2000-01-01', ate: $('l-ate').value || hojeISO() };
}
function rotuloPeriodo(){
  const p = periodoLinha();
  return (p.de === '2000-01-01' ? 'toda a obra' : dmy(p.de)+' a '+dmy(p.ate));
}

async function carregarLinha(){
  if(!ATIV.length) await carregarAtividades();
  const p = periodoLinha();
  let r = null;
  try { r = await sb.from('vw_prod_valores').select('*')
            .gte('data', p.de).lte('data', p.ate).order('data'); }
  catch(e){ r = {error:{message:'Sem conexão. A linha do tempo precisa de internet.'}}; }
  if(r.error){
    LINHA = [];
    $('l-gantt').innerHTML = `<div class="empty">${esc(semView(r.error)
      ? 'Rode a migração 006 para ver a linha do tempo.' : r.error.message)}</div>`;
    $('l-kpis').innerHTML = ''; $('l-colab').innerHTML = '';
    return;
  }
  LINHA = r.data || [];
  renderLinha();
}

function ativDaLinha(){
  const f = $('a-filtro').value, fl = $('a-filtro-loc').value, p = periodoLinha();
  return ATIV
    .filter(a => (!f || a.status === f) && (!fl || locaisDoFiltro(fl).has(Number(a.local_id))))
    .map(a => Object.assign({}, a, {j: janela(a)}))
    .filter(a => a.j.ini && a.j.ini <= p.ate && (a.j.fim || a.j.ini) >= p.de)
    .sort((a,b) => String(a.j.ini).localeCompare(String(b.j.ini))
      || String(a.titulo||'').localeCompare(String(b.titulo||'')));
}

/* escala do desenho: do primeiro inicio ao ultimo fim, com uma folga
   minima de 10 dias para a barra de um dia so nao virar um ponto */
function eixoDe(lista){
  let ini = null, fim = null;
  lista.forEach(a => { ini = menorD(ini, a.j.ini); fim = maiorD(fim, a.j.fim || a.j.ini); });
  if(!ini) return null;
  if(!fim || diasEntre(ini, fim) < 10) fim = addDias(ini, 10);
  return { ini, fim, dias: diasEntre(ini, fim) + 1 };
}
function marcasEixo(e){
  const out = [], semanal = e.dias <= 70;
  let d = semanal ? addDias(e.ini, (8 - new Date(dtn(e.ini)).getDay()) % 7)   // proxima segunda
                  : (e.ini.slice(0,7) + '-01');
  if(!semanal && d < e.ini) d = addDias(e.ini.slice(0,8)+'01', 32).slice(0,7)+'-01';
  while(d <= e.fim){
    out.push({ iso:d, rot: semanal ? d.slice(8,10)+'/'+d.slice(5,7)
      : ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][Number(d.slice(5,7))-1] });
    d = semanal ? addDias(d, 7) : (Number(d.slice(5,7)) === 12
      ? (Number(d.slice(0,4))+1)+'-01-01' : d.slice(0,4)+'-'+String(Number(d.slice(5,7))+1).padStart(2,'0')+'-01');
  }
  return out;
}

function renderLinha(){
  const lista = ativDaLinha(), e = eixoDe(lista);
  if(!lista.length || !e){
    $('l-kpis').innerHTML = '';
    $('l-gantt').innerHTML = '<div class="empty">Nenhuma atividade neste período e filtro.</div>';
    $('l-colab').innerHTML = '';
    return;
  }
  const pos  = iso => ((dtn(iso) - dtn(e.ini)) / diaMs) / e.dias * 100;
  const larg = (a,b) => (diasEntre(a,b) + 1) / e.dias * 100;

  // dias apontados de cada atividade, dentro do periodo
  const diasPorAtiv = new Map();
  LINHA.forEach(r => {
    const k = Number(r.atividade_id);
    if(!diasPorAtiv.has(k)) diasPorAtiv.set(k, new Set());
    diasPorAtiv.get(k).add(r.data);
  });

  const concl = lista.filter(a => a.status === 'Concluída').length;
  const atras = lista.filter(a => a.j.atrasada).length;
  const semApont = lista.filter(a => a.j.aberta && !a.ultimo_lancamento).length;
  $('l-kpis').innerHTML = `
    <div class="kpi"><span>Atividades na linha</span><b>${lista.length}</b>
      <small>${esc(rotuloPeriodo())}</small></div>
    <div class="kpi"><span>Concluídas</span><b>${concl}</b></div>
    <div class="kpi ${atras?'ac':''}"><span>Fim previsto vencido</span><b>${atras}</b>
      <small>ainda em aberto</small></div>
    <div class="kpi"><span>Sem apontamento</span><b>${semApont}</b>
      <small>abertas e sem lançamento</small></div>`;

  const eixoHtml = `<div class="gan-eixo"><span class="gan-rot"></span>
    <span class="gan-faixa">${marcasEixo(e).map(m=>
      `<i style="left:${pos(m.iso).toFixed(3)}%">${esc(m.rot)}</i>`).join('')}
      ${hojeISO() >= e.ini && hojeISO() <= e.fim
        ? `<u class="gan-hoje" style="left:${pos(hojeISO()).toFixed(3)}%"></u>` : ''}
    </span></div>`;

  $('l-gantt').innerHTML = `<div class="card gan">
    <h3>Início e fim de cada atividade</h3>
    ${eixoHtml}
    ${lista.map(a => linhaGantt(a, pos, larg, diasPorAtiv.get(Number(a.id)))).join('')}
  </div>`;
  ligarGantt();
  renderColabLinha();
}

function linhaGantt(a, pos, larg, diasSet){
  const j = a.j, un = a.unidade || '';
  const dur = j.ini ? (diasEntre(j.ini, j.fimReal || hojeISO()) + 1) : null;
  const riscos = [...(diasSet || [])].sort().map(d =>
    `<u style="left:${pos(d).toFixed(3)}%" title="${dmy(d)}"></u>`).join('');
  const prev = (j.ini && j.fimPrev && j.fimPrev >= j.ini)
    ? `<i class="gan-prev" style="left:${pos(j.ini).toFixed(3)}%;width:${larg(j.ini,j.fimPrev).toFixed(3)}%"
         title="Previsto: ${dmy(j.ini)} a ${dmy(j.fimPrev)}"></i>` : '';
  const realIni = a.primeiro_lancamento || j.ini;
  const realFim = j.fimReal || (j.aberta ? hojeISO() : realIni);
  const real = `<i class="gan-real ${clsSt(a.status)}${j.aberta && !j.fimReal ? ' aberta':''}"
      style="left:${pos(realIni).toFixed(3)}%;width:${larg(realIni, realFim).toFixed(3)}%"
      title="${a.primeiro_lancamento ? 'Lançado de '+dmy(a.primeiro_lancamento)+' a '+dmy(a.ultimo_lancamento) : 'Sem lançamento'}">${riscos}</i>`;
  return `<div class="gan-ln ${clsSt(a.status)}${j.atrasada?' atrasada':''}" data-gan="${a.id}">
    <button class="gan-rot" data-gab="${a.id}">
      <b>${esc(tituloGantt(a))}</b>
      <small>${esc(a.local || 'Local não informado')}${a.servico_codigo ? ' · '+esc(a.servico_codigo) : ''}</small>
    </button>
    <span class="gan-faixa">${prev}${real}</span>
    <span class="gan-num">
      <b><em>Início</em>${dmy(j.ini)}</b>
      <b><em>Último lanç.</em>${dmy(a.ultimo_lancamento)}</b>
      <b><em>Fim real</em>${a.data_fim_real ? dmy(a.data_fim_real)
        : '<span class="gan-aberto">em aberto</span>'}</b>
      <b><em>Duração</em>${dur ? dur+' d' : '-'}</b>
      <b><em>Dias lançados</em>${a.dias_lancados ?? 0}</b>
      ${a.qtd_realizada!=null ? `<b><em>Feito</em>${nf(a.qtd_realizada,2)} ${esc(un)}</b>` : ''}
      ${a.rup!=null ? `<b><em>RUP</em>${nf(a.rup,3)} Hh/${esc(un||'un')}</b>` : ''}
      ${j.atrasada ? `<span class="gan-flag">fim previsto era ${dmy(j.fimPrev)}</span>` : ''}
    </span>
    <div class="gan-det hide" data-gad="${a.id}"></div>
  </div>`;
}
function tituloGantt(a){
  const l = a.local || '';
  let t = String(a.titulo || '');
  if(l && t.endsWith(' - '+l)) t = t.slice(0, -(l.length+3));
  return t || a.titulo || 'Atividade';
}

/* Quem trabalhou na atividade, com o primeiro e o ultimo dia de cada um:
   e esta a tabela de cobranca - mostra quem entrou, quem saiu antes do
   fim e quanto cada um produziu dentro da atividade. */
function ligarGantt(){
  document.querySelectorAll('#l-gantt [data-gab]').forEach(b => b.onclick = () => {
    const id = Number(b.dataset.gab);
    const box = document.querySelector(`#l-gantt [data-gad="${id}"]`);
    if(!box) return;
    const abrir = box.classList.contains('hide');
    box.classList.toggle('hide', !abrir);
    b.closest('.gan-ln').classList.toggle('on', abrir);
    if(abrir) box.innerHTML = htmlPessoasAtiv(id);
  });
}
function htmlPessoasAtiv(id){
  const a = ATIV.find(x => x.id === id) || {};
  const rows = LINHA.filter(r => Number(r.atividade_id) === id);
  if(!rows.length) return '<div class="empty">Nenhum lançamento desta atividade no período.</div>';
  const m = new Map();
  rows.forEach(r => {
    const k = r.colaborador_id;
    if(!m.has(k)) m.set(k, {nome:r.colaborador, mat:r.matricula, fun:r.funcao||r.categoria,
      dias:new Set(), q:0, hh:0, val:0, ini:null, fim:null});
    const o = m.get(k);
    o.dias.add(r.data); o.q += Number(r.quantidade||0); o.hh += Number(r.horas||0);
    o.val += Number(r.valor||0);
    o.ini = menorD(o.ini, r.data); o.fim = maiorD(o.fim, r.data);
  });
  const tv = eng(), un = a.unidade || '';
  const linhas = [...m.values()].sort((x,y) => y.q - x.q || x.nome.localeCompare(y.nome));
  return `<div class="tw"><table><thead><tr>
    <th>Colaborador</th><th>Função</th><th>1º dia</th><th>Último dia</th>
    <th class="n">Dias</th><th class="n">HH</th><th class="n">Qtd (${esc(un)})</th>
    <th class="n">un/HH</th>${tv?'<th class="n">Valor</th>':''}</tr></thead><tbody>
    ${linhas.map(o=>`<tr>
      <td>${esc(primeiroNome(o.nome))}</td><td>${esc(o.fun||'')}</td>
      <td>${dmy(o.ini)}</td><td>${dmy(o.fim)}</td>
      <td class="n">${o.dias.size}</td><td class="n">${nf(o.hh,1)}</td>
      <td class="n">${nf(o.q,2)}</td><td class="n">${nf(o.hh?o.q/o.hh:null,3)}</td>
      ${tv?`<td class="n val">${money(o.val)}</td>`:''}</tr>`).join('')}
    </tbody></table></div>`;
}

/* Fechamento do periodo por colaborador: do primeiro ao ultimo dia em que
   a pessoa aparece nos lancamentos, quantos dias ela apareceu de fato e o
   que produziu em cada servico. */
function renderColabLinha(){
  if(!LINHA.length) return $('l-colab').innerHTML =
    '<div class="empty">Sem lançamentos no período.</div>';
  const m = new Map();
  LINHA.forEach(r => {
    const k = r.colaborador_id;
    if(!m.has(k)) m.set(k, {nome:r.colaborador, mat:r.matricula, fun:r.funcao||r.categoria,
      dias:new Set(), ativ:new Set(), hh:0, val:0, ini:null, fim:null, serv:new Map()});
    const o = m.get(k);
    o.dias.add(r.data); o.hh += Number(r.horas||0); o.val += Number(r.valor||0);
    if(r.atividade_id!=null) o.ativ.add(Number(r.atividade_id));
    o.ini = menorD(o.ini, r.data); o.fim = maiorD(o.fim, r.data);
    if(!o.serv.has(r.servico_codigo)) o.serv.set(r.servico_codigo, {q:0, un:r.unidade});
    o.serv.get(r.servico_codigo).q += Number(r.quantidade||0);
  });
  const tv = eng();
  const linhas = [...m.values()].sort((a,b)=> b.dias.size - a.dias.size || a.nome.localeCompare(b.nome));
  $('l-colab').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Matrícula</th><th>Colaborador</th><th>Função</th><th>1º dia</th><th>Último dia</th>
    <th class="n">Dias</th><th class="n">Presença</th><th class="n">Atividades</th>
    <th class="n">HH</th><th>Produção</th>${tv?'<th class="n">Valor</th>':''}
    </tr></thead><tbody>
    ${linhas.map(o=>{
      const uteis = diasUteis(o.ini, o.fim);
      const pres = uteis ? o.dias.size/uteis : null;
      return `<tr>
        <td>${esc(o.mat)}</td><td>${esc(o.nome)}</td><td>${esc(o.fun||'')}</td>
        <td>${dmy(o.ini)}</td><td>${dmy(o.fim)}</td>
        <td class="n">${o.dias.size}</td>
        <td class="n${pres!=null && pres < .8 ? ' falta' : ''}">${pres!=null?nf(pres*100,0)+'%':'-'}</td>
        <td class="n">${o.ativ.size}</td><td class="n">${nf(o.hh,1)}</td>
        <td>${[...o.serv].map(([c,v])=>esc(c)+': '+nf(v.q,2)+' '+esc(v.un||'')).join(' | ')}</td>
        ${tv?`<td class="n val">${money(o.val)}</td>`:''}</tr>`;
    }).join('')}
    </tbody>${tv?`<tfoot><tr><td colspan="10">TOTAL</td>
      <td class="n">${money(linhas.reduce((a,b)=>a+b.val,0))}</td></tr></tfoot>`:''}
    </table></div>`;
}

/* ---------- controles da linha do tempo ---------- */
function mostrarVisaoAtiv(){
  const linha = S.ativVisao === 'linha';
  $('a-lista').classList.toggle('hide', linha);
  ['l-filtro','l-kpis','l-gantt','l-box-colab'].forEach(id => $(id).classList.toggle('hide', !linha));
  const sub = document.querySelector('#view-atividades .view-head p');
  if(sub) sub.textContent = linha ? 'Início, fim e fechamento por colaborador' : 'Cadastro e acompanhamento';
  if(linha) carregarLinha(); else renderAtividades();
}
document.querySelectorAll('#a-visao button').forEach(b=>{
  b.onclick = () => {
    document.querySelectorAll('#a-visao button').forEach(x=>x.classList.remove('on'));
    b.classList.add('on');
    S.ativVisao = b.dataset.visao;
    mostrarVisaoAtiv();
  };
});
$('l-de').onchange = carregarLinha;
$('l-ate').onchange = carregarLinha;
$('l-mes').onclick = () => { $('l-de').value = hojeISO().slice(0,7)+'-01';
  $('l-ate').value = hojeISO(); carregarLinha(); };
$('l-60').onclick = () => { $('l-de').value = addDias(hojeISO(), -59);
  $('l-ate').value = hojeISO(); carregarLinha(); };
$('l-tudo').onclick = () => { $('l-de').value = ''; $('l-ate').value = hojeISO(); carregarLinha(); };
$('l-imprimir').onclick = () => window.print();
function baixarCsv(nome, cab, linhas){
  const csv = '\ufeff' + [cab, ...linhas]
    .map(l => l.map(c => `"${String(c??'').replace(/"/g,'""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  a.download = nome; a.click();
  toast('CSV gerado');
}
const vg = n => n==null||n===''||isNaN(n) ? '' : String(n).replace('.',',');
$('l-csv').onclick = () => {
  const lista = ativDaLinha();
  if(!lista.length) return toast('Nada para exportar', true);
  baixarCsv('atividades_villa_ninita.csv',
    ['Atividade','Local','Torre','Serviço','Status','Início','Fim previsto','Fim real',
     '1º lançamento','Último lançamento','Duração (dias)','Dias lançados','Realizado','Unidade',
     'HH','RUP','Avanço (%)','Atrasada'],
    lista.map(a=>{
      const j = a.j;
      const dur = j.ini ? diasEntre(j.ini, j.fimReal || hojeISO())+1 : '';
      return [a.titulo, a.local||'', torreDoLocal({nome:a.local, torre:a.torre})||'', a.servico||'',
        a.status, a.data_inicio||'', a.data_fim_prevista||'', a.data_fim_real||'',
        a.primeiro_lancamento||'', a.ultimo_lancamento||'', dur, a.dias_lancados??0,
        vg(a.qtd_realizada), a.unidade||'', vg(a.hh_realizado), vg(a.rup),
        a.avanco!=null?vg(Math.round(a.avanco*1000)/10):'', j.atrasada?'sim':'não'];
    }));
};
$('l-csv-colab').onclick = () => {
  if(!LINHA.length) return toast('Nada para exportar', true);
  const tv = eng();
  baixarCsv('fechamento_colaboradores_villa_ninita.csv',
    ['Data','Dia','Matrícula','Colaborador','Função','Atividade','Serviço','Local',
     'Quantidade','Unidade','Horas'].concat(tv?['Valor']:[]),
    LINHA.map(r=>{
      const a = ATIV.find(x=>Number(x.id)===Number(r.atividade_id));
      return [r.data, dow(r.data), r.matricula, r.colaborador, r.funcao||r.categoria,
        a?a.titulo:'', r.servico_codigo, r.local||'', vg(r.quantidade), r.unidade, vg(r.horas)]
        .concat(tv?[vg(r.valor)]:[]);
    }));
};

/* ---------- OBRA: esquema vertical dos locais ---------- */
let OBRA = [];
async function carregarObra(){
  let data=null, error=null;
  try { const r = await sb.from('vw_prod_atividades').select('*'); data=r.data; error=r.error; }
  catch(e){ error = {message:'Sem conexão. O esquema da obra precisa de internet.'}; }
  if(error){
    $('o-kpis').innerHTML = '';
    if(semView(error)){
      avisar006();
      return $('o-predio').innerHTML =
        '<div class="empty">Rode a migração 006 para montar o esquema vertical.</div>';
    }
    return $('o-predio').innerHTML = `<div class="empty">${esc(error.message)}</div>`;
  }
  OBRA = (data||[]).map(normAtiv);
  renderObra();
}
$('o-atualizar').onclick = () => { S.lanc.clear(); carregarObra(); };
$('o-servico').onchange = renderObra;
$('o-modo').onchange = renderObra;
$('o-abrir-tudo').onclick = () => { S.abertos = new Set(S.loc.map(l=>l.id)); renderObra(); };
$('o-fechar-tudo').onclick = () => { S.abertos.clear(); renderObra(); };
$('o-imprimir').onclick = () => window.print();
document.querySelectorAll('#o-visao button').forEach(b=>{
  b.onclick = () => {
    document.querySelectorAll('#o-visao button').forEach(x=>x.classList.remove('on'));
    b.classList.add('on');
    S.obraVisao = b.dataset.visao;
    const sub = document.querySelector('#view-obra .view-head p');
    if(sub) sub.textContent = S.obraVisao==='tabela'
      ? 'Início e fim das atividades, por local' : 'Esquema vertical por torre';
    // na tabela, todo andar aparece aberto; o esquema guarda o que voce abriu
    renderObra();
  };
});

/* ---------- avanco do andar ----------
   Um mesmo servico pode ser apontado no pavimento inteiro ("2º pavimento -
   Torre BC") e tambem em cada apartamento ("201 B", "202 C"). Os dois
   acumulam no mesmo andar, entao primeiro somamos por servico - realizado
   do macro + realizado das unidades, contra a soma dos previstos - e so
   depois medimos o avanco. Sem isso, um servico lancado em 4 aptos contaria
   4 vezes na media e um lancado so no macro contaria 1. */
function consolidaServicos(lista){
  const m = new Map();
  lista.forEach(a=>{
    const k = a.servico_id ?? ('t:' + (a.titulo||''));
    let o = m.get(k);
    if(!o){
      o = {servico_id:a.servico_id, servico:a.servico || a.titulo,
           codigo:a.servico_codigo, unidade:a.unidade,
           prev:0, real:0, hh:0, n:0, conc:0, temPrev:false,
           ini:null, ult:null, fimp:null, fimr:null, locais:new Set()};
      m.set(k, o);
    }
    o.n++;
    if(a.local_id != null) o.locais.add(Number(a.local_id));
    if(Number(a.quantidade_prevista) > 0){ o.prev += Number(a.quantidade_prevista); o.temPrev = true; }
    if(a.qtd_realizada != null) o.real += Number(a.qtd_realizada);
    if(a.hh_realizado  != null) o.hh   += Number(a.hh_realizado);
    if(a.status === 'Concluída') o.conc++;
    o.ini  = menorD(o.ini,  a.primeiro_lancamento || a.data_inicio);
    o.ult  = maiorD(o.ult,  a.ultimo_lancamento);
    o.fimp = maiorD(o.fimp, a.data_fim_prevista);
    o.fimr = maiorD(o.fimr, a.data_fim_real);
  });
  return [...m.values()].map(o => Object.assign(o, {
    avanco: o.temPrev ? o.real / o.prev : null,
    rup:    o.real > 0 ? o.hh / o.real : null,
    fimReal: o.conc === o.n ? o.fimr : null
  })).sort((a,b)=> String(a.codigo||'').localeCompare(String(b.codigo||''),'pt-BR')
                || String(a.servico||'').localeCompare(String(b.servico||''),'pt-BR'));
}

/* Avanço do andar, nesta ordem:
   1. consolidado por serviço, a média dos serviços que têm quantidade
      prevista (quem não tem previsto fica fora da conta);
   2. sem nenhum previsto, mas com atividade concluída, usa concluídas ÷ total;
   3. sem base nenhuma devolve nulo, e a tela mostra "-" em vez de 0% — zero por
      cento daria a impressão errada de que nada andou no andar.
   Média simples entre serviços: chapisco e alvenaria pesam igual. Quando a EAP
   trouxer o quantitativo, troque por média ponderada pelo Hh previsto (README). */
function avancoDoAndar(lista){
  const com = consolidaServicos(lista).filter(c => c.avanco != null);
  if(com.length) return {pct: Math.min(1, com.reduce((s,c)=>s+Math.min(1,c.avanco),0)/com.length),
                         base:'previsto', n:com.length};
  if(!lista.length) return null;
  const conc = lista.filter(a=>a.status==='Concluída').length;
  if(conc) return {pct: conc/lista.length, base:'concluidas', n:lista.length};
  return null;
}
function statusDoAndar(lista){
  if(!lista.length) return 'st-vazio';
  if(lista.some(a=>a.status==='Paralisada')) return 'st-par';
  if(lista.some(a=>a.status==='Em andamento')) return 'st-and';
  if(lista.every(a=>a.status==='Concluída')) return 'st-con';
  return '';
}
// de cima para baixo: nivel maior primeiro; sem nivel, pela ordem do cadastro
function ordenaAndar(a,b){
  const na = nivelDoLocal(a), nb = nivelDoLocal(b);
  if(na!=null && nb!=null) return nb-na;
  if(na!=null) return -1;
  if(nb!=null) return 1;
  return (b.ordem||0)-(a.ordem||0);
}

// o que as duas visões da aba Obra precisam, já filtrado e agrupado
function dadosObra(){
  const fs = $('o-servico').value, modo = $('o-modo').value;
  const ativ = OBRA.filter(a => (!fs || String(a.servico_id)===fs)
                             && (modo==='tudo' || a.status!=='Concluída'));
  const porLocal = new Map();
  ativ.forEach(a=>{
    const k = a.local_id ?? 0;
    if(!porLocal.has(k)) porLocal.set(k, []);
    porLocal.get(k).push(a);
  });
  const unid = unidadesPorPai();
  const torres = new Map();
  locaisPai().forEach(l=>{                       // a pilha é de pavimentos; as unidades ficam dentro
    const t = torreDoLocal(l) || '—';
    if(!torres.has(t)) torres.set(t, []);
    torres.get(t).push(l);
  });
  const nomes = [...torres.keys()].sort((a,b)=>
    a==='—' ? 1 : b==='—' ? -1 : a.localeCompare(b,'pt-BR'));
  nomes.forEach(t => torres.set(t, torres.get(t).slice().sort(ordenaAndar)));
  // tudo que pertence ao andar: o apontado nele e o apontado nas suas unidades
  const doAndar = l => (porLocal.get(l.id)||[])
    .concat(...(unid.get(l.id)||[]).map(u => porLocal.get(u.id)||[]));
  return {ativ, porLocal, unid, torres, nomes, doAndar};
}

function renderObra(){
  if(!S.loc.length) return $('o-predio').innerHTML =
    '<div class="empty">Cadastre os locais em Cadastros &gt; Locais para montar o esquema.</div>';
  const d = dadosObra();

  const emAnd = d.ativ.filter(a=>a.status==='Em andamento').length;
  const conc  = d.ativ.filter(a=>a.status==='Concluída').length;
  const par   = d.ativ.filter(a=>a.status==='Paralisada').length;
  const uniComAtiv = new Set(S.loc.filter(ehUnidade)
    .filter(u=>(d.porLocal.get(u.id)||[]).length).map(u=>u.id)).size;
  $('o-kpis').innerHTML = `
    <div class="kpi"><span>Atividades</span><b>${d.ativ.length}</b>
      <small>em ${d.porLocal.size} local(is)</small></div>
    <div class="kpi ac"><span>Em andamento</span><b>${emAnd}</b></div>
    <div class="kpi"><span>Paralisadas</span><b>${par}</b></div>
    <div class="kpi"><span>Concluídas</span><b>${conc}</b></div>
    <div class="kpi"><span>Unidades apontadas</span><b>${uniComAtiv}</b>
      <small>de ${S.loc.filter(ehUnidade).length} cadastradas</small></div>`;

  $('o-predio').innerHTML = S.obraVisao === 'tabela' ? htmlTabelaObra(d) : htmlEsquemaObra(d);

  const box = $('o-predio');
  box.querySelectorAll('[data-toggle]').forEach(b=>{
    b.onclick = () => {
      const id = Number(b.dataset.toggle);
      const el = box.querySelector(`[data-andar="${id}"]`);
      if(!el) return;
      const abrir = !el.classList.contains('on');
      el.classList.toggle('on', abrir);
      abrir ? S.abertos.add(id) : S.abertos.delete(id);
    };
  });
  box.querySelectorAll('[data-vloc]').forEach(b=>{
    b.onclick = () => { $('a-filtro').value = ''; $('a-filtro-loc').value = b.dataset.vloc;
      irPara('atividades'); };
  });
  ligarAcoesAtiv(box);
}

/* ---------- visão 1: pilha de andares ---------- */
function htmlEsquemaObra(d){
  return d.nomes.map(t=>{
    const andares = d.torres.get(t);
    const nAtiv = andares.reduce((a,l)=>a+d.doAndar(l).length, 0);
    const corpo = andares.map(l=>{
      const unis  = d.unid.get(l.id) || [];
      const macro = d.porLocal.get(l.id) || [];
      const lista = d.doAndar(l);
      const av = avancoDoAndar(lista), st = statusDoAndar(lista);
      const aberto = S.abertos.has(l.id);
      const uniAtiv = unis.filter(u => (d.porLocal.get(u.id)||[]).length).length;
      const resumo = lista.length
        ? lista.length + (lista.length===1?' atividade':' atividades')
          + (uniAtiv ? ' · ' + uniAtiv + '/' + unis.length + ' unidades' : '')
          + (st==='st-and' ? ' · em andamento' : st==='st-par' ? ' · paralisada' :
             st==='st-con' ? ' · concluído' : '')
          + (av ? '' : ' · sem previsto')
        : (unis.length ? unis.length + ' unidades · sem atividade' : 'sem atividade');
      return `<div class="andar ${st} ${aberto?'on':''}" data-andar="${l.id}">
        <button class="andar-ln" data-toggle="${l.id}">
          <span class="nv">${esc(rotuloNivel(nivelDoLocal(l)))}</span>
          <span class="nm"><b>${esc(nomeCurto(l))}</b><small>${esc(resumo)}</small></span>
          <span class="pbw">
            <span class="pb ${av && av.pct>=1?'ok':'ac'}"
              ><i style="width:${av?(av.pct*100).toFixed(0):0}%"></i></span>
          </span>
          <span class="pct">${av ? nf(av.pct*100,0)+'%' : '-'}</span>
          <span class="chev">&#9662;</span>
        </button>
        <div class="andar-det">
          <div class="sub" style="color:var(--muted);font-size:12px;padding-top:9px">
            ${esc(l.nome)}${av && av.base==='concluidas'
              ? ' &middot; avanço pelas atividades concluídas, ainda sem quantidade prevista' : ''}
            ${lista.length && !av ? ' &middot; sem quantidade prevista: cadastre em Atividades &gt; Editar para medir o avanço' : ''}</div>
          ${lista.length ? htmlResumoServicos(lista) : ''}
          ${macro.length ? `<h5 class="sec-t">Apontado no pavimento inteiro</h5>
            ${htmlResumoLocal(macro)}
            ${macro.slice().sort((a,b)=>(ordemSt[a.status]??9)-(ordemSt[b.status]??9))
                .map(miniAtividade).join('')}` : ''}
          ${unis.length ? `<h5 class="sec-t">Por unidade
              <small>${uniAtiv} de ${unis.length} com apontamento</small></h5>
            ${unis.map(u=>htmlUnidade(u, d.porLocal.get(u.id)||[])).join('')}` : ''}
          ${!lista.length && !unis.length
            ? '<div class="empty" style="padding:16px">Nenhuma atividade neste local.</div>' : ''}
          <div class="acts-b" style="margin-top:11px">
            <button class="btn sec sm" data-lc="${l.id}" data-sv="">Lançar no pavimento inteiro</button>
            <button class="btn sec sm" data-vloc="${l.id}">Abrir nas Atividades</button>
          </div>
        </div>
      </div>`;
    }).join('');
    return `<div class="torre">
      <h3>${t==='—' ? 'Outros locais' : 'Torre '+esc(t)}
        <small>${andares.length} local(is) · ${nAtiv} atividade(s)</small></h3>
      ${corpo}</div>`;
  }).join('');
}

/* Uma unidade dentro do andar aberto. Abre do mesmo jeito que o andar:
   mostra início e fim de cada atividade daquele apartamento. */
function htmlUnidade(u, lista){
  const av = avancoDoAndar(lista), st = statusDoAndar(lista), aberto = S.abertos.has(u.id);
  return `<div class="uni ${st} ${aberto?'on':''}" data-andar="${u.id}">
    <button class="uni-ln" data-toggle="${u.id}">
      <span class="nv">${esc(u.nome)}</span>
      <span class="nm"><small>${lista.length
        ? lista.length + (lista.length===1?' atividade':' atividades') : 'sem apontamento'}</small></span>
      <span class="pbw"><span class="pb ${av && av.pct>=1?'ok':'ac'}"
        ><i style="width:${av?(av.pct*100).toFixed(0):0}%"></i></span></span>
      <span class="pct">${av ? nf(av.pct*100,0)+'%' : '-'}</span>
      <span class="chev">&#9662;</span>
    </button>
    <div class="uni-det">
      ${lista.length ? htmlResumoLocal(lista)
          + lista.slice().sort((a,b)=>(ordemSt[a.status]??9)-(ordemSt[b.status]??9))
              .map(miniAtividade).join('')
        : '<div class="empty" style="padding:12px">Nada apontado nesta unidade ainda.</div>'}
      <div class="acts-b" style="margin-top:9px">
        <button class="btn sec sm" data-lc="${u.id}" data-sv="">Lançar em ${esc(u.nome)}</button>
        <button class="btn sec sm" data-vloc="${u.id}">Abrir nas Atividades</button>
      </div>
    </div>
  </div>`;
}

// "Chapisco - 2º pavimento - Torre A" dentro do grupo "2º pavimento" vira "Chapisco"
function tituloCurto(a, l){
  let t = String(a.titulo||'');
  if(l && l.nome) t = t.replace(new RegExp('\\s*[-–]\\s*' +
    l.nome.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\s*$', 'i'), '');
  return t.trim() || a.titulo;
}

/* O andar somado por serviço: é aqui que o apontamento macro e o das
   unidades aparecem como um número só. */
function htmlResumoServicos(lista){
  const cons = consolidaServicos(lista);
  return `<div class="lanc" style="border-top:0;padding-top:10px">
    <div class="sub" style="color:var(--muted);font-size:12px;margin-bottom:6px">
      Por serviço, somando o pavimento inteiro e as unidades</div>
    <div class="tw"><table><thead><tr>
    <th>Serviço</th><th class="n">Locais</th><th>Início</th><th>Último lanç.</th>
    <th>Fim previsto</th><th>Fim real</th><th class="n">Previsto</th>
    <th class="n">Realizado</th><th class="n">Avanço</th>
    </tr></thead><tbody>
    ${cons.map(c=>`<tr>
      <td>${c.codigo?esc(c.codigo)+' · ':''}${esc(c.servico||'-')}</td>
      <td class="n">${c.locais.size}</td>
      <td>${dmy(c.ini)}</td><td>${dmy(c.ult)}</td>
      <td>${dmy(c.fimp)}</td><td>${dmy(c.fimReal)}</td>
      <td class="n">${c.temPrev?nf(c.prev,2)+' '+esc(c.unidade||''):'-'}</td>
      <td class="n">${nf(c.real,2)} ${esc(c.unidade||'')}</td>
      <td class="n">${c.avanco!=null?nf(Math.min(1,c.avanco)*100,0)+'%':'-'}</td></tr>`).join('')}
    </tbody></table></div></div>`;
}

// início e fim de todas as atividades de um local, em tabela
function htmlResumoLocal(lista){
  return `<div class="lanc" style="border-top:0;padding-top:10px"><div class="tw"><table><thead><tr>
    <th>Atividade</th><th>Status</th><th>Início</th><th>1º lanç.</th><th>Último lanç.</th>
    <th>Fim previsto</th><th>Fim real</th><th class="n">Realizado</th><th class="n">Avanço</th>
    </tr></thead><tbody>
    ${lista.slice().sort((a,b)=>(ordemSt[a.status]??9)-(ordemSt[b.status]??9)).map(a=>{
      const av = frac(a.avanco);
      return `<tr>
        <td>${a.servico_codigo?esc(a.servico_codigo)+' · ':''}${esc(a.titulo)}</td>
        <td>${esc(a.status)}</td>
        <td>${dmy(a.data_inicio)}</td><td>${dmy(a.primeiro_lancamento)}</td>
        <td>${dmy(a.ultimo_lancamento)}</td><td>${dmy(a.data_fim_prevista)}</td>
        <td>${dmy(a.data_fim_real)}</td>
        <td class="n">${a.qtd_realizada!=null?nf(a.qtd_realizada,2)+' '+esc(a.unidade||''):'-'}</td>
        <td class="n">${av!=null?nf(av*100,0)+'%':'-'}</td></tr>`;
    }).join('')}
    </tbody></table></div></div>`;
}

/* ---------- visão 2: tabela de todos os locais ----------
   Uma linha por atividade, com a coluna Onde dizendo se o apontamento foi
   no pavimento inteiro ou em um apartamento. É a visão para imprimir e
   levar para a reunião. */
function htmlTabelaObra(d){
  const blocos = d.nomes.map(t=>{
    const andares = d.torres.get(t).filter(l => d.doAndar(l).length);
    if(!andares.length) return '';
    const linhas = andares.map(l=>{
      const lista = d.doAndar(l);
      const av = avancoDoAndar(lista);
      const unis = d.unid.get(l.id) || [];
      const cab = `<tr class="grupo"><td colspan="10">${esc(nomeCurto(l))}
        &middot; ${lista.length} atividade(s)
        &middot; avanço ${av ? nf(av.pct*100,0)+'%' : 'sem previsto'}</td></tr>`;
      // primeiro o que foi apontado no andar inteiro, depois unidade por unidade
      const blocosLoc = [{loc:l, rotulo:'Pavimento inteiro', lista:d.porLocal.get(l.id)||[]}]
        .concat(unis.map(u => ({loc:u, rotulo:u.nome, lista:d.porLocal.get(u.id)||[]})))
        .filter(b => b.lista.length);
      return cab + blocosLoc.map(b => b.lista.slice()
        .sort((x,y)=>(ordemSt[x.status]??9)-(ordemSt[y.status]??9))
        .map(a=>{
          const x = frac(a.avanco);
          return `<tr>
            <td>${a.servico_codigo?esc(a.servico_codigo):'-'}</td>
            <td>${esc(tituloCurto(a,b.loc))}</td>
            <td>${esc(b.rotulo)}</td><td>${esc(a.status)}</td>
            <td>${dmy(a.data_inicio)}</td><td>${dmy(a.primeiro_lancamento)}</td>
            <td>${dmy(a.ultimo_lancamento)}</td><td>${dmy(a.data_fim_prevista)}</td>
            <td class="n">${a.qtd_realizada!=null?nf(a.qtd_realizada,2)+' '+esc(a.unidade||''):'-'}</td>
            <td class="n">${x!=null?nf(x*100,0)+'%':'-'}</td></tr>`;
        }).join('')).join('');
    }).join('');
    return `<div class="card"><h3>${t==='—' ? 'Outros locais' : 'Torre '+esc(t)}</h3>
      <div class="tw"><table><thead><tr>
      <th>Serviço</th><th>Atividade</th><th>Onde</th><th>Status</th><th>Início</th><th>1º lanç.</th>
      <th>Último lanç.</th><th>Fim previsto</th><th class="n">Realizado</th><th class="n">Avanço</th>
      </tr></thead><tbody>${linhas}</tbody></table></div></div>`;
  }).join('');
  return blocos || '<div class="empty">Nenhum local com atividade para este filtro.</div>';
}

function miniAtividade(a){
  const av = frac(a.avanco), n = Number(a.lancamentos||0);
  return `<div class="mini ${clsSt(a.status)}">
    <span class="st">${esc(a.status)}</span>
    <b>${a.servico_codigo?esc(a.servico_codigo)+' · ':''}${esc(a.titulo)}</b>
    <div class="row">
      <div><i>Início</i>${dmy(a.data_inicio)}</div>
      <div><i>Último lanç.</i>${dmy(a.ultimo_lancamento)}</div>
      <div><i>Fim previsto</i>${dmy(a.data_fim_prevista)}</div>
      <div><i>Fim real</i>${dmy(a.data_fim_real)}</div>
      <div><i>Realizado</i>${a.qtd_realizada!=null
        ? nf(a.qtd_realizada,2)+' '+esc(a.unidade||'') : '-'}</div>
      ${a.quantidade_prevista?`<div><i>Previsto</i>${nf(a.quantidade_prevista,2)} ${esc(a.unidade||'')}</div>`:''}
      ${a.rup!=null?`<div><i>RUP</i>${nf(a.rup,3)}</div>`:''}
    </div>
    ${av!=null?`<div class="pbw">
      <div class="pb ${av>=1?'ok':'ac'}"><i style="width:${(av*100).toFixed(0)}%"></i></div>
      <span class="pct">${nf(av*100,0)}%</span></div>`:''}
    <div class="acts-b">
      ${htmlStatusSel(a)}
      ${n?`<button class="btn sec sm" data-vl="${a.id}">Lançamentos (${n})</button>`:''}
      <button class="btn sec sm" data-lc="${a.local_id||''}" data-sv="${a.servico_id||''}">Lançar aqui</button>
    </div>
    <div class="lanc hide" data-box="${a.id}"></div>
  </div>`;
}

/* ---------- CADASTROS ---------- */
function renderCadastros(){ tabColab(); tabServ(); tabLoc(); }
const inp = (t,k,v,extra='') => `<input type="${t}" data-k="${k}" value="${v??''}" ${extra}>`;

function tabColab(){
  const e = eng();
  $('cc-tab').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Matrícula</th><th>Nome</th><th>Categoria</th><th>Função</th><th>Equipe</th>
    <th>Encarregado</th>${e?'<th></th>':''}</tr></thead><tbody>
    ${S.colab.map(c=>`<tr data-id="${c.id}">
      <td>${e?inp('text','matricula',esc(c.matricula),'style="max-width:88px"'):esc(c.matricula)}</td>
      <td>${e?inp('text','nome',esc(c.nome)):esc(c.nome)}</td>
      <td>${e?`<select data-k="categoria">
        <option ${c.categoria==='Profissional'?'selected':''}>Profissional</option>
        <option ${c.categoria==='Servente'?'selected':''}>Servente</option></select>`:esc(c.categoria)}</td>
      <td>${e?inp('text','funcao',esc(c.funcao)):esc(c.funcao||'-')}</td>
      <td>${e?inp('text','equipe',esc(c.equipe),'style="max-width:92px"'):esc(c.equipe||'-')}</td>
      <td>${e?inp('text','encarregado',esc(c.encarregado)):esc(c.encarregado||'-')}</td>
      ${e?'<td><button class="btn sm" data-sv="1">Salvar</button></td>':''}</tr>`).join('')}
    </tbody></table></div>`;
  if(e) ligarSalvar('cc-tab','prod_colaboradores', carregarCadastros);
}
function tabServ(){
  const e = eng();
  const pv = (sid,cat) => { const p = S.precos.find(x=>x.servico_id===sid && x.categoria===cat);
    return p ? p.valor : 0; };
  $('cs-tab').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Código</th><th>Serviço</th><th>Material / equipamento</th><th>Un.</th><th class="n">Meta/dia</th>
    ${e?'<th class="n">R$ profissional</th><th class="n">R$ servente</th><th></th>':''}
    </tr></thead><tbody>
    ${S.serv.map(s=>`<tr data-id="${s.id}">
      <td>${e?inp('text','codigo',esc(s.codigo),'style="max-width:78px"'):esc(s.codigo)}</td>
      <td>${e?inp('text','nome',esc(s.nome)):esc(s.nome)}</td>
      <td>${e?inp('text','material',esc(s.material)):esc(s.material||'-')}</td>
      <td>${e?inp('text','unidade',esc(s.unidade),'style="max-width:56px"'):esc(s.unidade)}</td>
      <td class="n">${e?inp('number','meta_dia',s.meta_dia,'step="0.01"'):nf(s.meta_dia)}</td>
      ${e?`<td class="n">${inp('number','preco_Profissional',pv(s.id,'Profissional'),'step="0.0001"')}</td>
          <td class="n">${inp('number','preco_Servente',pv(s.id,'Servente'),'step="0.0001"')}</td>
          <td><button class="btn sm" data-sv="1">Salvar</button></td>`:''}
      </tr>`).join('')}
    </tbody></table></div>
    ${e?'<div class="fld"><div class="hint">Preço unitário por unidade do serviço. Deixe 0 em quem não recebe por produção.</div></div>':''}`;
  if(e) ligarSalvarServ();
}
function tabLoc(){
  const e = eng(), nv = S.tem006 !== false;     // coluna nivel so existe depois da migracao 006
  const un = S.loc.some(ehUnidade);                          // ha apartamentos cadastrados
  // colunas da migracao 008; sem elas o vinculo vale pelo nome e nao se edita aqui
  const temCol = S.loc.some(l => l.pai_id !== undefined || l.tipo !== undefined);
  const pais = locaisPai().slice().sort((a,b)=>-ordenaAndar(a,b));
  const selPai = l => `<select data-k="pai_id" data-num="1" style="max-width:150px">
      <option value="">-</option>
      ${pais.filter(x=>x.id!==l.id).map(x=>`<option value="${x.id}"${
        String(x.id)===String(l.pai_id)?' selected':''}>${esc(x.nome)}</option>`).join('')}
    </select>`;
  const selTipo = l => `<select data-k="tipo" style="max-width:112px">
      ${['pavimento','unidade','area'].map(t=>`<option value="${t}"${
        (l.tipo||'pavimento')===t?' selected':''}>${t}</option>`).join('')}
    </select>`;
  $('cl-tab').innerHTML = `<div class="tw"><table><thead><tr>
    <th>Local / frente</th>${un?'<th>Tipo</th><th>Pertence a</th>':''}
    <th>Torre</th><th>Pavimento</th>
    ${nv?'<th class="n">Nível</th>':''}<th class="n">Ordem</th>${e?'<th></th>':''}
    </tr></thead><tbody>
    ${S.loc.map(l=>`<tr data-id="${l.id}">
      <td>${e?inp('text','nome',esc(l.nome)):esc(l.nome)}</td>
      ${un?`<td>${e&&temCol?selTipo(l):esc(l.tipo||(ehUnidade(l)?'unidade':'pavimento'))}</td>
           <td>${e&&temCol?selPai(l)
             :esc((S.loc.find(x=>Number(x.id)===paiDaUnidade(l))||{}).nome||'-')}</td>`:''}
      <td>${e?inp('text','torre',esc(l.torre),'style="max-width:68px"'):esc(l.torre||'-')}</td>
      <td>${e?inp('text','pavimento',esc(l.pavimento),'style="max-width:88px"'):esc(l.pavimento||'-')}</td>
      ${nv?`<td class="n">${e?inp('number','nivel',l.nivel,'step="1" style="max-width:72px"')
        :(l.nivel??'-')}</td>`:''}
      <td class="n">${e?inp('number','ordem',l.ordem):l.ordem}</td>
      ${e?'<td><button class="btn sm" data-sv="1">Salvar</button></td>':''}</tr>`).join('')}
    </tbody></table></div>
    ${nv?`<div class="fld"><div class="hint">Nível ordena o esquema vertical da aba Obra:
      0 é o térreo, 1 o primeiro pavimento, -1 o subsolo, 90 a cobertura. Deixe vazio em
      periferia, canteiro e áreas que não entram na pilha de andares.</div></div>`:''}
    ${un&&temCol?`<div class="fld"><div class="hint"><b>Tipo</b> diz como o local entra na obra:
      <b>pavimento</b> é o andar inteiro (apontamento macro, "2º pavimento - Torre BC"),
      <b>unidade</b> é o apartamento ("201 B") e precisa de <b>Pertence a</b> apontando
      para o seu pavimento, <b>area</b> fica fora da pilha de andares. O pavimento soma o
      que foi lançado nele mais o que foi lançado nas suas unidades.</div></div>`
    :`<div class="fld"><div class="hint">O apartamento se liga ao pavimento pelo próprio
      nome: <b>201 B</b> é o apto 01 do 2º pavimento da Torre B, e <b>001 A</b> é o 01 do
      térreo da Torre A. Torre B e Torre C dividem o pavimento "… - Torre BC". O botão
      <b>Gerar apartamentos</b> cadastra os 46 de uma vez, pulando o que já existe.
      </div></div>`}`;
  if(e) ligarSalvar('cl-tab','prod_locais', carregarCadastros);
}
function lerLinha(tr){
  const o = {};
  tr.querySelectorAll('[data-k]').forEach(i=>{
    const k = i.dataset.k; let v = i.value;
    if(i.type==='number' || i.dataset.num) v = v===''?null:Number(v);
    else v = (v||'').trim() || null;
    o[k] = v;
  });
  return o;
}
function ligarSalvar(boxId, tabela, depois){
  $(boxId).querySelectorAll('[data-sv]').forEach(b=>{
    b.onclick = async () => {
      const tr = b.closest('tr'), reg = lerLinha(tr);
      b.disabled = true;
      const { error } = await sb.from(tabela).update(reg).eq('id', Number(tr.dataset.id));
      b.disabled = false;
      if(error) return toast(error.message, true);
      toast('Salvo'); if(depois) await depois();
    };
  });
}
function ligarSalvarServ(){
  $('cs-tab').querySelectorAll('[data-sv]').forEach(b=>{
    b.onclick = async () => {
      const tr = b.closest('tr'), id = Number(tr.dataset.id), tudo = lerLinha(tr);
      const precos = [
        {servico_id:id, categoria:'Profissional', valor: Number(tudo.preco_Profissional||0)},
        {servico_id:id, categoria:'Servente',     valor: Number(tudo.preco_Servente||0)}];
      delete tudo.preco_Profissional; delete tudo.preco_Servente;
      b.disabled = true;
      const r1 = await sb.from('prod_servicos').update(tudo).eq('id',id);
      const r2 = await sb.from('prod_precos').upsert(precos, {onConflict:'servico_id,categoria'});
      b.disabled = false;
      const err = r1.error || r2.error;
      if(err) return toast(err.message, true);
      toast('Serviço e preços salvos'); await carregarCadastros(); tabServ();
    };
  });
}
async function novoRegistro(tabela, reg, depois){
  const { error } = await sb.from(tabela).insert(reg);
  if(error) return toast(error.message, true);
  toast('Adicionado'); await carregarCadastros(); depois();
}
$('cc-novo').onclick = () => {
  const mat = prompt('Matrícula do novo colaborador:'); if(!mat) return;
  const nome = prompt('Nome completo:'); if(!nome) return;
  const cat = confirm('É profissional? (OK = profissional, Cancelar = servente)') ? 'Profissional' : 'Servente';
  novoRegistro('prod_colaboradores', {matricula:mat.trim(), nome:nome.trim().toUpperCase(),
    categoria:cat, funcao: cat==='Profissional'?'Pedreiro':'Servente Geral'}, tabColab);
};
$('cs-novo').onclick = () => {
  const cod = prompt('Código do serviço (ex.: REV-03):'); if(!cod) return;
  const nome = prompt('Nome do serviço:'); if(!nome) return;
  const un = prompt('Unidade (m, m², m³, kg, h):'); if(!un) return;
  novoRegistro('prod_servicos', {codigo:cod.trim().toUpperCase(), nome:nome.trim(), unidade:un.trim()}, tabServ);
};
/* ---------- gerar a planta de uma vez ----------
   O empreendimento: Torre A com 2 apartamentos por andar do térreo ao 7º;
   Torres B e C com 2 por andar até o 6º e 1 no 7º. Total 46.
   Torre B e Torre C dividem o pavimento "... - Torre BC", que é como a obra
   já estava cadastrada; cada apartamento guarda a sua torre real.
   Tudo é INSERT nas colunas que já existem: não depende de migração. */
function pavimentosPadrao(){
  const out = [];
  for(let n = 0; n <= 7; n++) ['A','BC'].forEach(t => out.push({
    nome: (n===0 ? 'Térreo' : n+'º pavimento') + ' - Torre ' + t,
    torre: t, pavimento: n===0 ? 'Térreo' : n+'º', nivel: n,
    ordem: (n+1)*10 + (t==='A' ? 0 : 1), ativo: true
  }));
  return out;
}
function apartamentosPadrao(){
  const out = [];
  for(let n = 0; n <= 7; n++) ['A','B','C'].forEach(t => {
    const qtd = (n===7 && t!=='A') ? 1 : 2;      // 701 B e 701 C são únicos no 7º
    for(let u = 1; u <= qtd; u++) out.push({
      nome: n + String(u).padStart(2,'0') + ' ' + t,
      torre: t, pavimento: n===0 ? 'Térreo' : n+'º', nivel: n,
      ordem: 1000 + n*10 + (t==='A' ? 0 : t==='B' ? 2 : 4) + u, ativo: true,
      torrePav: t==='A' ? 'A' : 'BC'
    });
  });
  return out;
}
// insere e, se o banco ainda não tem as colunas novas, repete sem elas
async function inserirLocais(regs){
  let r = await sb.from('prod_locais').insert(regs);
  if(r.error && semView(r.error)){
    const limpo = regs.map(x => { const {pai_id, tipo, ...resto} = x; return resto; });
    r = await sb.from('prod_locais').insert(limpo);
  }
  if(r.error && semView(r.error)){
    const limpo = regs.map(x => { const {pai_id, tipo, nivel, ...resto} = x; return resto; });
    r = await sb.from('prod_locais').insert(limpo);
  }
  return r.error;
}
$('cl-planta').onclick = async () => {
  if(!navigator.onLine) return toast('Cadastrar apartamentos precisa de internet', true);
  const temNome = n => S.loc.some(l => String(l.nome||'').trim().toLowerCase() === n.toLowerCase());
  const pavsFalta = pavimentosPadrao().filter(p => !S.loc.some(l =>
    ehPavimento(l) && String(torreDoLocal(l)||'').toUpperCase() === p.torre
                   && nivelDoLocal(l) === p.nivel));
  const aptosFalta = apartamentosPadrao().filter(a => !temNome(a.nome));
  if(!pavsFalta.length && !aptosFalta.length)
    return toast('Os 46 apartamentos já estão cadastrados');
  if(!confirm('Cadastrar a planta do empreendimento?\n\n'
      + (pavsFalta.length ? pavsFalta.length + ' pavimento(s): ' + pavsFalta.map(p=>p.nome).join(', ') + '\n\n' : '')
      + (aptosFalta.length ? aptosFalta.length + ' apartamento(s): ' + aptosFalta.map(a=>a.nome).join(', ') + '\n\n' : '')
      + 'Nada do que já está cadastrado é alterado.')) return;

  const b = $('cl-planta'); b.disabled = true; b.textContent = 'Cadastrando...';
  try {
    if(pavsFalta.length){
      const erro = await inserirLocais(pavsFalta.map(p => ({...p, tipo:'pavimento'})));
      if(erro) throw erro;
      await carregarCadastros();                  // precisa dos ids para o pai_id
    }
    if(aptosFalta.length){
      const regs = aptosFalta.map(a => {
        const p = S.loc.find(l => ehPavimento(l)
          && String(torreDoLocal(l)||'').toUpperCase() === a.torrePav
          && nivelDoLocal(l) === a.nivel);
        const {torrePav, ...reg} = a;
        return {...reg, tipo:'unidade', pai_id: p ? p.id : null};
      });
      // em blocos, para não estourar a requisição nem perder tudo num erro
      for(let i = 0; i < regs.length; i += 20){
        const erro = await inserirLocais(regs.slice(i, i+20));
        if(erro) throw erro;
      }
    }
    await carregarCadastros(); tabLoc();
    toast('Planta cadastrada: ' + pavsFalta.length + ' pavimento(s) e '
          + aptosFalta.length + ' apartamento(s)');
  } catch(e){
    toast('Não deu para cadastrar: ' + (e.message || e), true);
    await carregarCadastros(); tabLoc();
  }
  b.disabled = false; b.textContent = 'Gerar apartamentos';
};

$('cl-novo').onclick = () => {
  const nome = prompt('Nome do local, pavimento ou apartamento (ex.: 301 B):'); if(!nome) return;
  const reg = {nome:nome.trim(), ordem:50};
  const pais = locaisPai().slice().sort((a,b)=>-ordenaAndar(a,b));
  if(pais.length && confirm('É um apartamento dentro de um pavimento?\n\nOK = apartamento   |   Cancelar = pavimento ou área')){
    const lista = pais.map((p,i)=>(i+1)+' - '+p.nome).join('\n');
    const esc1 = prompt('A que pavimento ele pertence?\n\n'+lista+'\n\nDigite o número:');
    const p = pais[Number(esc1)-1];
    if(!p) return toast('Pavimento não reconhecido: nada foi criado', true);
    reg.pai_id = p.id; reg.tipo = 'unidade'; reg.nivel = p.nivel;
    reg.pavimento = p.pavimento;
    const m = reg.nome.match(/([A-Za-z])\s*$/);
    reg.torre = m ? m[1].toUpperCase() : p.torre;
    reg.ordem = 1000 + (Number(p.nivel)||0)*10;
  }
  novoRegistro('prod_locais', reg, tabLoc);
};

/* ---------- conexao e instalacao ---------- */
$('sync-ja').onclick = () => sincronizar(true);
window.addEventListener('online',  () => { atualizarBarra(); sincronizar(); });
window.addEventListener('offline', () => atualizarBarra());
setInterval(() => { if(navigator.onLine && fila().length) sincronizar(); }, 60000);
document.addEventListener('visibilitychange', () => {
  if(!document.hidden && navigator.onLine && fila().length) sincronizar();
});
if('serviceWorker' in navigator){
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(()=>{}));
}

boot();
