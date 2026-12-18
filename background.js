var API = (typeof browser !== 'undefined') ? browser : chrome;

/* ------------------------------------------------------------------ */
/* Estado da captura ativa (uma escola de cada vez)                   */
/* ------------------------------------------------------------------ */
var captura = null;                 // {escola, professor, ext, respond, timer}

function sanitiza(n) {
  return n.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
}
function nomeArquivo(escola, professor, ext) {
  var escolaS = sanitiza(escola || 'sem_escola');
  var profS = sanitiza(professor || escolaS);
  return 'HistoricoAssociacoes/' + escolaS + '/' + profS + '.' + ext;
}
// Compatibilidade: apenas escola (fluxo antigo)
function nomeArquivoEscola(escola, ext) {
  return nomeArquivo(escola, escola, ext);
}
function ehArquivoRelatorio(item) {
  var nome = (item.filename || '').toLowerCase();
  var url  = (item.url || '').toLowerCase();
  return nome.endsWith('.pdf') ||
         nome.endsWith('.xls')  ||
         nome.endsWith('.xlsx') ||
         nome.endsWith('.csv')  ||
         url.indexOf('pdf') >= 0 ||
         url.indexOf('excel') >= 0 ||
         url.indexOf('xls') >= 0 ||
         url.indexOf('gerar') >= 0 ||
         url.indexOf('csv') >= 0;
}

function finalizarCaptura(ok, arquivo, erro) {
  if (!captura) return;
  var c = captura;
  captura = null;
  if (c.timer) { clearTimeout(c.timer); c.timer = null; }
  if (c.pollTimer) { clearInterval(c.pollTimer); c.pollTimer = null; }
  try { c.respond({ ok: ok, arquivo: arquivo, erro: erro }); } catch (e) {}
}

/* ------------------------------------------------------------------ */
/* 1) onMessage: startCapture                                         */
/* ------------------------------------------------------------------ */
// Verifica downloads recentes (backup se onDeterminingFilename nao disparar).
function verificarDownloadsRecentes() {
  if (!captura) return;
  var agora = Date.now();
  API.downloads.search({ limit: 20 }, function (itens) {
    if (!captura) return;
    var achado = itens.some(function (it) {
      var start = it.startTime || 0;
      if (agora - start > 120000) return false; // so downloads nos ultimos 2 min
      if (!ehArquivoRelatorio(it)) return false;
      return true;
    });
    if (achado) {
      var c = captura;
      var destino = nomeArquivo(c.escola, c.professor, c.ext);
      finalizarCaptura(true, destino, null);
    }
  });
}

API.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg.acao === 'startCapture') {
    captura = { escola: msg.escola, professor: msg.professor || msg.escola, ext: msg.ext, respond: sendResponse, timer: null };
    captura.timer = setTimeout(function () {
      finalizarCaptura(false, null, 'timeout 60s');
    }, 60000);
    // Polling de backup: verifica downloads recentes a cada 1s enquanto houver captura ativa.
    captura.pollTimer = setInterval(function () {
      if (!captura) { clearInterval(captura.pollTimer); captura.pollTimer = null; return; }
      verificarDownloadsRecentes();
    }, 1000);
    return true;
  }
  if (msg.acao === 'capturarUrl') {
    // Chamado pelo content script quando nao ha download (ex. navegacao para PDF/viewer).
    var c = { escola: msg.escola, professor: msg.professor || msg.escola, ext: msg.ext, respond: sendResponse, timer: null };
    captura = c;
    captura.timer = setTimeout(function () {
      finalizarCaptura(false, null, 'timeout 60s (url)');
    }, 60000);
    captura.pollTimer = setInterval(function () {
      if (!captura) { clearInterval(captura.pollTimer); captura.pollTimer = null; return; }
      verificarDownloadsRecentes();
    }, 1000);
    return true;
  }
  if (msg.acao === 'listarDownloads') {
    API.downloads.search({ limit: 10 }, function (itens) {
      var lista = (itens || []).map(function (it) {
        return { filename: it.filename, url: it.url, state: it.state, startTime: it.startTime, error: it.error };
      });
      sendResponse({ downloads: lista });
    });
    return true;
  }
  if (msg.acao === 'salvarArquivo') {
    // Recebe bytes (base64) do content script e salva com caminho controlado.
    var destino = nomeArquivo(msg.escola, msg.professor, msg.ext);
    var dataUrl = 'data:' + (msg.mime || 'application/octet-stream') + ';base64,' + msg.base64;
    API.downloads.download({ url: dataUrl, filename: destino, saveAs: false, conflictAction: 'uniquify' }, function (id) {
      if (API.runtime.lastError || !id) {
        sendResponse({ ok: false, erro: (API.runtime.lastError && API.runtime.lastError.message) || 'download falhou' });
        return;
      }
      sendResponse({ ok: true, arquivo: destino });
    });
    return true;
  }
});

/* ------------------------------------------------------------------ */
/* 2) downloads.onDeterminingFilename -> renomeia ANTES de salvar     */
/*    Funciona para downloads normais, blob: e navegação.            */
/* ------------------------------------------------------------------ */
API.downloads.onDeterminingFilename.addListener(function (item, suggest) {
  if (!captura) return; // sem captura ativa: deixa o navegador decidir

  if (!ehArquivoRelatorio(item)) return;

  var c = captura;
  var destino = nomeArquivo(c.escola, c.professor, c.ext);

  // Intercepta: define o nome padronizado e salva direto (sem salvar na pasta padrao depois).
  suggest({ filename: destino, conflictAction: 'uniquify' });

  // Confirma sucesso para o content script (o download agora esta encaminhado).
  finalizarCaptura(true, destino, null);
});

/* ------------------------------------------------------------------ */
/* 3) downloads.onCreated (backup) -> caso onDeterminingFilename nao  */
/*    seja disparado (alguns navegadores/versoes), ainda tentamos.   */
/* ------------------------------------------------------------------ */
API.downloads.onCreated.addListener(function (item) {
  if (!captura) return;
  if (!ehArquivoRelatorio(item)) return;

  // Se ja finalizamos via onDeterminingFilename, nao faz nada.
  if (!captura) return;

  var c = captura;
  var destino = nomeArquivo(c.escola, c.professor, c.ext);

  // Re-tenta baixar com o nome padronizado apenas se a url nao for blob:
  // (blob: nao e acessavel a partir do service worker).
  var url = item.url || '';
  if (url.indexOf('blob:') === 0) {
    // Blob URL: nao conseguimos re-baixar do background. O download original
    // ja vai seguir seu curso (pasta padrao). Marcamos como captura parcial.
    finalizarCaptura(true, 'download blob (pasta padrao)', null);
    return;
  }

  API.downloads.download({
    url: url,
    filename: destino,
    saveAs: false,
    conflictAction: 'uniquify'
  }, function (novoId) {
    if (API.runtime.lastError || !novoId) {
      var msg = (API.runtime.lastError && API.runtime.lastError.message) || 're-download falhou';
      finalizarCaptura(false, null, msg);
      return;
    }
    API.downloads.cancel(item.id, function () {});
    if (captura) finalizarCaptura(true, destino, null);
  });
});

/* ------------------------------------------------------------------ */
/* 4) webNavigation (backup para navegacao sem download)              */
/* ------------------------------------------------------------------ */
function tentarCapturarNavegacao(details) {
  if (!captura) return;
  var url = (details.url || '');
  if (url.indexOf('sed.educacao.sp.gov.br') < 0) return;
  if (!ehArquivoRelatorio({ url: url, filename: '' })) return;

  var c = captura;
  var destino = nomeArquivo(c.escola, c.professor, c.ext);

  // Tenta baixar a URL diretamente (funciona para PDF/Excel servidos pelo servidor).
  if (url.indexOf('blob:') === 0) {
    finalizarCaptura(true, 'url blob (pasta padrao / visualizador)', null);
    return;
  }
  API.downloads.download({ url: url, filename: destino, saveAs: false, conflictAction: 'uniquify' },
    function (novoId) {
      if (API.runtime.lastError || !novoId) {
        finalizarCaptura(false, null, (API.runtime.lastError && API.runtime.lastError.message) || 'captura url falhou');
        return;
      }
      if (captura) finalizarCaptura(true, destino, null);
    });
}

API.webNavigation.onCompleted.addListener(tentarCapturarNavegacao);
API.webNavigation.onHistoryStateUpdated.addListener(tentarCapturarNavegacao);
