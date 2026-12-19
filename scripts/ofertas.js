/**
 * Ofertas de um mercador (o que ele vende e por quanto) e preços de compra dos itens dos jogadores.
 * Usado tanto pela janela da loja quanto pelo mestre ao validar as transações.
 */
import { TIPOS_FISICOS, categoriaGenerica, tipoDaCategoria } from "./catalogo.js";
import { normalizar, paraTC, qtdItem } from "./comum.js";
import {
	aprimoramentosCarregados, categoriaDoItem, chaveAprim, lerAprim, nomeComAprim, precoComAprim, problemasAprim, temAprim
} from "./aprimoramentos.js";

/** Chave de uma linha do carrinho: o uuid do item e, sob encomenda, os aprimoramentos. */
export const chaveLinha = (uuid, aprim) => (temAprim(aprim) ? `${uuid}#${chaveAprim(aprim)}` : uuid);

/**
 * Preço de tabela de UMA unidade de um item de inventário, em T$. Itens que no compêndio vêm em
 * pacote (flechas ×20) têm o preço do pacote; aqui ele é dividido pelo tamanho do pacote.
 */
export function precoUnitario(item, catalogo) {
	const preco = Number(item.system?.preco) || 0;
	const ref = catalogo.porNome.get(normalizar(item.name));
	if (ref && ref.pacote > 1 && Math.abs(Number(ref.doc.system.preco) - preco) < 1e-6) return preco / ref.pacote;
	return preco;
}

/** Item do estoque do mercador (inventário do ator)? Devolve o id do item ou null. */
export function idEstoque(loja, uuid) {
	const prefixo = `${loja.uuid}.Item.`;
	return uuid?.startsWith(prefixo) ? uuid.slice(prefixo.length) : null;
}

/** Itens do inventário do mercador que estão à venda (físicos, com preço e quantidade). */
export function itensEstoque(loja) {
	return loja.items.filter((i) => TIPOS_FISICOS.has(i.type) && Number(i.system?.preco) > 0 && qtdItem(i) > 0);
}

/**
 * Oferta de um item do inventário do mercador. Itens que no compêndio vêm em pacote (munições ×20)
 * são vendidos em pacotes também: preço e estoque contam pacotes, e cada compra entrega o pacote inteiro.
 * Com menos unidades que um pacote, o que sobra vira um lote só, pelo preço proporcional.
 */
function ofertaEstoque(item, cfg, catalogo) {
	const ref = catalogo.porNome.get(normalizar(item.name));
	const categoria = ref?.categoria ?? categoriaGenerica(item) ?? "Equipamento de aventura";
	const unidades = qtdItem(item);
	const pacote = ref?.pacote > 1 ? Math.max(1, Math.min(ref.pacote, unidades)) : 1;
	return {
		uuid: item.uuid, doc: item, nome: item.name, img: item.img,
		categoria, tipo: tipoDaCategoria(categoria),
		precoTC: paraTC(precoUnitario(item, catalogo) * pacote * cfg.margem / 100),
		pacote,
		estoque: Math.floor(unidades / pacote),
		origem: "estoque",
		chave: item.uuid
	};
}

/** Texto do estoque de uma oferta ("3" ou "3 pacotes"). */
export const textoEstoque = (oferta) =>
	oferta.pacote > 1 ? `${oferta.estoque} ${oferta.estoque === 1 ? "pacote" : "pacotes"}` : `${oferta.estoque}`;

function ofertaCatalogo(entrada, cfg) {
	return {
		uuid: entrada.uuid, doc: entrada.doc, nome: entrada.doc.name, img: entrada.doc.img,
		categoria: entrada.categoria, tipo: entrada.tipo,
		precoTC: paraTC(Number(entrada.doc.system.preco) * cfg.margem / 100),
		pacote: entrada.pacote,
		estoque: null,
		fonte: entrada.fonte,
		origem: "catalogo",
		chave: entrada.uuid,
		/** recebe melhorias/encantos sob encomenda? */
		encomenda: !!categoriaDoItem(entrada.doc) && (cfg.melhorias || cfg.encantos)
	};
}

/** Tudo o que o mercador vende: estoque próprio primeiro, depois o catálogo das categorias escolhidas (sem os itens tirados da loja). */
export function listarOfertas(loja, cfg, catalogo) {
	const categorias = new Set(cfg.categorias);
	const ocultos = new Set(cfg.ocultos);
	return [
		...itensEstoque(loja).filter((i) => !ocultos.has(i.uuid)).map((i) => ofertaEstoque(i, cfg, catalogo)),
		...catalogo.itens.filter((e) => categorias.has(e.categoria) && !ocultos.has(e.uuid)).map((e) => ofertaCatalogo(e, cfg))
	];
}

/**
 * Uma oferta pelo uuid (null se o mercador não vende esse item). Com `aprim`, o item sob encomenda:
 * só do catálogo, com uma configuração válida, pelo preço de tabela com os aprimoramentos.
 */
export function resolverOferta(loja, cfg, catalogo, uuid, aprim = null) {
	const base = ofertaBase(loja, cfg, catalogo, uuid);
	if (!base || !temAprim(aprim)) return base;
	const cat = aprimoramentosCarregados();
	if (base.origem !== "catalogo" || !base.encomenda || !cat) return null;
	if (problemasAprim(base.doc, aprim, cfg, cat).length) return null;
	const preco = precoComAprim(base.doc, aprim, cat);
	return {
		...base,
		nome: nomeComAprim(base.nome, aprim, cat),
		precoTC: paraTC(preco.total * cfg.margem / 100),
		precoTabela: preco,
		pacote: 1,
		aprim,
		chave: chaveLinha(uuid, aprim)
	};
}

function ofertaBase(loja, cfg, catalogo, uuid) {
	if (cfg.ocultos.includes(uuid)) return null;
	const id = idEstoque(loja, uuid);
	if (id) {
		const item = loja.items.get(id);
		return item && itensEstoque(loja).includes(item) ? ofertaEstoque(item, cfg, catalogo) : null;
	}
	const entrada = catalogo.porUuid.get(uuid);
	return entrada && cfg.categorias.includes(entrada.categoria) ? ofertaCatalogo(entrada, cfg) : null;
}

/** Itens do jogador que o mercador aceita comprar, com o preço por unidade (TC). */
export function itensVendaveis(ator, cfg, catalogo) {
	if (!ator) return [];
	return ator.items
		.filter((i) => TIPOS_FISICOS.has(i.type) && Number(i.system?.preco) > 0 && qtdItem(i) > 0)
		.map((item) => ({ item, precoTC: paraTC(precoUnitario(item, catalogo) * cfg.taxaCompra / 100) }))
		.filter((v) => v.precoTC > 0)
		.sort((a, b) => a.item.name.localeCompare(b.item.name, "pt-BR"));
}

/** Total de um carrinho: { linhas, subtotal, desconto, total } (valores em TC). */
export function totalCarrinho(loja, cfg, catalogo, carrinho, descontoPct) {
	const linhas = [];
	for (const { uuid, qtd, aprim } of carrinho.itens) {
		const oferta = resolverOferta(loja, cfg, catalogo, uuid, lerAprim(aprim, aprimoramentosCarregados()));
		if (oferta) linhas.push({ oferta, qtd, totalTC: oferta.precoTC * qtd });
	}
	const subtotal = linhas.reduce((t, l) => t + l.totalTC, 0);
	const desconto = Math.round(subtotal * descontoPct / 100);
	return { linhas, subtotal, desconto, total: subtotal - desconto };
}
