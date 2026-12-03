const CODIGO = /^\/([a-z]{3}-[a-z]{4}-[a-z]{3})\/?$/i;

function codigoDaPagina() {
  const found = CODIGO.exec(location.pathname);
  return found ? found[1].toLowerCase() : null;
}

function rotulo(elemento) {
  return `${elemento.getAttribute("aria-label") || ""} ${elemento.innerText || ""}`.replace(/\s+/g, " ").trim();
}

function classificar() {
  const codigo = codigoDaPagina();
  if (!codigo) {
    return null;
  }
  const botoes = [...document.querySelectorAll("button")];
  const sair = botoes.some((botao) => /sair da chamada|leave call|desligar/i.test(rotulo(botao)));
  const entrar = botoes.some((botao) => /^(participar agora|join now|pedir para participar|ask to join)$/i.test(rotulo(botao)));
  const texto = (document.body?.innerText || "").slice(0, 2500);
  if (!sair && /você saiu da chamada|you left the meeting|a chamada terminou|you have left the meeting/i.test(texto)) {
    return { codigo, estado: "saida" };
  }
  if (sair && !entrar) {
    return { codigo, estado: "chamada" };
  }
  if (!sair && /aguardando|asking to be let in|asking to join|someone will let you in|pediu para participar/i.test(texto)) {
    return { codigo, estado: "aguardando" };
  }
  if (entrar && !sair) {
    return { codigo, estado: "preparacao" };
  }
  return null;
}

let ultimo = "";
let chamadaSeguida = 0;

function publicar() {
  const estado = classificar();
  if (!estado) {
    chamadaSeguida = 0;
    return;
  }
  if (estado.estado === "chamada") {
    chamadaSeguida += 1;
    if (chamadaSeguida < 2) {
      return;
    }
  } else {
    chamadaSeguida = 0;
  }
  const chave = `${estado.codigo}:${estado.estado}`;
  if (chave === ultimo) {
    return;
  }
  ultimo = chave;
  chrome.runtime.sendMessage({
    versao: 1,
    origem: "meet-participacao",
    codigo: estado.codigo,
    estado: estado.estado,
    instante: new Date().toISOString(),
  });
}

setInterval(publicar, 1000);
