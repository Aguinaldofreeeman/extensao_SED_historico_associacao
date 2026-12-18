var API = (typeof browser !== 'undefined') ? browser : chrome;
var rodando = false;

function log(msg, tipo){
  var d = document.getElementById('log');
  if(!d) return;
  // Limpa o texto estico "Carregando..." na primeira mensagem real
  if(d.children.length===0 && d.textContent.indexOf('Carregando')>=0){ d.innerHTML=''; }
  var it = document.createElement('div');
  it.className = tipo==='ok'?'ok':tipo==='er'?'er':'';;
  it.textContent = '['+new Date().toLocaleTimeString()+'] '+msg;
  d.appendChild(it); d.scrollTop = d.scrollHeight;
}

function getTab(){
  return API.tabs.query({active:true,currentWindow:true}).then(function(a){return a[0];});
}

function sendMessageComTimeout(tabId, msg, ms){
  ms = ms || 10000;
  return new Promise(function(resolve, reject){
    var enviado = false;
    var timer = setTimeout(function(){
      if(!enviado){ enviado=true; reject(new Error('timeout: sem resposta da pagina do SED (verifique se voce esta em sed.educacao.sp.gov.br)')); }
    }, ms);
    API.tabs.sendMessage(tabId, msg, function(r){
      if(API.runtime.lastError){ enviado=true; clearTimeout(timer); reject(new Error(API.runtime.lastError.message)); return; }
      enviado=true; clearTimeout(timer); resolve(r);
    });
  });
}

function injetarWorker(){
  return getTab().then(function(tab){
    if(!tab || tab.id===undefined){ throw new Error('Aba nao encontrada'); }
    var url = tab.url||'';
    if(url.indexOf('sed.educacao.sp.gov.br')<0){
      throw new Error('Voce nao esta na pagina do SED (sed.educacao.sp.gov.br). Abra o site e tente novamente.');
    }
    return API.scripting.executeScript({
      target:{tabId:tab.id, allFrames:true},
      files:['content.js']
    }).then(function(){ return tab; });
  });
}

document.getElementById('btnVerificar').addEventListener('click', function(){
  log('Verificando pagina...');
  injetarWorker().then(function(tab){
    return sendMessageComTimeout(tab.id, {acao:'verificar'});
  }).then(function(r){
    if(r && r.encontrado){ log('OK: '+r.escolas+' escolas no dropdown.','ok'); }
    else { log('Dropdown NAO encontrado na pagina. Voce esta na tela de relatorio do SED?','er'); }
  }).catch(function(e){ log('Falha: '+e.message,'er'); });
});

document.getElementById('btnIniciar').addEventListener('click', function(){
  if(rodando){ log('Ja esta rodando.','er'); return; }
  rodando = true;
  document.getElementById('btnIniciar').disabled = true;
  document.getElementById('btnParar').disabled = false;
  log('Enviando comando de inicio...');
  injetarWorker().then(function(tab){
    return sendMessageComTimeout(tab.id, {
      acao:'iniciar',
      formato:document.getElementById('formato').value,
      ano:document.getElementById('ano').value
    });
  }).then(function(){ log('Comando aceito. Acompanhe o painel na pagina.','ok'); })
    .catch(function(e){ log('Falha ao iniciar: '+e.message,'er'); rodando=false;
      document.getElementById('btnIniciar').disabled=false;
      document.getElementById('btnParar').disabled=true; });
});

document.getElementById('btnParar').addEventListener('click', function(){
  getTab().then(function(tab){ return API.tabs.sendMessage(tab.id,{acao:'parar'}); }).catch(function(){});
  log('Solicitado parar.','er');
});

API.runtime.onMessage.addListener(function(m){
  if(m.tipo==='progresso'){ log(m.msg, m.classe); }
  if(m.tipo==='fim'){ rodando=false;
    document.getElementById('btnIniciar').disabled=false;
    document.getElementById('btnParar').disabled=true;
    log('Processo finalizado.','ok');
  }
});

log('Popup carregado. Pronto para usar.','ok');
