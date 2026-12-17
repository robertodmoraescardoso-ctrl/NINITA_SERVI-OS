/* ============================================================
   TESTE DA INTERFACE - Villa Ninita

   Roda o app de verdade num navegador, com um Supabase falso
   (testes/mock-supabase.js) que imita as tabelas, as views e os
   gatilhos da migracao 006. Nao toca no banco real.

   Como rodar na sua maquina:
     npm install -D playwright
     npx playwright install chromium
     node testes/rodar.js

   Sai com codigo 1 se alguma verificacao falhar, para o CI barrar
   o merge. As telas ficam em testes/telas/.
   ============================================================ */
'use strict';
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const SITE = path.join(__dirname, '.site');
const TELAS = path.join(__dirname, 'telas');
const PORTA = 8777;

/* ---------- monta uma copia do app com o Supabase falso ---------- */
function montarSite(){
  fs.rmSync(SITE, {recursive:true, force:true});
  fs.mkdirSync(path.join(SITE,'assets','img'), {recursive:true});
  ['index.html','app.js','styles.css','config.js','manifest.json','sw.js']
    .forEach(f => fs.copyFileSync(path.join(RAIZ,f), path.join(SITE,f)));
  const img = path.join(RAIZ,'assets','img');
  if(fs.existsSync(img)) fs.readdirSync(img)
    .forEach(f => fs.copyFileSync(path.join(img,f), path.join(SITE,'assets','img',f)));
  fs.copyFileSync(path.join(__dirname,'mock-supabase.js'), path.join(SITE,'mock-supabase.js'));

  const htmlPath = path.join(SITE,'index.html');
  const antes = fs.readFileSync(htmlPath,'utf8');
  const cdn = /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/;
  if(!cdn.test(antes)) throw new Error('nao achei a tag do Supabase no index.html');
  fs.writeFileSync(htmlPath, antes.replace(cdn, '<script src="mock-supabase.js"></script>'));
}

/* ---------- servidor estatico simples ---------- */
const TIPOS = {'.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.png':'image/png'};
function servir(){
  return new Promise(resolve => {
    const s = http.createServer((req,res)=>{
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/,'') || 'index.html';
      const arq = path.join(SITE, rel);
      if(!arq.startsWith(SITE) || !fs.existsSync(arq)){ res.writeHead(404); return res.end('nao achei'); }
      res.writeHead(200, {'Content-Type': TIPOS[path.extname(arq)] || 'application/octet-stream'});
      res.end(fs.readFileSync(arq));
    });
    s.listen(PORTA, '127.0.0.1', () => resolve(s));
  });
}

/* ---------- placar ---------- */
const ok = [], falhas = [];
function checa(nome, cond, extra){
  (cond ? ok : falhas).push(nome + (extra ? ' -> ' + extra : ''));
  console.log((cond ? 'OK   ' : 'FALHA') + '  ' + nome + (extra ? '  [' + extra + ']' : ''));
}

(async () => {
  montarSite();
  fs.mkdirSync(TELAS, {recursive:true});
  const servidor = await servir();
  const BASE = 'http://127.0.0.1:' + PORTA;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport:{width:412, height:900}, deviceScaleFactor:2 });
  const erros = [];
  p.on('pageerror', e => erros.push(String(e)));
  p.on('console', m => { if(m.type()==='error') erros.push('console: '+m.text()); });

  await p.goto(BASE + '/index.html');
  await p.waitForSelector('#app:not(.hide)', {timeout:15000});
  checa('app abriu', true);
  checa('barra inferior com 6 abas', (await p.locator('nav button').count()) === 6,
        (await p.locator('nav button').allInnerTexts()).join('/'));
  checa('aviso da migracao 006 nao aparece', (await p.locator('#a-aviso .msg').count()) === 0);

  /* ---------- 1. lancamento em atividade que ja existe ---------- */
  await p.selectOption('#f-servico', {label:'ALV-02 - Elevação de alvenaria'});
  checa('lista de locais agrupa por torre',
        (await p.locator('#f-local optgroup').count()) >= 2,
        (await p.locator('#f-local optgroup').evaluateAll(g=>g.map(x=>x.label))).join(' | '));
  checa('lista de locais traz os apartamentos',
        (await p.locator('#f-local option').evaluateAll(o=>o.map(x=>x.textContent.trim())))
          .some(t=>t==='102 A'));
  await p.selectOption('#f-local', {label:'1º pavimento - Torre A · pavimento inteiro'});
  await p.fill('#f-data', '2026-12-01');
  await p.dispatchEvent('#f-data', 'change');
  await p.fill('#f-total', '20');
  await p.locator('#lista-colab .pk input[type=checkbox]').nth(0).check();
  await p.locator('#lista-colab .pk input[type=checkbox]').nth(1).check();
  checa('rateio calculado antes de salvar',
        (await p.locator('#box-rateio').innerText()).includes('10,000'));
  await p.click('#b-salvar');
  await p.waitForTimeout(400);

  let db = await p.evaluate(() => window.__VN_DB);
  const novo = db.prod_apontamentos.find(a => a.data === '2026-12-01'
    && Number(a.local_id) === 2);
  checa('lancamento gravado', !!novo);
  checa('lancamento entrou na atividade que ja existia', novo && novo.atividade_id === 1,
        'atividade_id = ' + (novo && novo.atividade_id));
  const prog = db.prod_programacao.find(x => x.data === '2026-12-01' && x.servico_id === 2);
  checa('dia apareceu na Semana sozinho', !!prog && prog.origem === 'lancamento');
  checa('equipe da Semana veio do lancamento',
        !!prog && prog.colaborador_ids.length === 2, JSON.stringify(prog && prog.colaborador_ids));
  checa('lista do dia mostra o lancamento', (await p.locator('#hoje-lista .act').count()) >= 1);
  await p.screenshot({path: path.join(TELAS,'1-lancar.png'), fullPage:true});

  /* ---------- 2. lancamento em local sem atividade abre uma nova ---------- */
  await p.selectOption('#f-servico', {label:'REV-01 - Chapisco'});
  await p.selectOption('#f-local', {label:'2º pavimento - Torre A'});
  await p.fill('#f-data', '2026-12-01');
  await p.dispatchEvent('#f-data', 'change');
  await p.fill('#f-total', '60');
  await p.locator('#lista-colab .pk input[type=checkbox]').nth(0).check();
  await p.click('#b-salvar');
  await p.waitForTimeout(400);
  db = await p.evaluate(() => window.__VN_DB);
  const auto = db.prod_atividades.find(a => a.origem === 'lancamento');
  checa('atividade nova aberta pelo lancamento', !!auto, auto && auto.titulo);
  checa('atividade nova comeca no dia do lancamento',
        !!auto && auto.data_inicio === '2026-12-01' && auto.status === 'Em andamento');

  /* ---------- 3. SEMANA ---------- */
  await p.click('nav button[data-view="semana"]');
  await p.fill('#w-ref', '2026-12-01');
  await p.dispatchEvent('#w-ref', 'change');
  await p.waitForTimeout(400);
  const semana = await p.locator('#w-grade').innerText();
  checa('Semana marca o dia que entrou por lancamento', semana.includes('lançado sem programação'));
  checa('Semana mostra a atividade do servico', /atividade:/.test(semana));
  const btnLanc = p.locator('#w-grade [data-wlanc]').first();
  checa('Semana tem botao de lancamentos', await btnLanc.count() > 0);
  await btnLanc.click();
  await p.waitForTimeout(250);
  checa('Semana abre a tabela de lancamentos do dia',
        (await p.locator('#w-grade .lanc:not(.hide) table').count()) > 0);
  await p.screenshot({path: path.join(TELAS,'2-semana.png'), fullPage:true});

  /* ---------- 4. ATIVIDADES ---------- */
  await p.click('nav button[data-view="atividades"]');
  await p.waitForTimeout(400);
  const ativTxt = (await p.locator('#a-lista').innerText()).toLowerCase();
  checa('Atividades carregou', (await p.locator('#a-lista .act').count()) >= 3,
        (await p.locator('#a-lista .act').count()) + ' cartoes');
  checa('Atividades mostra 1o e ultimo lancamento',
        ativTxt.includes('1º lançamento') && ativTxt.includes('último lançamento'));
  checa('Atividades mostra realizado e avanco', ativTxt.includes('realizado') && /%/.test(ativTxt));
  checa('atividade automatica vem marcada', ativTxt.includes('automática'));
  const cardAlv = p.locator('#a-lista .act')
    .filter({hasText:'Elevação de alvenaria - 1º pavimento'}).first();
  await cardAlv.locator('[data-vl]').click();
  await p.waitForTimeout(350);
  checa('atividade abre os lancamentos dela',
        await cardAlv.locator('.lanc:not(.hide) table').count() > 0);
  const linhasTab = await cardAlv.locator('.lanc:not(.hide) tbody tr').count();
  checa('lancamentos da atividade: 24/11, 25/11 e 01/12', linhasTab === 3, linhasTab + ' linhas');
  await p.screenshot({path: path.join(TELAS,'3-atividades.png'), fullPage:true});

  await p.selectOption('#a-filtro-loc', {label:'Térreo - Torre A'});
  await p.waitForTimeout(250);
  checa('filtro por local funciona', (await p.locator('#a-lista .act').count()) === 1,
        (await p.locator('#a-lista .act').count()) + ' cartoes');
  await p.selectOption('#a-filtro-loc', '');

  /* ---------- 4b. status direto no cartao ---------- */
  const alv = p.locator('#a-lista .act')
    .filter({hasText:'Elevação de alvenaria - 1º pavimento'}).first();
  checa('cartão da atividade tem seletor de status',
        await alv.locator('.st-sel').count() === 1);
  checa('seletor mostra o status atual',
        await alv.locator('.st-sel').inputValue() === 'Em andamento',
        await alv.locator('.st-sel').inputValue());
  await alv.locator('.st-sel').selectOption('Concluída');
  await p.waitForTimeout(700);
  let at1 = await p.evaluate(() => window.__VN_DB.prod_atividades.find(a=>a.id===1));
  checa('marcar Concluída grava o status', at1.status === 'Concluída', at1.status);
  // fim real = ultimo dia lancado (01/12), nao a data de hoje
  checa('Concluída usa o último lançamento como fim real',
        at1.data_fim_real === '2026-12-01', String(at1.data_fim_real));
  const alv2 = p.locator('#a-lista .act')
    .filter({hasText:'Elevação de alvenaria - 1º pavimento'}).first();
  checa('cartão recarrega com o status novo',
        (await alv2.locator('.st').innerText()).trim().toLowerCase() === 'concluída',
        await alv2.locator('.st').innerText());
  await alv2.locator('.st-sel').selectOption('Em andamento');
  await p.waitForTimeout(700);
  at1 = await p.evaluate(() => window.__VN_DB.prod_atividades.find(a=>a.id===1));
  checa('reabrir volta para Em andamento e tira o fim real',
        at1.status === 'Em andamento' && at1.data_fim_real == null,
        at1.status + ' / fim real ' + String(at1.data_fim_real));

  /* ---------- 4c. LINHA DO TEMPO ---------- */
  await p.click('#a-visao button[data-visao="linha"]');
  await p.waitForTimeout(400);
  // periodo fixo: o teste nao pode depender da data em que o CI roda
  await p.fill('#l-de', '2026-11-01');
  await p.dispatchEvent('#l-de', 'change');
  await p.fill('#l-ate', '2026-12-31');
  await p.dispatchEvent('#l-ate', 'change');
  await p.waitForTimeout(500);
  checa('linha do tempo escondeu os cartoes',
        (await p.locator('#a-lista').getAttribute('class')).includes('hide'));
  const nLn = await p.locator('#l-gantt .gan-ln').count();
  checa('linha do tempo desenhou uma barra por atividade', nLn >= 4, nLn + ' linhas');
  const ganTxt = (await p.locator('#l-gantt').innerText()).toLowerCase();
  checa('cada linha mostra inicio, fim e duracao',
        ganTxt.includes('início') && ganTxt.includes('fim') && ganTxt.includes('duração'));
  // a barra do realizado tem largura proporcional aos dias lancados
  const larguras = await p.locator('#l-gantt .gan-real').evaluateAll(
    es => es.map(e => parseFloat(e.style.width)));
  checa('barras do realizado tem largura em dias',
        larguras.length >= 4 && larguras.every(w => w > 0 && w <= 100),
        larguras.map(w=>w.toFixed(1)+'%').join(', '));
  const lnAlv = p.locator('#l-gantt .gan-ln').filter({hasText:'Elevação de alvenaria'}).first();
  checa('atividade sem fim real aparece como "em aberto"',
        (await lnAlv.innerText()).toLowerCase().includes('em aberto'));
  checa('atividade sem fim real tem a barra de previsto',
        await lnAlv.locator('.gan-prev').count() === 1);
  const lnCha = p.locator('#l-gantt .gan-ln').filter({hasText:'Chapisco'}).first();
  checa('atividade concluida mostra o fim real',
        (await lnCha.innerText()).includes('27/11/2026'),
        (await lnCha.innerText()).replace(/\n/g,' '));
  checa('KPIs da linha do tempo', (await p.locator('#l-kpis .kpi').count()) === 4,
        (await p.locator('#l-kpis').innerText()).replace(/\n/g,' '));
  checa('linha do tempo avisa o fim previsto vencido',
        (await p.locator('#l-gantt .gan-flag').count()) >= 1,
        (await p.locator('#l-gantt .gan-flag').allInnerTexts()).join(' | '));
  await p.screenshot({path: path.join(TELAS,'11-linha-tempo.png'), fullPage:true});

  // abrir a atividade: quem trabalhou, com o primeiro e o ultimo dia de cada um
  await lnAlv.locator('.gan-rot').click();
  await p.waitForTimeout(300);
  const det = lnAlv.locator('.gan-det:not(.hide)');
  checa('abrir a atividade lista quem trabalhou nela',
        await det.locator('table tbody tr').count() >= 2,
        (await det.locator('table tbody tr').count()) + ' colaboradores');
  const detTxt = (await det.innerText()).toLowerCase();
  checa('cada colaborador tem 1o e ultimo dia na atividade',
        detTxt.includes('1º dia') && detTxt.includes('último dia'));
  checa('o colaborador que seguiu ate o fim aparece com 01/12',
        (await det.innerText()).includes('01/12/2026'),
        (await det.innerText()).replace(/\n/g,' ').slice(0,160));

  // fechamento do periodo por colaborador
  const fech = (await p.locator('#l-colab').innerText());
  checa('fechamento por colaborador lista a equipe',
        (await p.locator('#l-colab table tbody tr').count()) >= 3,
        (await p.locator('#l-colab table tbody tr').count()) + ' linhas');
  checa('fechamento traz dias, presenca e producao',
        /presen/i.test(fech) && /%/.test(fech) && /m²|m2/i.test(fech));
  checa('fechamento mostra o primeiro e o ultimo dia de cada um',
        fech.includes('24/11/2026') && fech.includes('01/12/2026'));
  await p.locator('#l-box-colab').scrollIntoViewIfNeeded();
  await p.screenshot({path: path.join(TELAS,'12-fechamento-colab.png'), fullPage:true});

  // a linha do tempo respeita o filtro de local da aba
  await p.selectOption('#a-filtro-loc', {label:'Térreo - Torre A'});
  await p.waitForTimeout(300);
  checa('linha do tempo respeita o filtro de local',
        (await p.locator('#l-gantt .gan-ln').count()) === 1,
        (await p.locator('#l-gantt .gan-ln').count()) + ' linhas');
  await p.selectOption('#a-filtro-loc', '');
  await p.waitForTimeout(300);
  // e volta para os cartoes sem perder nada
  await p.click('#a-visao button[data-visao="cartoes"]');
  await p.waitForTimeout(400);
  checa('voltar para cartoes mostra os cartoes de novo',
        (await p.locator('#a-lista .act').count()) >= 3 &&
        (await p.locator('#l-gantt').getAttribute('class')).includes('hide'));

  /* ---------- 5. OBRA: esquema vertical ---------- */
  await p.click('nav button[data-view="obra"]');
  await p.waitForTimeout(500);
  checa('esquema montou as torres', (await p.locator('.torre').count()) >= 2,
        (await p.locator('.torre h3').allInnerTexts()).join(' | ').replace(/\n/g,' '));
  const niveis = await p.locator('.torre').first().locator('.andar > .andar-ln .nv').allInnerTexts();
  checa('andares de cima para baixo', JSON.stringify(niveis) === JSON.stringify(['3º','2º','1º','T']),
        JSON.stringify(niveis));
  // o 3o pavimento tem a torre so no nome, sem a coluna preenchida
  const torreA = await p.locator('.torre').first().innerText();
  checa('local com a torre so no nome entra na torre certa',
        torreA.includes('3º pavimento') && !(await p.locator('.torre').last().innerText()).includes('3º pavimento'));
  // andar com atividade em andamento e sem quantidade prevista nao pode mostrar 0%
  const semPrev = p.locator('.andar').filter({hasText:'3º pavimento'}).first();
  checa('andar sem previsto mostra "-" em vez de 0%',
        (await semPrev.locator('.pct').innerText()).trim() === '-',
        await semPrev.locator('.pct').innerText());
  checa('andar sem previsto avisa o motivo',
        (await semPrev.innerText()).toLowerCase().includes('sem previsto'));
  checa('KPIs do esquema', (await p.locator('#o-kpis .kpi').count()) === 5,
        (await p.locator('#o-kpis').innerText()).replace(/\n/g,' '));

  /* ---------- 5b. UNIDADES (apartamentos) ---------- */
  const pav1 = p.locator('.andar').filter({hasText:'1º pavimento'}).first();
  // 1º pavimento da Torre A: 300 m2 previstos no macro (74 feitos, com o
  // lancamento do teste 1) e 100 m2 no apartamento 102 A (40 feitos).
  // Somado da 114/400 = 28%. A media das duas atividades daria 32%:
  // e exatamente o que nao queremos, porque o apto pesaria igual ao andar.
  checa('avanço do pavimento soma o macro e as unidades',
        (await pav1.locator('.andar-ln .pct').first().innerText()).trim() === '28%',
        await pav1.locator('.andar-ln .pct').first().innerText());
  await pav1.locator('.andar-ln').click();
  await p.waitForTimeout(300);
  checa('pavimento aberto lista as suas unidades',
        (await pav1.locator('.uni').count()) === 2,
        (await pav1.locator('.uni .nv').allInnerTexts()).join(', '));
  checa('pavimento aberto separa macro e unidades',
        (await pav1.innerText()).toLowerCase().includes('apontado no pavimento inteiro') &&
        (await pav1.innerText()).toLowerCase().includes('por unidade'));
  checa('resumo por serviço soma os dois apontamentos',
        (await pav1.innerText()).includes('400,00') && (await pav1.innerText()).includes('114,00'),
        (await pav1.innerText()).replace(/\n/g,' ').slice(0,200));
  const ap102 = pav1.locator('.uni').filter({hasText:'102 A'}).first();
  checa('unidade com apontamento mostra o seu avanço',
        (await ap102.locator('.uni-ln .pct').innerText()).trim() === '40%',
        await ap102.locator('.uni-ln .pct').innerText());
  await ap102.locator('.uni-ln').click();
  await p.waitForTimeout(300);
  const det102 = (await ap102.innerText()).toLowerCase();
  checa('unidade aberta mostra início e fim das suas atividades',
        det102.includes('início') && det102.includes('fim previsto') && det102.includes('último lanç.'));
  const ap101 = pav1.locator('.uni').filter({hasText:'101 A'}).first();
  checa('unidade sem apontamento mostra "-" e não 0%',
        (await ap101.locator('.uni-ln .pct').innerText()).trim() === '-',
        await ap101.locator('.uni-ln .pct').innerText());
  await p.screenshot({path: path.join(TELAS,'8-obra-unidades.png'), fullPage:true});
  await p.locator('.torre').first().locator('.andar-ln').nth(1).click();
  await p.waitForTimeout(250);
  checa('andar abre o andamento das atividades', (await p.locator('.andar.on .mini').count()) >= 1);
  const mini = (await p.locator('.andar.on .mini').first().innerText()).toLowerCase();
  checa('andar mostra inicio e ultimo lancamento',
        mini.includes('início') && mini.includes('último lanç.'));
  await p.locator('.andar.on .mini [data-vl]').first().click();
  await p.waitForTimeout(400);
  checa('lancamentos abrem dentro do andar',
        (await p.locator('.andar.on .mini .lanc:not(.hide) table').count()) > 0);
  checa('andar aberto traz a tabela de início e fim das atividades',
        (await p.locator('.andar.on .lanc table th').allInnerTexts())
          .join('|').toLowerCase().includes('fim previsto'));
  await p.screenshot({path: path.join(TELAS,'4-obra.png'), fullPage:true});

  // visao de tabela por local
  await p.click('#o-visao button[data-visao="tabela"]');
  await p.waitForTimeout(400);
  const tab = (await p.locator('#o-predio').innerText()).toLowerCase();
  checa('tabela por local lista início e fim',
        tab.includes('início') && tab.includes('fim previsto') && tab.includes('último lanç'));
  checa('tabela agrupa por local', (await p.locator('#o-predio tr.grupo').count()) >= 2,
        (await p.locator('#o-predio tr.grupo').count()) + ' grupos');
  checa('tabela diz onde foi o apontamento',
        tab.includes('onde') && tab.includes('pavimento inteiro') && tab.includes('102 a'));
  await p.screenshot({path: path.join(TELAS,'7-obra-tabela.png'), fullPage:true});
  await p.click('#o-visao button[data-visao="esquema"]');
  await p.waitForTimeout(300);
  await p.click('#o-fechar-tudo');
  await p.waitForTimeout(250);
  await p.locator('.andar').filter({hasText:'1º pavimento'}).first().locator('.andar-ln').click();
  await p.waitForTimeout(250);

  await p.locator('.andar.on .mini [data-lc]').first().click();
  await p.waitForTimeout(300);
  checa('"Lançar aqui" abre a aba Lançar no local certo',
        (await p.locator('#view-lancar').getAttribute('class')).includes('on') &&
        (await p.locator('#f-local option:checked').innerText()).includes('1º pavimento - Torre A'),
        await p.locator('#f-local option:checked').innerText());

  /* ---------- 6. producao e cadastros ---------- */
  await p.click('nav button[data-view="producao"]');
  await p.fill('#p-mes', '2026-12');
  await p.dispatchEvent('#p-mes', 'change');
  await p.waitForTimeout(400);
  checa('Producao soma o mes', (await p.locator('#p-kpis .kpi').count()) === 4);
  checa('Producao lista por colaborador', (await p.locator('#p-colab table tbody tr').count()) >= 2);
  await p.click('nav button[data-view="cadastros"]');
  await p.click('#c-abas button[data-aba="loc"]');
  await p.waitForTimeout(250);
  checa('Cadastros > Locais tem a coluna Nivel',
        (await p.locator('#cl-tab thead').innerText()).toLowerCase().includes('nível'));

  /* ---------- 7. planta: gerar os 46 apartamentos ---------- */
  const antes = await p.evaluate(() => window.__VN_DB.prod_locais.length);
  p.once('dialog', d => d.accept());
  await p.click('#cl-planta');
  await p.waitForTimeout(900);
  const locais = await p.evaluate(() => window.__VN_DB.prod_locais);
  const aptos = locais.filter(l => /^\d{3} [A-C]$/.test(String(l.nome||'').trim()));
  checa('Gerar apartamentos cadastra os 46', aptos.length === 46,
        aptos.length + ' apartamentos (antes havia ' + antes + ' locais)');
  checa('gera 701 B e 701 C uma vez cada, e 702 A',
        aptos.filter(a=>a.nome==='701 B').length === 1 &&
        !aptos.some(a=>a.nome==='702 B') && aptos.some(a=>a.nome==='702 A'));
  checa('não duplica o que já existia',
        locais.filter(l => l.nome === '101 A').length === 1);
  // 101 B foi semeado sem pai_id de proposito: ele se liga pelo nome
  checa('cada apartamento criado aponta para o seu pavimento',
        aptos.filter(a => a.pai_id == null).map(a=>a.nome).join(', ') === '101 B',
        aptos.filter(a=>a.pai_id==null).map(a=>a.nome).join(', ') || 'todos ligados');
  // roda de novo: nao pode criar nada
  p.once('dialog', d => d.accept());
  await p.click('#cl-planta');
  await p.waitForTimeout(700);
  const depois = await p.evaluate(() => window.__VN_DB.prod_locais.length);
  checa('rodar de novo não duplica', depois === locais.length,
        depois + ' vs ' + locais.length);
  await p.click('nav button[data-view="obra"]');
  await p.waitForTimeout(600);
  await p.click('#o-fechar-tudo');
  await p.waitForTimeout(200);
  const bc = p.locator('.torre').filter({hasText:'TORRE BC'}).first();
  checa('esquema montou as 8 lajes da Torre BC',
        (await bc.locator('.andar > .andar-ln').count()) === 8,
        (await bc.locator('.andar > .andar-ln .nv').allInnerTexts()).join(', '));
  await bc.locator('.andar').filter({hasText:'1º pavimento'}).first().locator('.andar-ln').click();
  await p.waitForTimeout(300);
  const pavBC = bc.locator('.andar').filter({hasText:'1º pavimento'}).first();
  checa('1º pavimento da Torre BC junta os aptos das duas torres',
        (await pavBC.locator('.uni .nv').allInnerTexts()).map(x=>x.trim()).join(', ')
          === '101 B, 102 B, 101 C, 102 C',
        (await pavBC.locator('.uni .nv').allInnerTexts()).join(', '));
  await p.screenshot({path: path.join(TELAS,'9-planta.png'), fullPage:true});

  /* ---------- 8. lancar em um apartamento, nao no andar ---------- */
  await p.click('nav button[data-view="lancar"]');
  await p.waitForTimeout(400);
  await p.selectOption('#f-servico', {label:'ALV-02 - Elevação de alvenaria'});
  // a lista de locais e remontada depois do cadastro da planta: espera ela chegar,
  // em vez de confiar num waitForTimeout (em maquina lenta nao dava tempo)
  await p.waitForFunction(() => {
    const s = document.getElementById('f-local');
    return !!s && [...s.options].some(o =>
      o.textContent.replace(/\u00a0/g, ' ').trim() === '201 B');
  }, null, {timeout: 20000});
  await p.selectOption('#f-local', {label:'201 B'});
  await p.fill('#f-data', '2026-12-03');
  await p.dispatchEvent('#f-data', 'change');
  await p.fill('#f-total', '15');
  await p.locator('#lista-colab .pk input[type=checkbox]').nth(0).check();
  await p.waitForTimeout(200);
  await p.click('#b-salvar');
  await p.waitForTimeout(900);
  const db2 = await p.evaluate(() => window.__VN_DB);
  const ap201 = db2.prod_locais.find(l => l.nome === '201 B');
  const lanc = db2.prod_apontamentos.find(a => Number(a.local_id) === Number(ap201.id));
  checa('lançamento gravado no apartamento, não no andar', !!lanc,
        lanc ? 'local_id ' + lanc.local_id : 'nao gravou');
  const at201 = lanc && db2.prod_atividades.find(a => a.id === lanc.atividade_id);
  checa('o apartamento ganhou a sua própria atividade',
        !!at201 && Number(at201.local_id) === Number(ap201.id) && /201 B/.test(at201.titulo),
        at201 ? at201.titulo : 'sem atividade');
  // e o 2º pavimento da Torre BC tem de mostrar esse lancamento, pelo apartamento
  await p.click('nav button[data-view="obra"]');
  await p.waitForTimeout(700);
  await p.click('#o-fechar-tudo');
  await p.waitForTimeout(200);
  const bc2 = p.locator('.torre').filter({hasText:'TORRE BC'}).first()
    .locator('.andar').filter({hasText:'2º pavimento'}).first();
  checa('o andar enxerga o lançamento feito no apartamento',
        (await bc2.locator('.andar-ln').innerText()).toLowerCase().includes('1/4 unidades'),
        (await bc2.locator('.andar-ln').innerText()).replace(/\n/g,' '));
  await bc2.locator('.andar-ln').click();
  await p.waitForTimeout(300);
  const u201 = bc2.locator('.uni').filter({hasText:'201 B'}).first();
  checa('o apartamento aparece com a sua atividade',
        (await u201.locator('.uni-ln').innerText()).toLowerCase().includes('1 atividade'),
        (await u201.locator('.uni-ln').innerText()).replace(/\n/g,' '));
  await p.screenshot({path: path.join(TELAS,'10-lanc-apto.png'), fullPage:true});
  await p.screenshot({path: path.join(TELAS,'5-cadastro-locais.png'), fullPage:true});

  /* ---------- 7. tela larga ---------- */
  await p.setViewportSize({width:1180, height:900});
  await p.click('nav button[data-view="obra"]');
  await p.waitForTimeout(500);
  await p.screenshot({path: path.join(TELAS,'6-obra-desktop.png'), fullPage:true});

  await p.click('nav button[data-view="atividades"]');
  await p.click('#a-visao button[data-visao="linha"]');
  await p.waitForTimeout(500);
  await p.fill('#l-de', '2026-11-01');
  await p.dispatchEvent('#l-de', 'change');
  await p.fill('#l-ate', '2026-12-31');
  await p.dispatchEvent('#l-ate', 'change');
  await p.waitForTimeout(600);
  checa('linha do tempo tambem monta na tela larga',
        (await p.locator('#l-gantt .gan-ln').count()) >= 4);
  await p.screenshot({path: path.join(TELAS,'13-linha-desktop.png'), fullPage:true});

  checa('nenhum erro de javascript', erros.length === 0, erros.slice(0,4).join(' || '));

  await b.close();
  servidor.close();
  console.log('\n' + ok.length + ' passaram, ' + falhas.length + ' falharam');
  if(falhas.length){ console.log('FALHAS:\n- ' + falhas.join('\n- ')); process.exit(1); }
})().catch(e => { console.error('ERRO NO TESTE:', e); process.exit(2); });
