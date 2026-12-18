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

// Clica na opcao do modal que aparece apos gerar (ex: "Arquivo CSV sem formatacao").
function clicarOpcaoModal(ext, maxMs){
  var termos = ext==='pdf' ? ['arquivo pdf','pdf sem','pdf']
                           : ['arquivo csv sem formatacao','csv sem formatacao','arquivo csv','csv'];
  return new Promise(function(resolve, reject){
    var inicio = Date.now();
    function tentar(){
      try {
        var r = clicarPorQualquer(termos, 'opcao '+ext.toUpperCase());
        resolve(r);
      } catch (e){
        if (Date.now() - inicio >= maxMs){
          // Modal pode nao aparecer (download direto). Nao e erro fatal.
          resolve(null);
        } else {
          setTimeout(tentar, 500);
        }
      }
    }
    tentar();
  });
}

function esperarDownload(escola, ext){
  return new Promise(function(resolve){
    var done=false;
    function fin(r){ if(!done){done=true;resolve(r);} }
    API.runtime.sendMessage({acao:'startCapture',escola:escola,ext:ext}, function(resp){
      if(API.runtime.lastError) return fin({ok:false,erro:API.runtime.lastError.message});
      fin(resp||{ok:false,erro:'sem resposta'});
    });
    // Limite de seguranca global por escola.
    setTimeout(function(){ if(!done) fin({ok:false,erro:'timeout 60s'}); }, 60000);
  });
}

// Fallback: se o site gerou um link blob: (download cliente-side), clica nele
// para disparar um download real que o background consegue capturar e renomear.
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

async function iniciar(formato,ano){
  if(processando){ log('Ja rodando.','er'); return; }
  if(!temSelect()){ return; }
  processando=true; deveParar=false; criarPainel();
  var ext=formato==='pdf'?'pdf':'xlsx';
  var sel=document.getElementById(SEL_ID);
  var opcoes=Array.prototype.slice.call(sel.options).filter(function(o){return o.value&&o.value!=='';});
  log('Iniciando '+opcoes.length+' escolas | '+ext.toUpperCase()+' | '+ano,'ok');
  var ok=0,fa=0;
  for(var i=0;i<opcoes.length;i++){
    if(deveParar){ log('Parado pelo usuario.','er'); break; }
    var nome=opcoes[i].text.trim();
    log('('+ (i+1) +'/'+opcoes.length+') '+nome);
    try{
      selecionarEscola(opcoes[i].value); await sleep(700);
      clicarPorQualquer(['pesquisar','buscar','consultar','filtrar'],'Pesquisar'); await sleep(1200);

      // Aguarda o botao Gerar aparecer (polling, ate 12s) e clica.
      var rger = await esperarEBotaoGerar(ext, 12000);
      log('Cliquei em: '+rger.usado,'ok');

      // Aguarda o modal de opcao de arquivo (ex: "Arquivo CSV sem formatacao") e clica.
      var rop = await clicarOpcaoModal(ext, 5000);
      if(rop) log('Opcao do modal: '+rop.usado,'ok');
      else log('Nenhum modal apareceu (download direto).','ok');

      // Espera o download ser capturado pelo background.
      var rd = await esperarDownload(nome,ext);
      if(rd&&rd.ok){ ok++; log('OK '+rd.arquivo,'ok'); }
      else {
        // Fallback: talvez o site criou um link blob:. Tenta clicar e esperar de novo.
        log('Download nao capturado automaticamente ('+(rd&&rd.erro)+'). Tentando fallback blob...','er');
        var blobOk = await tentarDownloadBlob();
        if(blobOk){
          var rd2 = await esperarDownload(nome,ext);
          if(rd2&&rd2.ok){ ok++; log('OK (blob) '+rd2.arquivo,'ok'); }
          else { fa++; log('Falha blob: '+(rd2&&rd2.erro),'er'); }
        } else {
          fa++; log('Falha: '+(rd&&rd.erro),'er');
        }
      }
    }catch(e){ fa++; log('Erro '+nome+': '+e.message,'er'); }
    await sleep(1000);
  }
  log('Concluido. Sucesso '+ok+' | Falhas '+fa,'ok');
  processando=false;
  API.runtime.sendMessage({tipo:'fim'}).catch(function(){});
}

if(temSelect()){
  criarPainel();
  API.runtime.onMessage.addListener(function(m,s,resp){
    if(m.acao==='verificar'){
      resp({encontrado:true,escolas:Array.prototype.slice.call(document.getElementById(SEL_ID).options).filter(function(o){return o.value;}).length});
      return;
    }
    if(m.acao==='iniciar'){ iniciar(m.formato,m.ano); resp({ok:true}); return; }
    if(m.acao==='parar'){ deveParar=true; resp({ok:true}); return; }
  });
}
