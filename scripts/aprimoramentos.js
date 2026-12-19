/**
 * Itens sob encomenda: armas, armaduras, escudos e esotéricos com melhorias, material especial e
 * encantos. Aqui ficam as regras de escolha (categoria, pré-requisitos, incompatibilidades, limites),
 * o preço (Tormenta20, p. 164-165 e 334) e a fabricação do item já automatizado:
 *  - com o "T20 Hayd — Itens Superiores e Mágicos" (t20-hayd-itens) ativo, quem monta o item é ele,
 *    com as automações e a aba dele;
 *  - senão, os efeitos do compêndio "Melhorias e Encantos" do próprio Tormenta20 (1.6+), quando ele
 *    tem a entrada, e os do catálogo do módulo (data/aprimoramentos.json) para o resto.
 * O catálogo é adaptado do t20-hayd-itens (licença MIT, © 2026 Hayd); o módulo não depende dele.
 */
import { MODULE_ID, normalizar } from "./comum.js";

/* ---------------- Catálogo ---------------- */

let catalogo = null;

/** Melhorias, encantos e materiais (data/aprimoramentos.json), carregados uma vez. */
export async function carregarAprimoramentos() {
	if (catalogo) return catalogo;
	const resp = await fetch(foundry.utils.getRoute(`modules/${MODULE_ID}/data/aprimoramentos.json`));
	if (!resp.ok) throw new Error(`${MODULE_ID} | não foi possível carregar data/aprimoramentos.json (${resp.status})`);
	catalogo = (await resp.json()).entradas;
	return catalogo;
}

/** O catálogo já carregado (ou null): as contas da loja são síncronas. */
export const aprimoramentosCarregados = () => catalogo;

/* ---------------- Regras ---------------- */

/** Limites por item (Tormenta20: até 4 melhorias, contando o material; até 3 encantos). */
export const MAX_MELHORIAS = 4;
export const MAX_ENCANTOS = 3;

/** Categoria de aprimoramento de um item: arma, armadura, escudo, esoterico (ou null: não recebe). */
export function categoriaDoItem(doc) {
	const s = doc?.system ?? {};
	if (doc?.type === "arma") return "arma";
	if (doc?.type !== "equipamento") return null;
	if (s.tipo === "leve" || s.tipo === "pesada") return "armadura";
	if (s.tipo === "escudo") return "escudo";
	if (s.tipo === "esoterico") return "esoterico";
	return null;
}

/** Variante de preço do material: a armadura se divide em leve e pesada. */
export function varianteMaterial(doc) {
	const cat = categoriaDoItem(doc);
	if (cat !== "armadura") return cat;
	return doc.system?.tipo === "leve" ? "armaduraLeve" : "armaduraPesada";
}

/** A entrada serve nesta categoria de item? Melhorias "gerais" servem em qualquer uma. */
function serveNaCategoria(def, categoria) {
	const cats = def.cats ?? [];
	if (cats.includes(categoria)) return true;
	return def.tipo === "melhoria" && cats.includes("geral");
}

/** Preço tabelado do material para o item (0 = sem preço: o material não é vendido). */
export const precoMaterial = (def, doc) => Number(def?.precos?.[varianteMaterial(doc)]) || 0;

/** Preço das melhorias pela quantidade (cada material conta como uma). */
export function precoMelhorias(n) {
	if (n <= 0) return 0;
	return { 1: 300, 2: 3000, 3: 9000, 4: 18000 }[n] ?? 18000;
}

/** Preço dos encantos pela quantidade. */
export function precoEncantos(n) {
	if (n <= 0) return 0;
	return 18000 * 2 ** (Math.min(n, MAX_ENCANTOS) - 1);
}

/** Configuração vazia de um item sob encomenda. */
export const aprimVazio = () => ({ melhorias: [], material: null, encantos: [] });

/** Tem algum aprimoramento? */
export const temAprim = (a) => !!a && (a.melhorias?.length || a.material || a.encantos?.length);

/** Chave estável de uma configuração (para identificar a linha no carrinho). */
export function chaveAprim(a) {
	if (!temAprim(a)) return "";
	return [...[...a.melhorias].sort(), a.material ? `material:${a.material}` : "", ...[...a.encantos].sort()].filter(Boolean).join(",");
}

/** Opções que o item pode receber: { melhorias, materiais, encantos } (listas de { key, def }). */
export function opcoesDoItem(doc, cat = catalogo) {
	const categoria = categoriaDoItem(doc);
	const vazio = { melhorias: [], materiais: [], encantos: [] };
	if (!categoria || !cat) return vazio;
	const ordenar = (lista) => lista.sort((a, b) => a.def.nome.localeCompare(b.def.nome, "pt-BR"));
	const entradas = Object.entries(cat).map(([key, def]) => ({ key, def }));
	return {
		melhorias: ordenar(entradas.filter(({ def }) => def.tipo === "melhoria" && serveNaCategoria(def, categoria))),
		materiais: ordenar(entradas.filter(({ def }) => def.tipo === "material" && precoMaterial(def, doc) > 0)),
		encantos: ordenar(entradas.filter(({ def }) => def.tipo === "encanto" && serveNaCategoria(def, categoria)))
	};
}

/** Quantas melhorias contam no preço e no limite (o material conta como uma). */
export const qtdMelhorias = (a) => (a?.melhorias?.length ?? 0) + (a?.material ? 1 : 0);

/**
 * Problemas de uma configuração (lista vazia = válida): entrada que não serve no item, pré-requisito
 * faltando, incompatibilidade, limite estourado ou tipo de aprimoramento que o mercador não vende.
 */
export function problemasAprim(doc, a, { melhorias = true, encantos = true } = {}, cat = catalogo) {
	const erros = [];
	if (!temAprim(a)) return erros;
	if (!cat) return ["O catálogo de melhorias e encantos não carregou."];
	const op = opcoesDoItem(doc, cat);
	const validas = {
		melhoria: new Set(op.melhorias.map((o) => o.key)),
		material: new Set(op.materiais.map((o) => o.key)),
		encanto: new Set(op.encantos.map((o) => o.key))
	};
	if (!melhorias && (a.melhorias.length || a.material)) erros.push("Este mercador não vende itens com melhorias.");
	if (!encantos && a.encantos.length) erros.push("Este mercador não vende itens mágicos.");
	if (a.material && !validas.material.has(a.material)) erros.push("Material especial indisponível para este item.");
	for (const k of a.melhorias) if (!validas.melhoria.has(k)) erros.push(`${cat[k]?.nome ?? k}: não serve neste item.`);
	for (const k of a.encantos) if (!validas.encanto.has(k)) erros.push(`${cat[k]?.nome ?? k}: não serve neste item.`);
	if (erros.length) return erros;

	if (qtdMelhorias(a) > MAX_MELHORIAS) erros.push(`No máximo ${MAX_MELHORIAS} melhorias (o material especial conta como uma).`);
	if (a.encantos.length > MAX_ENCANTOS) erros.push(`No máximo ${MAX_ENCANTOS} encantos.`);
	const escolhidas = [...a.melhorias, ...a.encantos];
	const tem = new Set(escolhidas);
	for (const k of escolhidas) {
		const def = cat[k];
		const pre = def.prereqs ?? [];
		if (pre.includes("*")) {
			const mesmoTipo = (def.tipo === "melhoria" ? a.melhorias : a.encantos).filter((x) => x !== k);
			if (!mesmoTipo.length) erros.push(`${def.nome}: exige outra ${def.tipo === "melhoria" ? "melhoria" : "encanto"} no item.`);
		}
		const reais = pre.filter((p) => p !== "*" && cat[p]);
		if (reais.length) {
			const ok = def.prereqAlternativo ? reais.some((p) => tem.has(p)) : reais.every((p) => tem.has(p));
			if (!ok) erros.push(`${def.nome}: exige ${reais.map((p) => cat[p].nome).join(def.prereqAlternativo ? " ou " : " e ")}.`);
		}
		for (const c of def.conflita ?? []) if (tem.has(c)) erros.push(`${def.nome} não pode ser combinada com ${cat[c]?.nome ?? c}.`);
	}
	return [...new Set(erros)];
}

/** Normaliza o que veio do carrinho (flags do usuário): só chaves conhecidas, sem repetição. */
export function lerAprim(bruto, cat = catalogo) {
	if (!bruto || typeof bruto !== "object") return null;
	const lista = (v) => [...new Set(Array.isArray(v) ? v.filter((k) => typeof k === "string" && (!cat || cat[k])) : [])];
	const a = {
		melhorias: lista(bruto.melhorias),
		material: typeof bruto.material === "string" && (!cat || cat[bruto.material]) ? bruto.material : null,
		encantos: lista(bruto.encantos)
	};
	return temAprim(a) ? a : null;
}

/**
 * Preço de tabela (T$) do item com os aprimoramentos: { base, melhorias, material, encantos, total }.
 * Base + preço das melhorias pela quantidade (material conta como uma) + preço do material + encantos.
 */
export function precoComAprim(doc, a, cat = catalogo) {
	const base = Number(doc?.system?.preco) || 0;
	const melhorias = precoMelhorias(qtdMelhorias(a));
	const material = a?.material ? precoMaterial(cat?.[a.material], doc) : 0;
	const encantos = precoEncantos(a?.encantos?.length ?? 0);
	return { base, melhorias, material, encantos, total: base + melhorias + material + encantos };
}

/** Nomes curtos dos aprimoramentos ("Espinhosa (Armadura)" → "Espinhosa"). */
export function nomesAprim(a, cat = catalogo) {
	if (!temAprim(a) || !cat) return [];
	const curto = (k) => (cat[k]?.nome ?? k).replace(/\s*\([^)]*\)/g, "");
	return [...a.melhorias.map(curto), ...(a.material ? [curto(a.material)] : []), ...a.encantos.map(curto)];
}

/** Nome do item sob encomenda: "Espada longa (Certeira, Adamante, Flamejante)". */
export const nomeComAprim = (nome, a, cat = catalogo) => (temAprim(a) ? `${nome} (${nomesAprim(a, cat).join(", ")})` : nome);

/**
 * Pré-requisitos que entram junto ao escolher uma entrada (as que faltam). Para "um dos dois"
 * (Deslumbrante), o primeiro; "*" (outra entrada qualquer) não entra sozinho.
 */
export function prereqsParaIncluir(key, a, cat = catalogo) {
	const def = cat?.[key];
	const reais = (def?.prereqs ?? []).filter((p) => p !== "*" && cat[p]);
	const tem = new Set([...a.melhorias, ...a.encantos]);
	if (def?.prereqAlternativo) return reais.some((p) => tem.has(p)) ? [] : reais.slice(0, 1);
	return reais.filter((p) => !tem.has(p));
}

/** Quem depende de uma entrada (sai junto quando ela é tirada). */
export function dependentesDe(key, a, cat = catalogo) {
	return [...a.melhorias, ...a.encantos].filter((k) => {
		const def = cat?.[k];
		const reais = (def?.prereqs ?? []).filter((p) => p !== "*" && cat[p]);
		if (!reais.includes(key)) return false;
		if (!def.prereqAlternativo) return true;
		return !reais.some((p) => p !== key && (a.melhorias.includes(p) || a.encantos.includes(p)));
	});
}

/* ---------------- Fabricação (feita pelo mestre, na compra) ---------------- */

const mesmoNome = (a, b) => normalizar(a) === normalizar(b);
const nomeSimples = (s) => normalizar(s).replace(/\s*\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
const nomeParecido = (a, b) => nomeSimples(a) === nomeSimples(b);
const semGenero = (s) => s.replace(/a\b/g, "o");
const nomeSemGenero = (a, b) => semGenero(nomeSimples(a)) === semGenero(nomeSimples(b));

const ehV14 = () => (game.release?.generation ?? 13) >= 14;

/** Tipo de item do Tormenta20 1.6 (system.upgrades.itemType). */
const TIPO_NATIVO = { arma: "weapon", armadura: "armor", escudo: "shield", esoterico: "esoteric" };
const TIPO_UPGRADE = { melhoria: "improvement", encanto: "enchantment", material: "material" };

/** Entrada do compêndio do sistema com este nome, para este tipo de item (ou nada). */
function acharNativo(def, tipoNativo) {
	const lista = CONFIG.upgradeEffects;
	if (!Array.isArray(lista) || !tipoNativo) return null;
	const tipo = TIPO_UPGRADE[def.tipo];
	const serve = (e) => e.type === tipo && [...(e.itemType ?? [])].includes(tipoNativo);
	for (const comparar of [mesmoNome, nomeParecido, nomeSemGenero]) {
		const achado = lista.find((e) => serve(e) && comparar(e.name, def.nome));
		if (achado) return achado;
	}
	return null;
}

/** "Material Especial", a melhoria do sistema que acompanha o material. */
const melhoriaMaterialNativa = (tipoNativo) =>
	(CONFIG.upgradeEffects ?? []).find((e) => e.type === "improvement" && nomeParecido(e.name, "Material Especial") && [...(e.itemType ?? [])].includes(tipoNativo)) ?? null;

/** Dados do efeito do compêndio, do jeito que o sistema cria ao escolher na ficha. */
async function efeitoNativo(uuid) {
	const doc = await fromUuid(uuid);
	if (!doc) return null;
	const dados = game.items.fromCompendium(doc);
	// o vínculo com o compêndio é o que faz a ficha reconhecer o efeito depois
	dados._stats = { ...(dados._stats ?? {}), compendiumSource: uuid };
	return dados;
}

const MODO_PARA_TIPO = { 0: "custom", 1: "multiply", 2: "add", 3: "downgrade", 4: "upgrade", 5: "override" };
const TIPOS_DE_USO = ["self", "ability", "attack", "consumable", "equipment", "power", "skill", "spell"];

/** Converte o efeito do catálogo (formato do Tormenta20 1.5) para o 1.6. */
function efeitoParaV14(ef) {
	const e = foundry.utils.deepClone(ef);
	const t = e.flags?.tormenta20 ?? {};
	e.system ??= {};
	e.system.changes = (e.changes ?? []).map((c) => ({
		key: c.key,
		value: String(c.value ?? ""),
		type: MODO_PARA_TIPO[Number(c.mode ?? 2)] ?? "add",
		phase: "initial",
		priority: c.priority ?? null
	}));
	delete e.changes;
	const d = e.duration;
	if (d && d.value === undefined) {
		const unidade = ["rounds", "turns", "seconds"].find((u) => typeof d[u] === "number");
		e.duration = unidade ? { value: d[unidade], units: unidade, expiry: "turnStart" } : { value: null, expiry: null };
	}
	// efeito de uso do próprio item fica sem duração (senão some da janela de uso)
	if (t.durationScene && !t.onuse) e.duration = { value: null, units: "rounds", expiry: "sceneEnd" };
	if ("onuse" in t) {
		e.system.onuse = Boolean(t.onuse);
		if (t.onuse) {
			const nomes = typeof t.items === "string" ? t.items.split(/[;,]/).map((s) => s.trim()).filter(Boolean) : [];
			const custo = t.custo === undefined || t.custo === null || t.custo === "" ? null : Number(t.custo);
			e.system.abilityUse = {
				automatic: !e.disabled,
				aumenta: Boolean(t.aumenta),
				custo: Number.isFinite(custo) ? custo : null,
				names: nomes,
				types: TIPOS_DE_USO.filter((k) => t[k])
			};
			e.disabled = true; // no 1.6, "automático" é o que antes era "não suspenso"
		}
	}
	// o cartão do chat do 1.6 lê a descrição como um elemento só
	if (typeof e.description === "string" && (e.description.match(/<p>/g) ?? []).length > 1) e.description = `<div>${e.description}</div>`;
	for (const k of ["onuse", "durationScene", "items", "custo", "aumenta", ...TIPOS_DE_USO]) delete e.flags?.tormenta20?.[k];
	return e;
}

/** Efeitos do catálogo para esta categoria, com o nome do item e prontos para a versão do sistema. */
function efeitosDoCatalogo(def, categoria, nomeItem, origem) {
	const lista = def.efeitos?.[categoria] ?? Object.values(def.efeitos ?? {})[0] ?? [];
	const texto = JSON.stringify(lista).replaceAll("{item}", nomeItem.replace(/["\\]/g, ""));
	return JSON.parse(texto).map((ef) => {
		const e = ehV14() ? efeitoParaV14(ef) : ef;
		if (origem) e.origin = origem;
		return e;
	});
}

/* Integração opcional: T20 Hayd — Itens Superiores e Mágicos */
const HAYD = "t20-hayd-itens";

/** API do t20-hayd-itens, se ele estiver ativo e tiver a montagem em lote; senão, null. */
function apiHayd() {
	const mod = game.modules.get(HAYD);
	if (!mod?.active) return null;
	const api = mod.api ?? globalThis.t20HaydItens;
	return typeof api?.efeitos?.montarDadosAprimorados === "function" && typeof api?.catalogo?.obterEntrada === "function" ? api : null;
}

/** Monta pelo Hayd; null se alguma entrada não existir na versão dele instalada. */
function montarPeloHayd(api, dados, escolhidas, { ator, precoFinal, magico }) {
	const materiais = api.catalogo.obterMateriais?.() ?? {};
	const existe = ({ key, material }) => (material ? Boolean(materiais[key]) : Boolean(api.catalogo.obterEntrada(key)));
	if (!escolhidas.every(existe)) return null;
	const entradas = escolhidas.map(({ key, material }) => (material ? { key, tipo: "material" } : { key }));
	const pronto = api.efeitos.montarDadosAprimorados(dados, entradas, { precoFinal, ator });
	if (magico) foundry.utils.setProperty(pronto, `flags.${HAYD}.magico`, true);
	return pronto;
}

/**
 * Dados do item sob encomenda, prontos para criar na ficha com { keepId: true }: nome com os
 * aprimoramentos, preço de tabela e os efeitos (do Hayd, do compêndio do sistema ou do catálogo).
 * @param {Item} doc   item base (do compêndio ou do mundo)
 * @param {object} dados  dados do item base (toObject(), já com qtd); é alterado e devolvido
 * @param {object} a   { melhorias, material, encantos }
 * @param {Actor} [ator]  quem vai receber (origem dos efeitos)
 */
export async function fabricar(doc, dados, a, ator = null) {
	const cat = await carregarAprimoramentos();
	const categoria = categoriaDoItem(doc);
	const tipoNativo = TIPO_NATIVO[categoria];
	const preco = precoComAprim(doc, a, cat).total;
	dados._id ??= foundry.utils.randomID();
	const nomeBase = dados.name;
	// pré-requisitos antes de quem depende deles (a ordem importa para a substituição: Certeira → Pungente)
	const ordem = (lista) => {
		const saida = [];
		const visitar = (k) => {
			if (saida.includes(k) || !lista.includes(k)) return;
			for (const p of cat[k]?.prereqs ?? []) visitar(p);
			saida.push(k);
		};
		lista.forEach(visitar);
		return saida;
	};
	const escolhidas = [
		...ordem(a.melhorias).map((key) => ({ key })),
		...(a.material ? [{ key: a.material, material: true }] : []),
		...ordem(a.encantos).map((key) => ({ key }))
	];

	const hayd = apiHayd();
	if (hayd) {
		try {
			const pronto = montarPeloHayd(hayd, dados, escolhidas, { ator, precoFinal: preco, magico: a.encantos.length > 0 });
			if (pronto) {
				pronto.name = nomeComAprim(nomeBase, a, cat);
				return pronto;
			}
		} catch (err) {
			console.warn(`${MODULE_ID} | o t20-hayd-itens não montou ${nomeBase}; usando as automações do próprio módulo`, err);
		}
	}

	const usarNativo = ehV14() && Array.isArray(CONFIG.upgradeEffects) && foundry.utils.hasProperty(dados, "system.upgrades");
	const origem = ator ? `${ator.uuid}.Item.${dados._id}` : null;
	const upgrades = { improvement: new Set(), material: new Set(), enchantment: new Set() };
	/** key → efeitos do catálogo (para a substituição: Atroz no lugar de Cruel) */
	const doCatalogo = new Map();
	const efeitos = [];
	for (const { key, material } of escolhidas) {
		const def = cat[key];
		const nativo = usarNativo ? acharNativo(def, tipoNativo) : null;
		if (nativo) {
			const ef = await efeitoNativo(nativo.uuid);
			if (ef) {
				upgrades[nativo.type]?.add(nativo.uuid);
				efeitos.push(ef);
				if (material) {
					const mm = melhoriaMaterialNativa(tipoNativo);
					const efm = mm && !upgrades.improvement.has(mm.uuid) ? await efeitoNativo(mm.uuid) : null;
					if (efm) {
						upgrades.improvement.add(mm.uuid);
						efeitos.push(efm);
					}
				}
				continue;
			}
		}
		doCatalogo.set(key, efeitosDoCatalogo(def, material ? varianteMaterial(doc) : categoria, nomeBase, origem));
		// os bônus não acumulam: quem substitui (Atroz, Pungente...) tira os efeitos do substituído
		for (const k of def.substitui ?? []) doCatalogo.delete(k);
	}
	for (const lista of doCatalogo.values()) efeitos.push(...lista);

	dados.effects = [...(dados.effects ?? []), ...efeitos];
	if (usarNativo) {
		const u = dados.system.upgrades;
		u.itemType = [...new Set([...(u.itemType ?? []), tipoNativo])];
		for (const [tipo, uuids] of Object.entries(upgrades)) {
			if (uuids.size) u[tipo] = [...new Set([...(u[tipo] ?? []), ...uuids])];
		}
	}
	dados.name = nomeComAprim(nomeBase, a, cat);
	dados.system.preco = preco;
	foundry.utils.setProperty(dados, `flags.${MODULE_ID}.aprimoramentos`, a);
	return dados;
}
