/**
 * Gera data/aprimoramentos.json: as melhorias, os encantos e os materiais especiais com os
 * efeitos ativos já montados (formato do Tormenta20 1.5; o módulo converte para o 1.6 na hora).
 *
 * Ferramenta de desenvolvimento: roda uma vez, fora do Foundry, e o JSON gerado vai junto com o
 * módulo. O módulo NÃO depende do t20-hayd-itens para funcionar. Serve a qualquer módulo que tenha
 * uma cópia desta ferramenta em tools/: o id do módulo vem do module.json dele.
 *
 * As definições são adaptadas do catálogo de "T20 Hayd — Itens Superiores e Mágicos"
 * (https://github.com/ahahayd/t20-hayd-itens), licença MIT, © 2026 Hayd.
 *
 * Uso: node tools/gerar-aprimoramentos.mjs <caminho do t20-hayd-itens>
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const origem = process.argv[2];
if (!origem) {
  console.error("Uso: node tools/gerar-aprimoramentos.mjs <caminho do t20-hayd-itens>");
  process.exit(1);
}

// O catálogo roda fora do Foundry: o mínimo que ele consulta. generation 13 = formato do 1.5
// (o módulo converte para o 1.6 em tempo de jogo, como o próprio Hayd faz).
globalThis.game = { release: { generation: 13 }, modules: { get: () => null }, settings: { get: () => null } };
globalThis.CONFIG = { T20: { pericias: {} } };
globalThis.foundry = { utils: { deepClone: (x) => structuredClone(x) } };

/** Módulo dono desta cópia da ferramenta (marca os efeitos gerados). */
const MODULO = JSON.parse(fs.readFileSync(new URL("../module.json", import.meta.url), "utf8")).id;

const cat = await import(pathToFileURL(path.join(origem, "scripts/catalogo.mjs")).href);
const manifesto = JSON.parse(fs.readFileSync(path.join(origem, "module.json"), "utf8"));

/** Itens de mentira, um por categoria; "{item}" é trocado pelo nome do item de verdade. */
const ITENS = {
  arma: { name: "{item}", type: "arma", system: {} },
  armadura: { name: "{item}", type: "equipamento", system: { tipo: "pesada" } },
  armaduraLeve: { name: "{item}", type: "equipamento", system: { tipo: "leve" } },
  armaduraPesada: { name: "{item}", type: "equipamento", system: { tipo: "pesada" } },
  escudo: { name: "{item}", type: "equipamento", system: { tipo: "escudo" } },
  esoterico: { name: "{item}", type: "equipamento", system: { tipo: "esoterico" } }
};
const CATS_TESOURO = ["arma", "armadura", "escudo", "esoterico"];

/** Tira do efeito o que é do Hayd (ids, flags de automação) e deixa só o que o sistema lê. */
function limpar(ef, key) {
  const e = structuredClone(ef);
  delete e.origin;
  delete e.flags?.["t20-hayd-itens"];
  if (e.flags?.tormenta20) delete e.flags.tormenta20.upgrade;
  e.flags = { ...(e.flags ?? {}), [MODULO]: { aprimoramento: key } };
  return e;
}

/** Efeito só descritivo, para quem não tem automação (ou depende de escolha na ficha). */
function descritivo(def, key, tipo, beneficio) {
  return {
    name: `${cat.rotuloDoTipo(tipo)}: ${def.nome}`,
    img: cat.ICONES[tipo] ?? cat.ICONES.melhoria,
    description: `<p>${beneficio}.</p>`,
    changes: [],
    disabled: false,
    transfer: false,
    flags: { tormenta20: { onuse: false }, [MODULO]: { aprimoramento: key, descritivo: true } }
  };
}

function efeitosPara(key, def, tipo, itemCat, variante) {
  const opcoes = variante ? { variante, estado: {} } : { estado: {} };
  let lista = [];
  try {
    lista = cat.montarEfeitosAE(key, { ...def, tipo }, "", ITENS[itemCat], opcoes).map((e) => limpar(e, key));
  } catch (err) {
    console.warn(`! ${key} (${itemCat}): ${err.message}`);
  }
  if (!lista.length) lista = [descritivo(def, key, tipo, variante ? cat.beneficioDaVariante(def, variante) : def.beneficio)];
  return lista;
}

const entradas = {};
const listas = [
  ["melhoria", cat.obterMelhorias()],
  ["encanto", cat.obterEncantos()]
];
for (const [tipo, lista] of listas) {
  for (const [key, def] of Object.entries(lista)) {
    const cats = def.cats ?? ["geral"];
    // sem categoria de tesouro (Incendiária é de munição, Usado de ferramenta): vale para todas,
    // porque a tabela de tesouro também as sorteia para armas
    const proprias = CATS_TESOURO.filter((c) => cats.includes(c));
    const doTesouro = cats.includes("geral") || !proprias.length ? CATS_TESOURO : proprias;
    const efeitos = {};
    for (const c of doTesouro) efeitos[c] = efeitosPara(key, def, tipo, c);
    entradas[key] = {
      nome: def.nome,
      tipo,
      cats,
      fonte: def.fonte ?? null,
      beneficio: def.beneficio ?? "",
      ...(def.prereqs?.length ? { prereqs: def.prereqs } : {}),
      ...(def.prereqAlternativo ? { prereqAlternativo: true } : {}),
      ...(def.substitui?.length ? { substitui: def.substitui } : {}),
      ...(def.conflita?.length ? { conflita: def.conflita } : {}),
      efeitos
    };
  }
}
for (const [key, def] of Object.entries(cat.obterMateriais())) {
  const efeitos = {};
  for (const v of cat.variantesDoMaterial(def)) {
    if (ITENS[v]) efeitos[v] = efeitosPara(key, def, "material", v, v);
  }
  entradas[key] = { nome: def.nome, tipo: "material", fonte: def.fonte ?? null, beneficio: def.beneficio ?? "", precos: def.precos ?? {}, efeitos };
}

const saida = {
  creditos: `Definições adaptadas de "T20 Hayd — Itens Superiores e Mágicos" v${manifesto.version} (https://github.com/ahahayd/t20-hayd-itens), licença MIT, © 2026 Hayd.`,
  formato: "Efeitos no formato do Tormenta20 1.5 (Foundry v13); o módulo converte para o 1.6 em tempo de jogo. Em \"{item}\" entra o nome do item.",
  entradas
};
const destino = new URL("../data/aprimoramentos.json", import.meta.url);
fs.writeFileSync(destino, JSON.stringify(saida, null, 1) + "\n");
console.log(`${Object.keys(entradas).length} entradas gravadas em data/aprimoramentos.json`);
