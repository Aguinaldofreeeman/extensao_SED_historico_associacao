var API = (typeof browser !== 'undefined') ? browser : chrome;
var rodando = false;

window.addEventListener('error', function(e){
  log('ERRO JS: ' + (e.message || 'desconhecido'), 'er');
});

function log(msg, tipo){
  var d = document.getElementById('log');
  if(!d) return;
  var it = document.createElement('div');
  it.className = tipo==='ok'?'ok':tipo==='er'?'er':'';
  it.textContent = '['+new Date().toLocaleTimeString()+'] '+msg;
  d.appendChild(it); d.scrollTop = d.scrollHeight;
}

function getTab(){
  return API.tabs.query({active:true,currentWindow:true}).then(function(a){return a[0];});
}

function injetarWorker(){
  return getTab().then(function(tab){
    if(!tab || tab.id===undefined){ throw new Error('Aba nao encontrada'); }
    return API.scripting.executeScript({
      target:{tabId:tab.id, allFrames:true},
      files:['content.js']
    }).then(function(){ return tab; });
  });
}

document.getElementById('btnVerificar').addEventListener('click', function(){
  log('Verificando...');
  injetarWorker().then(function(tab){
    return API.tabs.sendMessage(tab.id, {acao:'verificar'});
  }).then(function(r){
    if(r && r.encontrado){ log('OK: '+r.escolas+' escolas no dropdown.','ok'); }
    else { log('Dropdown NAO encontrado no frame ativo. Voce esta na pagina do relatorio?','er'); }
  }).catch(function(e){ log('Falha: '+e.message,'er'); });
});

document.getElementById('btnIniciar').addEventListener('click', function(){
  if(rodando){ log('Ja esta rodando.','er'); return; }
  rodando = true;
  document.getElementById('btnIniciar').disabled = true;
  document.getElementById('btnParar').disabled = false;
  log('Enviando comando de inicio...');
  injetarWorker().then(function(tab){
    return API.tabs.sendMessage(tab.id, {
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