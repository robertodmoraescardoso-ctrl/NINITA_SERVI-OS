/* Supabase falso para testar a interface sem banco.
   Emula as tabelas, as views e os gatilhos da migracao 006. */
(function(){
'use strict';

const T = {
  prod_perfis: [{id:'u1', nome:'Roberto', papel:'engenharia'}],
  prod_colaboradores: [
    {id:1, matricula:'1001', nome:'EVANDRO SENA DOS SANTOS', categoria:'Profissional', funcao:'Pedreiro', ativo:true},
    {id:2, matricula:'1002', nome:'JOABEL BARBOSA DE LIMA', categoria:'Profissional', funcao:'Pedreiro', ativo:true},
    {id:3, matricula:'2001', nome:'EDMAR DAS NEVES SANTOS', categoria:'Servente', funcao:'Servente de Obras', ativo:true},
    {id:4, matricula:'2002', nome:'FABIO HENRIQUE ALVES', categoria:'Servente', funcao:'Servente Geral', ativo:true}
  ],
  prod_servicos: [
    {id:1, codigo:'ALV-01', nome:'Marcação de alvenaria', material:'Bloco 1ª fiada', unidade:'m', meta_dia:40, ativo:true},
    {id:2, codigo:'ALV-02', nome:'Elevação de alvenaria', material:'Bloco + argamassa', unidade:'m²', meta_dia:12, ativo:true},
    {id:3, codigo:'REV-01', nome:'Chapisco', material:'Argamassa', unidade:'m²', meta_dia:50, ativo:true}
  ],
  prod_precos: [
    {servico_id:1, categoria:'Profissional', valor:7.5}, {servico_id:1, categoria:'Servente', valor:3},
    {servico_id:2, categoria:'Profissional', valor:14}, {servico_id:2, categoria:'Servente', valor:6},
    {servico_id:3, categoria:'Profissional', valor:5},  {servico_id:3, categoria:'Servente', valor:2}
  ],
  prod_locais: [
    {id:1, nome:'Térreo - Torre A', torre:'A', pavimento:'Térreo', nivel:0, ordem:10, ativo:true, tipo:'pavimento', pai_id:null},
    {id:2, nome:'1º pavimento - Torre A', torre:'A', pavimento:'1º', nivel:1, ordem:20, ativo:true, tipo:'pavimento', pai_id:null},
    {id:3, nome:'2º pavimento - Torre A', torre:'A', pavimento:'2º', nivel:2, ordem:30, ativo:true, tipo:'pavimento', pai_id:null},
    {id:4, nome:'Térreo - Torre BC', torre:'BC', pavimento:'Térreo', nivel:0, ordem:11, ativo:true, tipo:'pavimento', pai_id:null},
    {id:5, nome:'1º pavimento - Torre BC', torre:'BC', pavimento:'1º', nivel:1, ordem:21, ativo:true, tipo:'pavimento', pai_id:null},
    {id:6, nome:'Periferia', torre:null, pavimento:null, nivel:null, ordem:80, ativo:true, tipo:'area', pai_id:null},
    // cadastro pela metade de proposito: torre e nivel so existem no nome
    {id:7, nome:'3º pavimento - Torre A', torre:null, pavimento:null, nivel:null, ordem:40, ativo:true, tipo:'pavimento', pai_id:null},
    // apartamentos (migracao 008): penduram no pavimento pelo pai_id
    {id:8,  nome:'101 A', torre:'A', pavimento:'1º', nivel:1, ordem:1011, ativo:true, tipo:'unidade', pai_id:2},
    {id:9,  nome:'102 A', torre:'A', pavimento:'1º', nivel:1, ordem:1012, ativo:true, tipo:'unidade', pai_id:2},
    {id:10, nome:'101 B', torre:null, pavimento:null, nivel:null, ordem:1013, ativo:true, tipo:null, pai_id:null},
    {id:11, nome:'101 C', torre:'C', pavimento:'1º', nivel:1, ordem:1015, ativo:true, tipo:'unidade', pai_id:5}
  ],
  prod_atividades: [
    {id:1, titulo:'Elevação de alvenaria - 1º pavimento - Torre A', servico_id:2, local_id:2,
     responsavel:'Roberto', data_inicio:'2026-11-24', data_fim_prevista:'2026-12-12', data_fim_real:null,
     status:'Em andamento', quantidade_prevista:300, observacao:null, origem:'manual'},
    {id:2, titulo:'Chapisco - Térreo - Torre A', servico_id:3, local_id:1,
     responsavel:null, data_inicio:'2026-11-18', data_fim_prevista:'2026-11-28', data_fim_real:'2026-11-27',
     status:'Concluída', quantidade_prevista:200, observacao:null, origem:'manual'},
    {id:3, titulo:'Marcação de alvenaria - 2º pavimento - Torre A', servico_id:1, local_id:3,
     responsavel:null, data_inicio:null, data_fim_prevista:'2026-12-20', data_fim_real:null,
     status:'Paralisada', quantidade_prevista:null, observacao:'Aguardando liberação da laje', origem:'manual'},
    {id:4, titulo:'Mestras - 3º pavimento - Torre A', servico_id:1, local_id:7,
     responsavel:null, data_inicio:'2026-12-01', data_fim_prevista:null, data_fim_real:null,
     status:'Em andamento', quantidade_prevista:null, observacao:null, origem:'manual'},
    // mesmo servico da atividade 1, mas apontado dentro do apartamento 102 A:
    // o 1º pavimento da Torre A tem de somar os dois
    {id:5, titulo:'Elevação de alvenaria - 102 A', servico_id:2, local_id:9,
     responsavel:null, data_inicio:'2026-12-01', data_fim_prevista:'2026-12-15', data_fim_real:null,
     status:'Em andamento', quantidade_prevista:100, observacao:null, origem:'manual'}
  ],
  prod_apontamentos: [
    {id:1, data:'2026-11-24', servico_id:2, local_id:2, modo:'equipe', quantidade_total:24,
     observacao:null, atividade_id:1, uid_local:'a1'},
    {id:2, data:'2026-11-25', servico_id:2, local_id:2, modo:'equipe', quantidade_total:30,
     observacao:'Chuva pela manhã', atividade_id:1, uid_local:'a2'},
    {id:3, data:'2026-11-26', servico_id:3, local_id:1, modo:'equipe', quantidade_total:95,
     observacao:null, atividade_id:2, uid_local:'a3'},
    {id:4, data:'2026-11-27', servico_id:1, local_id:7, modo:'equipe', quantidade_total:18,
     observacao:null, atividade_id:4, uid_local:'a4'},
    {id:5, data:'2026-12-01', servico_id:2, local_id:9, modo:'equipe', quantidade_total:40,
     observacao:null, atividade_id:5, uid_local:'a5'}
  ],
  prod_apontamento_itens: [
    {id:1, apontamento_id:1, colaborador_id:1, quantidade:12, horas:8},
    {id:2, apontamento_id:1, colaborador_id:2, quantidade:12, horas:8},
    {id:3, apontamento_id:2, colaborador_id:1, quantidade:15, horas:8},
    {id:4, apontamento_id:2, colaborador_id:2, quantidade:15, horas:8},
    {id:5, apontamento_id:3, colaborador_id:1, quantidade:50, horas:8},
    {id:6, apontamento_id:3, colaborador_id:3, quantidade:45, horas:8},
    {id:7, apontamento_id:4, colaborador_id:2, quantidade:18, horas:8},
    {id:8, apontamento_id:5, colaborador_id:1, quantidade:40, horas:8}
  ],
  prod_programacao: [
    {id:1, data:'2026-11-24', servico_id:2, local_id:2, colaborador_ids:[1,2], meta_quantidade:24,
     horas_previstas:8, observacao:null, origem:'manual'},
    {id:2, data:'2026-11-25', servico_id:2, local_id:2, colaborador_ids:[1,2], meta_quantidade:36,
     horas_previstas:8, observacao:null, origem:'manual'},
    {id:3, data:'2026-11-26', servico_id:3, local_id:1, colaborador_ids:[1,3], meta_quantidade:null,
     horas_previstas:8, observacao:'Dia lançado sem programação prévia.', origem:'lancamento'}
  ]
};
const seq = {};
const novoId = t => { seq[t] = (seq[t] || Math.max(0, ...T[t].map(r=>Number(r.id)||0))) + 1; return seq[t]; };
const byId = (t,id) => T[t].find(r=>String(r.id)===String(id));
const num = v => v==null ? 0 : Number(v);

/* ---------- gatilhos da migracao 006 ---------- */
function atividadeDoLancamento(servico_id, local_id, data){
  let a = T.prod_atividades.find(x => x.servico_id===servico_id
            && num(x.local_id)===num(local_id) && x.status!=='Concluída'
            && x.origem==='manual')
       || T.prod_atividades.find(x => x.servico_id===servico_id
            && num(x.local_id)===num(local_id) && x.status!=='Concluída')
       || T.prod_atividades.find(x => x.servico_id===servico_id
            && num(x.local_id)===num(local_id) && x.origem==='lancamento');
  if(a){
    if(!a.data_inicio || data < a.data_inicio) a.data_inicio = data;
    if(a.status==='Não iniciada') a.status = 'Em andamento';
    return a.id;
  }
  const s = byId('prod_servicos', servico_id), l = byId('prod_locais', local_id);
  const nova = {id: novoId('prod_atividades'),
    titulo: (s?s.nome:'Atividade') + (l?' - '+l.nome:''),
    servico_id, local_id: local_id==null?null:Number(local_id), responsavel:null,
    data_inicio: data, data_fim_prevista:null, data_fim_real:null, status:'Em andamento',
    quantidade_prevista:null, origem:'lancamento',
    observacao:'Atividade aberta pelo primeiro lançamento de produção.'};
  T.prod_atividades.push(nova);
  return nova.id;
}
function garanteProgramacao(ap){
  const achou = T.prod_programacao.some(p => p.data===ap.data && p.servico_id===ap.servico_id
    && num(p.local_id)===num(ap.local_id));
  if(achou) return;
  T.prod_programacao.push({id: novoId('prod_programacao'), data: ap.data, servico_id: ap.servico_id,
    local_id: ap.local_id, colaborador_ids:[], meta_quantidade:null, horas_previstas:8,
    origem:'lancamento', observacao:'Dia lançado sem programação prévia.'});
}
function equipeDaProgramacao(apId){
  const ap = byId('prod_apontamentos', apId); if(!ap) return;
  const ids = [...new Set(T.prod_apontamento_itens
    .filter(i => { const a = byId('prod_apontamentos', i.apontamento_id);
      return a && a.data===ap.data && a.servico_id===ap.servico_id && num(a.local_id)===num(ap.local_id); })
    .map(i=>i.colaborador_id))];
  T.prod_programacao.forEach(p=>{
    if(p.origem==='lancamento' && p.data===ap.data && p.servico_id===ap.servico_id
       && num(p.local_id)===num(ap.local_id)) p.colaborador_ids = ids;
  });
}

/* ---------- views ---------- */
function vwProducao(){
  return T.prod_apontamento_itens.map(i=>{
    const a = byId('prod_apontamentos', i.apontamento_id); if(!a) return null;
    const s = byId('prod_servicos', a.servico_id), c = byId('prod_colaboradores', i.colaborador_id);
    const l = a.local_id==null ? null : byId('prod_locais', a.local_id);
    if(!s || !c) return null;
    return {item_id:i.id, apontamento_id:a.id, data:a.data, mes:a.data.slice(0,7),
      servico_id:s.id, servico_codigo:s.codigo, servico:s.nome, material:s.material,
      unidade:s.unidade, meta_dia:s.meta_dia, local:l?l.nome:null, modo:a.modo,
      observacao:a.observacao, colaborador_id:c.id, matricula:c.matricula, colaborador:c.nome,
      categoria:c.categoria, funcao:c.funcao, equipe:c.equipe, quantidade:i.quantidade, horas:i.horas,
      produtividade: i.horas>0 ? i.quantidade/i.horas : null,
      atividade_id:a.atividade_id ?? null, local_id:a.local_id ?? null,
      torre:l?l.torre:null, pavimento:l?l.pavimento:null, nivel:l?l.nivel:null};
  }).filter(Boolean);
}
function vwValores(){
  return vwProducao().map(p=>{
    const pr = T.prod_precos.find(x=>x.servico_id===p.servico_id && x.categoria===p.categoria);
    return {...p, preco_unitario: pr?pr.valor:null,
      valor: pr ? Math.round(p.quantidade*pr.valor*100)/100 : null};
  });
}
function vwProgramado(){
  return T.prod_programacao.map(p=>{
    const s = byId('prod_servicos', p.servico_id);
    const l = p.local_id==null ? null : byId('prod_locais', p.local_id);
    const itens = T.prod_apontamento_itens.filter(i=>{
      const a = byId('prod_apontamentos', i.apontamento_id);
      return a && a.data===p.data && a.servico_id===p.servico_id
        && (p.local_id==null || num(a.local_id)===num(p.local_id));
    });
    const realizado = itens.length ? itens.reduce((x,y)=>x+num(y.quantidade),0) : null;
    const hh = itens.length ? itens.reduce((x,y)=>x+num(y.horas),0) : null;
    const at = T.prod_atividades.filter(t=>t.servico_id===p.servico_id && num(t.local_id)===num(p.local_id))
      .sort((a,b)=> (a.status==='Concluída') - (b.status==='Concluída')
                 || (b.origem==='manual') - (a.origem==='manual') || a.id-b.id)[0];
    return {programacao_id:p.id, data:p.data, mes:p.data.slice(0,7), servico_id:p.servico_id,
      servico_codigo:s?s.codigo:'', servico:s?s.nome:'', unidade:s?s.unidade:'',
      local:l?l.nome:null, meta_quantidade:p.meta_quantidade, horas_previstas:p.horas_previstas,
      efetivo_previsto:(p.colaborador_ids||[]).length, colaborador_ids:p.colaborador_ids,
      observacao:p.observacao, realizado, hh_realizado:hh,
      efetivo_real:new Set(itens.map(i=>i.colaborador_id)).size,
      atingimento: (num(p.meta_quantidade)>0 && realizado!=null) ? realizado/p.meta_quantidade : null,
      origem:p.origem, local_id:p.local_id,
      lancamentos:new Set(itens.map(i=>i.apontamento_id)).size,
      atividade_id:at?at.id:null, atividade:at?at.titulo:null, atividade_status:at?at.status:null};
  });
}
function vwAtividades(){
  return T.prod_atividades.map(a=>{
    const s = a.servico_id==null?null:byId('prod_servicos', a.servico_id);
    const l = a.local_id==null?null:byId('prod_locais', a.local_id);
    const aps = T.prod_apontamentos.filter(x=>String(x.atividade_id)===String(a.id));
    const itens = T.prod_apontamento_itens.filter(i=>aps.some(x=>x.id===i.apontamento_id));
    const q = itens.reduce((x,y)=>x+num(y.quantidade),0);
    const h = itens.reduce((x,y)=>x+num(y.horas),0);
    const datas = aps.map(x=>x.data).sort();
    return {...a, servico_codigo:s?s.codigo:null, servico:s?s.nome:null, unidade:s?s.unidade:null,
      meta_dia:s?s.meta_dia:null, local:l?l.nome:null, torre:l?l.torre:null,
      pavimento:l?l.pavimento:null, nivel:l?l.nivel:null, local_ordem:l?l.ordem:null,
      local_pai_id:l?(l.pai_id??null):null, local_tipo:l?(l.tipo??null):null,
      lancamentos:aps.length, dias_lancados:new Set(datas).size,
      primeiro_lancamento:datas[0]||null, ultimo_lancamento:datas[datas.length-1]||null,
      qtd_realizada: itens.length?q:null, hh_realizado: itens.length?h:null,
      pessoas:new Set(itens.map(i=>i.colaborador_id)).size,
      avanco: (num(a.quantidade_prevista)>0 && itens.length) ? q/a.quantidade_prevista : null,
      rup: q>0 ? h/q : null};
  });
}
const VIEWS = {vw_prod_producao:vwProducao, vw_prod_valores:vwValores,
               vw_prod_programado:vwProgramado, vw_prod_atividades:vwAtividades};

/* ---------- builder ---------- */
function linhas(tabela){
  if(VIEWS[tabela]) return VIEWS[tabela]().map(r=>({...r}));
  if(!T[tabela]) throw {code:'42P01', message:`relation "public.${tabela}" does not exist`};
  return T[tabela].map(r=>({...r}));
}
class Q {
  constructor(tabela){ this.t = tabela; this.f = []; this.ord = []; this.acao = 'select'; }
  select(){ return this; }
  eq(c,v){ this.f.push(r=>String(r[c])===String(v)); return this; }
  gte(c,v){ this.f.push(r=>String(r[c])>=String(v)); return this; }
  lte(c,v){ this.f.push(r=>String(r[c])<=String(v)); return this; }
  order(c,o){ this.ord.push({c, asc:!o || o.ascending!==false}); return this; }
  limit(n){ this.lim = n; return this; }
  maybeSingle(){ this.um = 'maybe'; return this; }
  single(){ this.um = 'single'; return this; }
  insert(reg){ this.acao='insert'; this.reg=reg; return this; }
  update(reg){ this.acao='update'; this.reg=reg; return this; }
  upsert(reg,o){ this.acao='upsert'; this.reg=reg; this.conf=o; return this; }
  delete(){ this.acao='delete'; return this; }
  rodar(){
    try { return this._rodar(); }
    catch(e){ return {data:null, error:{message:e.message||String(e), code:e.code}}; }
  }
  _rodar(){
    if(this.acao==='insert' || this.acao==='upsert'){
      const regs = Array.isArray(this.reg) ? this.reg : [this.reg];
      const out = [];
      for(const r of regs){
        if(this.acao==='upsert'){
          const ja = T[this.t].find(x => x.apontamento_id===r.apontamento_id
            && x.colaborador_id===r.colaborador_id);
          if(ja){ Object.assign(ja, r); out.push(ja); continue; }
        }
        if(this.t==='prod_apontamentos'){
          if(r.uid_local && T[this.t].some(x=>x.uid_local===r.uid_local))
            throw {code:'23505', message:'duplicate key value violates unique constraint'};
          const nova = {...r, id: novoId(this.t)};
          nova.atividade_id = nova.atividade_id
            ?? atividadeDoLancamento(nova.servico_id, nova.local_id, nova.data);
          T[this.t].push(nova); garanteProgramacao(nova); out.push(nova);
          continue;
        }
        if(this.t==='prod_programacao'){
          const bate = T[this.t].some(x=>x.data===r.data && x.servico_id===r.servico_id
            && num(x.local_id)===num(r.local_id));
          if(bate) throw {code:'23505', message:'duplicate key value violates unique constraint'};
        }
        const nova = {...r, id: novoId(this.t)};
        T[this.t].push(nova); out.push(nova);
        if(this.t==='prod_apontamento_itens') equipeDaProgramacao(nova.apontamento_id);
      }
      return this.resposta(out);
    }
    if(this.acao==='update'){
      const alvo = T[this.t].filter(r=>this.f.every(fn=>fn(r)));
      alvo.forEach(r=>Object.assign(r, this.reg));
      return this.resposta(alvo);
    }
    if(this.acao==='delete'){
      const fica = [], vai = [];
      T[this.t].forEach(r => (this.f.every(fn=>fn(r)) ? vai : fica).push(r));
      T[this.t] = fica;
      if(this.t==='prod_apontamentos')
        T.prod_apontamento_itens = T.prod_apontamento_itens
          .filter(i=>!vai.some(a=>a.id===i.apontamento_id));
      return this.resposta(vai);
    }
    let rows = linhas(this.t).filter(r=>this.f.every(fn=>fn(r)));
    this.ord.slice().reverse().forEach(o=>{
      rows.sort((a,b)=>{
        const x=a[o.c], y=b[o.c];
        if(x==null && y==null) return 0;
        if(x==null) return 1;
        if(y==null) return -1;
        return (x<y?-1:x>y?1:0) * (o.asc?1:-1);
      });
    });
    if(this.lim) rows = rows.slice(0, this.lim);
    return this.resposta(rows);
  }
  resposta(rows){
    if(this.um==='single') return rows.length===1
      ? {data:{...rows[0]}, error:null}
      : {data:null, error:{message:'linhas: '+rows.length, code:'PGRST116'}};
    if(this.um==='maybe') return {data: rows[0] ? {...rows[0]} : null, error:null};
    return {data: rows, error:null};
  }
  then(ok, falha){ return Promise.resolve(this.rodar()).then(ok, falha); }
}

window.__VN_DB = T;                                  // o teste inspeciona o banco por aqui
window.supabase = {
  createClient(){
    return {
      from: t => new Q(t),
      auth: {
        getSession: async () => ({data:{session:{user:{id:'u1'}}}}),
        getUser:    async () => ({data:{user:{id:'u1'}}}),
        signInWithPassword: async () => ({error:null}),
        signUp: async () => ({error:null}),
        signOut: async () => ({error:null})
      }
    };
  }
};
})();
