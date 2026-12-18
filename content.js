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
  if(sel){
    var op=sel.options && sel.selectedIndex>=0 ? sel.options[sel.selectedIndex] : null;
    if(op && op.text && op.text.trim()) return op.text.trim();
    if(sel.value && sel.value.trim()) return sel.value.trim();
  }
  return 'sem_escola';
}

// Clica na opcao "Arquivo CSV sem formatação" do modal do Excel, se ele aparecer.
async function confirmarModalCsv(maxMs){
  var inicio=Date.now();
  while(Date.now()-inicio < (maxMs||6000)){
    var clicou=false;
    var candidatos=Array.prototype.slice.call(document.querySelectorAll('button,a,input[type=button],input[type=submit],label,span,div[role="button"],[onclick]'));
    for(var i=0;i<candidatos.length;i++){
      var el=candidatos[i];
      var txt=((el.innerText||el.value||el.textContent||el.getAttribute('aria-label')||'').trim()).toLowerCase();
      if(txt.indexOf('arquivo csv sem formata')>=0 || (txt.indexOf('csv sem formata')>=0)){
        try{ el.click(); clicou=true; break; }catch(e){}
      }
    }
    if(clicou){ await sleep(500); return true; }
    await sleep(250);
  }
  return false;
}

// Após escolher a opcao CSV no modal, clica no botao de confirmacao/OK do modal, se houver.
async function clicarConfirmacaoModal(maxMs){
  var termos=['ok','confirmar','exportar','baixar','gerar','continuar','fechar','sim'];
  var inicio=Date.now();
  while(Date.now()-inicio < (maxMs||4000)){
    var clicou=false;
    var botoes=Array.prototype.slice.call(document.querySelectorAll('button,input[type=button],input[type=submit],a'));
    for(var i=0;i<botoes.length;i++){
      var b=botoes[i];
      var txt=((b.innerText||b.value||b.textContent||'').trim()).toLowerCase();
      if(termos.some(function(t){return txt===t || txt.indexOf(t)>=0;})){
        try{ b.click(); clicou=true; break; }catch(e){}
      }
    }
    if(clicou){ await sleep(500); return true; }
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
  var tabela = document.querySelector('table');
  if(!tabela) return false;
  var textos = Array.prototype.slice.call(tabela.querySelectorAll('th,td'))
    .map(function(c){ return (c.textContent||'').trim().toLowerCase(); });
  return textos.some(function(t){ return t.indexOf('exportar excel')>=0 || t.indexOf('exportar pdf')>=0; }) &&
         textos.some(function(t){ return t.indexOf('nome')>=0; });
}

// Extrai o nome do professor da linha (tr) que contem o botao.
function nomeDaLinha(botao){
  var el = botao;
  // Sobe ate encontrar a <tr> mais proxima
  for(var k=0; k<10 && el; k++){
    if(el.tagName && el.tagName.toLowerCase()==='tr'){
      var celulas = Array.prototype.slice.call(el.querySelectorAll('td'));
      // Coluna Nome e geralmente a segunda td (indice 1), depois de Ano Letivo
      for(var c=0; c<celulas.length; c++){
        var txt = celulas[c].textContent||'';
        if(txt.trim() && txt.trim()!=='Visualizar' && txt.trim()!=='Exportar PDF' && txt.trim()!=='Exportar Excel'){
          return txt.trim();
        }
      }
      // Fallback: pega todo o texto da linha menos os botoes
      var textoLinha = el.textContent||'';
      return textoLinha.replace(/Visualizar|Exportar PDF|Exportar Excel|\d{2}\/\d{2}\/\d{4}/g,'').replace(/\s+/g,' ').trim() || 'professor';
    }
    el = el.parentElement;
  }
  return 'professor';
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
async function processarTabelaProfessores(ext){
  // Reconsulta a tabela a cada iteracao: o site pode rerenderizar e trocar os nos.
  var total = botoesExportarPorLinha().length;
  if(!total){ log('Nenhum botao Exportar Excel encontrado na tabela.','er'); return {ok:0,fa:0}; }
  var escola = nomeEscolaSelecionada();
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
      // Ativa a captura ANTES de disparar o download, para que
      // downloads.onDeterminingFilename já esteja com `captura` definido.
      var downloadPromise = esperarDownload(escola,nome,ext);

      btn.click(); await sleep(700);

      // Modal do Excel: escolhe "Arquivo CSV sem formatação".
      if(ext!=='pdf'){
        var modalOk = await confirmarModalCsv(6000);
        log(modalOk ? 'Modal CSV confirmado.' : 'Modal CSV nao apareceu (seguindo sem ele).', modalOk?'ok':null);
        if(modalOk){ await clicarConfirmacaoModal(4000); }
      }

      // Agora aguarda o resultado da captura (já está ativada desde acima).
      var rd = await downloadPromise;
      if(rd&&rd.ok){ ok++; log('OK '+rd.arquivo,'ok'); }
      else {
        log('Download nao capturado ('+(rd&&rd.erro)+'). Tentando blob...','er');
        var blobOk = await tentarDownloadBlob();
        if(blobOk){
          var downloadPromise2 = esperarDownload(escola,nome,ext);
          var rd2 = await downloadPromise2;
          if(rd2&&rd2.ok){ ok++; log('OK (blob) '+rd2.arquivo,'ok'); }
          else { fa++; log('Falha blob: '+(rd2&&rd2.erro),'er'); }
        } else {
          fa++; log('Falha: '+(rd&&rd.erro),'er');
        }
      }
    }catch(e){ fa++; log('Erro '+nome+': '+e.message,'er'); }
    await sleep(800);
  }
  return {ok:ok,fa:fa};
}

/* ------------------------------------------------------------------ */
/* Fluxo B: dropdown de escola + botao Gerar (fluxo original)         */
/* ------------------------------------------------------------------ */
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
      selecionarEscola(opcoes[i].value); await sleep(700);
      clicarPorQualquer(['pesquisar','buscar','consultar','filtrar'],'Pesquisar'); await sleep(1200);

      var rger = await esperarEBotaoGerar(ext, 12000);
      log('Cliquei em: '+rger.usado,'ok');

      var rd = await esperarDownload(nome,nome,ext);
      if(rd&&rd.ok){ ok++; log('OK '+rd.arquivo,'ok'); }
      else {
        log('Download nao capturado automaticamente ('+(rd&&rd.erro)+'). Tentando fallback blob...','er');
        var blobOk = await tentarDownloadBlob();
        if(blobOk){
          var rd2 = await esperarDownload(nome,nome,ext);
          if(rd2&&rd2.ok){ ok++; log('OK (blob) '+rd2.arquivo,'ok'); }
          else { fa++; log('Falha blob: '+(rd2&&rd2.erro),'er'); }
        } else {
          fa++; log('Falha: '+(rd&&rd.erro),'er');
        }
      }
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
  if(temTabelaProfessores()){
    log('Pagina de tabela de professores detectada. Baixando individual de cada um.','ok');
    var ext=formato==='pdf'?'pdf':'xlsx';
    var r = await processarTabelaProfessores(ext);
    ok=r.ok; fa=r.fa;
  } else if(temSelect()){
    var r = await processarPorEscola(formato,ano);
    ok=r.ok; fa=r.fa;
  } else {
    log('Nenhuma tabela de professores nem dropdown de escola encontrado.','er');
  }

  log('Concluido. Sucesso '+ok+' | Falhas '+fa,'ok');
  processando=false;
  API.runtime.sendMessage({tipo:'fim'}).catch(function(){});
}

if(temSelect() || temTabelaProfessores()){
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
