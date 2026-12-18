(function(){
if (window.__sedExtratorHistoricoAtivo) return;

var API = (typeof browser !== 'undefined') ? browser : chrome;
var SEL_ID = 'ddlEscolaPesquisar';
var processando = false, deveParar = false, painel = null;

function sleep(ms) { return new Promise(function(r){ setTimeout(r,ms); }); }
function sanitiza(n){ return n.replace(/[\\/:*?"<>|]/g,'_').replace(/\s+/g,' ').trim(); }
function temSelect(){ return !!document.getElementById(SEL_ID); }

function selecionarEscola(v){
  var sel=document.getElementById(SEL_ID); if(!sel) throw new Error('select nao existe');
  sel.value=v;
  sel.dispatchEvent(new Event('change',{bubbles:true}));
  sel.dispatchEvent(new Event('input',{bubbles:true}));
}

// Nome da escola selecionada no dropdown (ou "sem_escola" se nao houver dropdown).
function nomeEscolaSelecionada(){
  var sel=document.getElementById(SEL_ID);
  if(!sel){
    // Procura qualquer <select> cujo id/nome contenha "escola".
    var sels=Array.prototype.slice.call(document.querySelectorAll('select'));
    for(var i=0;i<sels.length;i++){
      var idn=((sels[i].id||'')+' '+(sels[i].name||'')).toLowerCase();
      if(idn.indexOf('escola')>=0){ sel=sels[i]; break; }
    }
  }
  if(sel){
    var op=sel.options && sel.selectedIndex>=0 ? sel.options[sel.selectedIndex] : null;
    if(op && op.text && op.text.trim()) return op.text.trim();
    if(sel.value && sel.value.trim()) return sel.value.trim();
  }
  return 'sem_escola';
}

function textoDe(el){
  return ((el.innerText||el.value||el.textContent||el.getAttribute('aria-label')||el.getAttribute('title')||'').trim()).toLowerCase();
}

// Coleta elementos incluindo shadow DOM (alguns componentes usam shadow root).
function todosElementos(root){
  root = root || document;
  var resultado = [];
  var els = Array.prototype.slice.call(root.querySelectorAll('*'));
  els.forEach(function(el){
    resultado.push(el);
    if(el.shadowRoot){
      resultado = resultado.concat(todosElementos(el.shadowRoot));
    }
  });
  return resultado;
}

// "CSV" + "sem formatação" em qualquer ordem/variante.
function ehOpcaoCsv(txt){
  if(txt.indexOf('csv')<0) return false;
  return txt.indexOf('sem formata')>=0 || txt.indexOf('sem format')>=0 ||
         txt.indexOf('bruto')>=0 || txt.indexOf('raw')>=0 || txt.indexOf('plano')>=0;
}

var ultimoModalEl = null; // elemento clicado na opcao CSV (referencia para achar o modal)

// Clica na opcao "Arquivo CSV sem formatação" do modal do Excel, se ele aparecer.
async function confirmarModalCsv(maxMs){
  var inicio=Date.now();
  while(Date.now()-inicio < (maxMs||6000)){
    var candidatos=todosElementos(document).filter(function(el){
      var tag=(el.tagName||'').toLowerCase();
      return tag==='button'||tag==='a'||tag==='input'||tag==='label'||tag==='span'||tag==='li'||tag==='td'||tag==='div';
    });
    for(var i=0;i<candidatos.length;i++){
      var el=candidatos[i];
      var txt=textoDe(el);
      if(ehOpcaoCsv(txt)){
        try{ ultimoModalEl=el; cliqueRobusto(el); await sleep(500); return true; }catch(e){}
      }
    }
    await sleep(250);
  }
  return false;
}

// Após escolher a opcao CSV, clica no botao de confirmacao do modal (se existir).
async function clicarConfirmacaoModal(maxMs){
  var termos=['ok','confirmar','exportar','baixar','gerar','continuar','sim'];
  var inicio=Date.now();
  while(Date.now()-inicio < (maxMs||4000)){
    // Escopo: dialogs presentes OU o container do elemento clicado (evita clicar na tabela).
    var escopos=Array.prototype.slice.call(document.querySelectorAll('[role="dialog"],.modal,.modal-dialog,.swal-modal,.ui-dialog'));
    if(!escopos.length && ultimoModalEl){
      var pai=ultimoModalEl.parentElement;
      for(var n=0;n<6 && pai && pai!==document.body;n++){ escopos.push(pai); pai=pai.parentElement; }
    }
    for(var s=0;s<escopos.length;s++){
      var botoes=Array.prototype.slice.call(escopos[s].querySelectorAll('button,input[type=button],input[type=submit],a'));
      for(var i=0;i<botoes.length;i++){
        var b=botoes[i];
        // Nunca clica nos botoes da propria tabela de professores.
        var txt=textoDe(b);
        if(txt.indexOf('pdf')>=0) continue;
        if(termos.some(function(t){return txt===t || txt.indexOf(t)>=0;})){
          try{ cliqueRobusto(b); await sleep(500); return true; }catch(e){}
        }
      }
    }
    await sleep(250);
  }
  return false;
}

// Procura um botao/link cujos textos contenham qualquer um dos termos informados.
function clicarPorQualquer(textos, campo){
  textos = Array.isArray(textos) ? textos : [textos];
  var els = Array.prototype.slice.call(document.querySelectorAll('button,a.btn,input[type=button],input[type=submit],a'));
  for (var t=0; t<textos.length; t++){
    var txt = textos[t].toLowerCase();
    for (var i=0; i<els.length; i++){
      var b = els[i];
      var label = ((b.innerText||b.value||b.textContent||'').trim().toLowerCase());
      if (label.indexOf(txt) >= 0){
        b.click();
        return { ok:true, usado:textos[t], elemento:b };
      }
    }
  }
  var lista = textos.join(', ');
  if (campo) throw new Error('botao "'+campo+'" nao achado (procurado: '+lista+')');
  throw new Error('botao nao achado (procurado: '+lista+')');
}

// Aguarda (polling) ate o botao de geracao aparecer no DOM, com timeout.
function esperarEBotaoGerar(ext, maxMs){
  var termos = ext==='pdf' ? ['gerar pdf','gerar relatorio pdf','exportar pdf','baixar pdf']
                           : ['gerar excel','gerar relatorio excel','exportar excel','baixar excel','exportar xlsx'];
  return new Promise(function(resolve, reject){
    var inicio = Date.now();
    function tentar(){
      try {
        var r = clicarPorQualquer(termos, 'Gerar '+ext.toUpperCase());
        resolve(r);
      } catch (e){
        if (Date.now() - inicio >= maxMs){
          reject(new Error('timeout esperando botao Gerar '+ext.toUpperCase()+': '+e.message));
        } else {
          setTimeout(tentar, 500);
        }
      }
    }
    tentar();
  });
}

/* ------------------------------------------------------------------ */
/* Detecao da tabela de professores (pagina de resultado da pesquisa) */
/* ------------------------------------------------------------------ */
function temTabelaProfessores(){
  // So considera tabela de professores se houver botoes EXCEL/PDF nas linhas.
  // (o cabecalho aparece mesmo com a tabela vazia, entao nao basta olhar th/td)
  return botoesExportarPorLinha().length > 0;
}

// Extrai o nome do professor da linha (tr) que contem o botao.
// Usa o indice da coluna "Nome" no cabecalho da tabela para nao pegar "Ano Letivo".
function nomeDaLinha(botao){
  var tr = botao;
  for(var k=0; k<12 && tr; k++){
    if(tr.tagName && tr.tagName.toLowerCase()==='tr') break;
    tr = tr.parentElement;
  }
  if(!tr || !tr.tagName || tr.tagName.toLowerCase()!=='tr') return 'professor';

  var indiceNome = -1;
  var tabela = tr.closest ? tr.closest('table') : null;
  if(tabela){
    var ths = Array.prototype.slice.call(tabela.querySelectorAll('thead th'));
    if(!ths.length){
      var primeira = tabela.querySelector('tr');
      if(primeira) ths = Array.prototype.slice.call(primeira.querySelectorAll('th,td'));
    }
    for(var i=0;i<ths.length;i++){
      if((ths[i].textContent||'').trim().toLowerCase().indexOf('nome')>=0){ indiceNome=i; break; }
    }
  }

  var celulas = Array.prototype.slice.call(tr.querySelectorAll('td'));
  if(indiceNome>=0 && celulas[indiceNome]){
    var nomeCol = (celulas[indiceNome].textContent||'').trim();
    if(nomeCol) return nomeCol;
  }

  // Fallback: primeira celula com texto que nao seja ano, botao ou data.
  for(var c=0;c<celulas.length;c++){
    var txt=(celulas[c].textContent||'').trim();
    if(!txt) continue;
    if(/^\d{4}$/.test(txt)) continue;
    var low=txt.toLowerCase();
    if(low==='visualizar'||low==='pdf'||low==='excel'||low.indexOf('exportar')>=0) continue;
    return txt;
  }
  return 'professor';
}

// Dispara um clique com eventos completos de mouse (alguns frameworks exigem).
function cliqueRobusto(el){
  if(!el) return;
  var tipos=['pointerdown','mousedown','pointerup','mouseup','click'];
  tipos.forEach(function(tipo){
    try{
      var ev;
      if(tipo.indexOf('pointer')===0 && typeof PointerEvent!=='undefined'){
        ev=new PointerEvent(tipo,{bubbles:true,cancelable:true,view:window});
      } else {
        ev=new MouseEvent(tipo,{bubbles:true,cancelable:true,view:window});
      }
      el.dispatchEvent(ev);
    }catch(e){}
  });
  try{ el.click(); }catch(e){}
}

// Coleta os botoes "Exportar Excel" da tabela de professores.
function botoesExportarPorLinha(){
  var botoes = [];
  var els = Array.prototype.slice.call(document.querySelectorAll('button,input[type=button],a'));
  els.forEach(function(b){
    var t = (b.innerText||b.value||b.textContent||'').trim().toLowerCase();
    if(t === 'excel' || t.indexOf('exportar excel')>=0){
      botoes.push(b);
    }
  });
  return botoes;
}

function esperarDownload(escola, professor, ext){
  return new Promise(function(resolve){
    var done=false;
    function fin(r){ if(!done){done=true;resolve(r);} }
    API.runtime.sendMessage({acao:'startCapture',escola:escola,professor:professor,ext:ext}, function(resp){
      if(API.runtime.lastError) return fin({ok:false,erro:API.runtime.lastError.message});
      fin(resp||{ok:false,erro:'sem resposta'});
    });
    setTimeout(function(){ if(!done) fin({ok:false,erro:'timeout 60s'}); }, 60000);
  });
}

function arrayBufferToBase64(buffer){
  var bytes = new Uint8Array(buffer);
  var binary = '';
  var chunk = 0x8000;
  for (var i=0; i<bytes.length; i+=chunk){
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i+chunk));
  }
  return btoa(binary);
}

// Le os campos ocultos da linha do professor (mesmos usados pela funcao do site).
function dadosDaLinha(btn){
  var td = btn.parentElement;
  function val(sel){ var el = td ? td.querySelector(sel) : null; return el ? (el.value||'') : ''; }
  return {
    cdDiretoria: val('.selCdDiretoria'),
    cdEscola: val('.selCdEscola'),
    cpf: val('.selNumeroCpf'),
    nome: val('.selNome'),
    outrasEscolas: 'true',
    anoLetivo: val('.selAnoLetivo'),
    exportaExcel: '1',
    professor: document.title === 'Histórico de Associações Professor' ? 'true' : 'false',
    flAtribuicaoCongelada: btn.getAttribute('data-atribuicao_congelada') || '',
    qtdAtribuicoes: btn.getAttribute('data-qtde_atribuicoes') || ''
  };
}

// Baixa o historico de um professor direto do endpoint do site (POST exportaExcel=1).
async function baixarHistoricoLinha(btn, escola, ext){
  var dados = dadosDaLinha(btn);
  if(!dados.nome) return {ok:false, erro:'nome do professor nao encontrado na linha'};
  if(!dados.cpf) return {ok:false, erro:'cpf nao encontrado na linha'};

  var resp = await fetch('/SedCargaHoraria/HistoricoAtribuicao/RelatorioHistoricoAtribuicoes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: new URLSearchParams(dados).toString(),
    credentials: 'include'
  });

  var ct = (resp.headers.get('content-type')||'').toLowerCase();
  var cd = (resp.headers.get('content-disposition')||'').toLowerCase();
  var buf = await resp.arrayBuffer();
  log('HTTP '+resp.status+' | '+(ct||'sem content-type')+' | '+buf.byteLength+' bytes', resp.ok?'ok':'er');
  if(!resp.ok) return {ok:false, erro:'HTTP '+resp.status};
  if(!buf.byteLength) return {ok:false, erro:'resposta vazia (sem dados para esta selecao?)'};

  var extFinal = ext;
  if(cd.indexOf('.csv')>=0 || ct.indexOf('csv')>=0) extFinal='csv';
  else if(cd.indexOf('.xlsx')>=0 || ct.indexOf('spreadsheetml')>=0) extFinal='xlsx';
  else if(cd.indexOf('.xls')>=0 || ct.indexOf('ms-excel')>=0) extFinal='xls';
  else if(cd.indexOf('.pdf')>=0 || ct.indexOf('pdf')>=0) extFinal='pdf';
  else if(ct.indexOf('html')>=0) extFinal='xls'; // tabela HTML abre no Excel

  var b64 = arrayBufferToBase64(buf);
  var r = await new Promise(function(resolve){
    API.runtime.sendMessage({acao:'salvarArquivo', escola:escola, professor:dados.nome, ext:extFinal, base64:b64, mime:ct||'application/octet-stream'}, function(resp2){
      if(API.runtime.lastError) return resolve({ok:false, erro:API.runtime.lastError.message});
      resolve(resp2||{ok:false, erro:'sem resposta do background'});
    });
  });
  return r;
}

// Fallback: se o site gerou um link blob: (download cliente-side), clica nele.
function tentarDownloadBlob(){
  return new Promise(function(resolve){
    var achado = false;
    var links = Array.prototype.slice.call(document.querySelectorAll('a[href]'));
    for (var i=0; i<links.length; i++){
      var href = links[i].getAttribute('href')||'';
      if (href.indexOf('blob:')===0){
        links[i].click();
        achado = true;
        break;
      }
    }
    resolve(achado);
  });
}

function criarPainel(){
  if(painel) return painel;
  painel=document.createElement('div');
  painel.style.cssText='position:fixed;top:80px;right:20px;width:340px;background:#fff;border:3px solid #2563eb;border-radius:8px;box-shadow:0 8px 32px rgba(0,0,0,.3);z-index:2147483647;font-family:Arial;font-size:13px;padding:14px;color:#000;';
  painel.innerHTML='<b style="color:#1e3a8a;font-size:15px;">SED - Marilia (robusto)</b><div id="sedlog" style="height:160px;overflow-y:auto;background:#f3f4f6;border:1px solid #d1d5db;border-radius:4px;padding:6px;margin-top:8px;font-family:Consolas,monospace;font-size:11px;"></div>';
  document.body.appendChild(painel);
  return painel;
}
function log(msg,cl){
  console.log('[SED]',msg);
  if(painel){ var d=painel.querySelector('#sedlog'); var it=document.createElement('div');
    it.style.color=cl==='ok'?'#059669':cl==='er'?'#dc2626':'#374151'; it.textContent=msg;
    d.appendChild(it); d.scrollTop=d.scrollHeight; }
  API.runtime.sendMessage({tipo:'progresso',msg:msg,classe:cl}).catch(function(){});
}

/* ------------------------------------------------------------------ */
/* Fluxo A: tabela de professores (baixa Excel individual de cada um) */
/* ------------------------------------------------------------------ */
async function processarTabelaProfessores(ext, escolaForcada){
  // Reconsulta a tabela a cada iteracao: o site pode rerenderizar e trocar os nos.
  var total = botoesExportarPorLinha().length;
  if(!total){ log('Nenhum botao Exportar Excel encontrado na tabela.','er'); return {ok:0,fa:0}; }
  var escola = escolaForcada || nomeEscolaSelecionada();
  log('Tabela detectada: '+total+' professor(es) para baixar | Escola: '+escola,'ok');
  var ok=0,fa=0;
  for(var i=0;i<total;i++){
    if(deveParar){ log('Parado pelo usuario.','er'); break; }

    var botoes = botoesExportarPorLinha();
    if(i>=botoes.length){ log('Tabela mudou; nada para clicar na posicao '+(i+1)+'.','er'); fa++; continue; }
    var btn = botoes[i];
    var nome = nomeDaLinha(btn);
    log('('+ (i+1) +'/'+total+') '+nome+' ['+escola+']');
    try{
      if(ext!=='pdf'){
        // Download direto: POST exportaExcel=1 no mesmo endpoint da funcao do site.
        var rd = await baixarHistoricoLinha(btn, escola, ext);
        if(rd&&rd.ok){ ok++; log('OK '+rd.arquivo,'ok'); }
        else { fa++; log('Falha no download direto: '+(rd&&rd.erro),'er'); }
      } else {
        // PDF: mantem o fluxo por clique + captura de download.
        var downloadPromise = esperarDownload(escola,nome,ext);
        cliqueRobusto(btn); await sleep(700);
        var rd2 = await downloadPromise;
        if(rd2&&rd2.ok){ ok++; log('OK '+rd2.arquivo,'ok'); }
        else { fa++; log('Falha PDF: '+(rd2&&rd2.erro),'er'); }
      }
    }catch(e){ fa++; log('Erro '+nome+': '+e.message,'er'); }
    await sleep(400);
  }
  return {ok:ok,fa:fa};
}

/* ------------------------------------------------------------------ */
/* Fluxo B: dropdown de escola -> busca tabela -> baixa cada professor */
/* ------------------------------------------------------------------ */
function assinaturaTabela(){
  return botoesExportarPorLinha().map(function(b){ return nomeDaLinha(b); }).join('|');
}

function esperarMudancaTabela(antes, maxMs){
  return new Promise(function(resolve){
    var inicio=Date.now();
    function tentar(){
      var b=botoesExportarPorLinha();
      var atual=b.map(function(x){ return nomeDaLinha(x); }).join('|');
      if(b.length && atual !== antes){ resolve(b); return; }
      if(Date.now()-inicio>=maxMs){ resolve(b); return; }
      setTimeout(tentar, 500);
    }
    tentar();
  });
}

async function processarPorEscola(formato, ano){
  if(!temSelect()){ return {ok:0,fa:0}; }
  var ext=formato==='pdf'?'pdf':'xlsx';
  var sel=document.getElementById(SEL_ID);
  var opcoes=Array.prototype.slice.call(sel.options).filter(function(o){return o.value&&o.value!=='';});
  log('Iniciando '+opcoes.length+' escola(s) | '+ext.toUpperCase()+' | '+ano,'ok');
  var ok=0,fa=0;
  for(var i=0;i<opcoes.length;i++){
    if(deveParar){ log('Parado pelo usuario.','er'); break; }
    var nome=opcoes[i].text.trim();
    log('('+ (i+1) +'/'+opcoes.length+') '+nome);
    try{
      var antes = assinaturaTabela();
      selecionarEscola(opcoes[i].value); await sleep(700);
      clicarPorQualquer(['pesquisar','buscar','consultar','filtrar'],'Pesquisar');
      var botoes = await esperarMudancaTabela(antes, 15000);
      if(!botoes.length){ fa++; log('Nenhum professor encontrado para '+nome,'er'); continue; }
      log('Tabela carregada: '+botoes.length+' professor(es).','ok');
      var r = await processarTabelaProfessores(ext, nome);
      ok += r.ok; fa += r.fa;
    }catch(e){ fa++; log('Erro '+nome+': '+e.message,'er'); }
    await sleep(1000);
  }
  return {ok:ok,fa:fa};
}

async function iniciar(formato,ano){
  if(processando){ log('Ja rodando.','er'); return; }
  processando=true; deveParar=false; criarPainel();
  var ok=0,fa=0;

  // Decide o fluxo com base no que estiver na pagina.
  var botoes = botoesExportarPorLinha();
  if(botoes.length > 0){
    log('Tabela de professores detectada: '+botoes.length+' professor(es). Baixando individual de cada um.','ok');
    var ext=formato==='pdf'?'pdf':'xlsx';
    var r = await processarTabelaProfessores(ext);
    ok=r.ok; fa=r.fa;
  } else if(temSelect()){
    log('Nenhuma tabela carregada; buscando cada escola do dropdown.','ok');
    var r = await processarPorEscola(formato,ano);
    ok=r.ok; fa=r.fa;
  } else {
    log('Nenhuma tabela de professores nem dropdown de escola encontrado.','er');
  }

  log('Concluido. Sucesso '+ok+' | Falhas '+fa,'ok');
  processando=false;
  API.runtime.sendMessage({tipo:'fim'}).catch(function(){});
}

if(!window.__sedExtratorHistoricoAtivo && (temSelect() || temTabelaProfessores())){
  window.__sedExtratorHistoricoAtivo = true;
  criarPainel();
  API.runtime.onMessage.addListener(function(m,s,resp){
    if(m.acao==='verificar'){
      var escolas=0;
      var sel=document.getElementById(SEL_ID);
      if(sel){ escolas=Array.prototype.slice.call(sel.options).filter(function(o){return o.value;}).length; }
      var profs=0;
      if(temTabelaProfessores()){ profs=botoesExportarPorLinha().length; }
      resp({encontrado:true,escolas:escolas,professores:profs});
      return;
    }
    if(m.acao==='iniciar'){ iniciar(m.formato,m.ano); resp({ok:true}); return; }
    if(m.acao==='parar'){ deveParar=true; resp({ok:true}); return; }
  });
}
})();
