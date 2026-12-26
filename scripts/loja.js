/**
 * Janela da loja do mercador: comprar (com carrinho), vender (sacola de venda) e, para o mestre,
 * os carrinhos dos jogadores (com desconto) e a configuração do mercador.
 */
import { ESTRUTURA_LOJA, PERFIS, carregarCatalogo, fichaItem } from "./catalogo.js";
import {
	MODULE_ID, carrinhoDe, carteiraTC, chaveLoja, descontoDe, ehMercador, formatarTC, lerConfig,
	normalizar, paraTC, qtdItem, salvarCarrinho
} from "./comum.js";
import { chaveLinha, idEstoque, itensVendaveis, listarOfertas, resolverOferta, textoEstoque, totalCarrinho } from "./ofertas.js";
import {
	MAX_ENCANTOS, MAX_MELHORIAS, aprimVazio, aprimoramentosCarregados, dependentesDe, nomeComAprim, opcoesDoItem,
	precoComAprim, precoMaterial, prereqsParaIncluir, problemasAprim, qtdMelhorias, temAprim
} from "./aprimoramentos.js";
import { pedir } from "./transacoes.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TPL = `modules/${MODULE_ID}/templates`;

/** Abre (ou traz para frente) a loja de um ator mercador. */
export function abrirLoja(doc) {
	const loja = doc?.actor ?? doc;
	if (!loja) return null;
	if (!ehMercador(loja) && !game.user.isGM) {
		ui.notifications.warn(`${loja.name} não é um mercador.`);
		return null;
	}
	const id = `t20-mercador-${chaveLoja(loja)}`;
	const existente = foundry.applications.instances.get(id);
	if (existente) {
		existente.render({ force: true });
		existente.bringToFront?.();
		return existente;
	}
	return new LojaMercador(loja, { id }).render({ force: true });
}

/** Abre a loja já na tela de configuração (mestre). */
export function configurarLoja(doc) {
	const app = abrirLoja(doc);
	if (app) {
		app.modo = "config";
		app.render();
	}
	return app;
}

export class LojaMercador extends HandlebarsApplicationMixin(ApplicationV2) {
	constructor(loja, options = {}) {
		super(options);
		this.lojaUuid = loja.uuid;
		this._loja = loja;
		this.modo = ehMercador(loja) ? "comprar" : "config";
		this.tipo = null;
		this.categoria = null;
		this.foco = null;
		this.filtro = "";
		/** Venda em montagem: id do item → quantidade. */
		this.sacola = new Map();
		this.atorUuid = null;
		this.ocupado = false;
		/** O slideout do carrinho está aberto? */
		this.carrinhoAberto = false;
		/** Item sob encomenda em montagem: { uuid, aprim: { melhorias, material, encantos } } ou null. */
		this.encomenda = null;
		this.filtroEncomenda = "";
		/** Aba do configurador: melhoria, material ou encanto. */
		this.abaEncomenda = "melhoria";
		/** Abrir o slideout com animação no próximo render. */
		this._animarEncomenda = false;
		this._html = new Map();
	}

	static DEFAULT_OPTIONS = {
		classes: ["t20-mercador"],
		tag: "div",
		window: { icon: "fa-solid fa-store", resizable: true },
		position: { width: 1000, height: 740 },
		actions: {
			modo: LojaMercador.#modo,
			tipo: LojaMercador.#tipo,
			categoria: LojaMercador.#categoria,
			focar: LojaMercador.#focar,
			carrinho: LojaMercador.#carrinho,
			esvaziar: LojaMercador.#esvaziar,
			removerItem: LojaMercador.#removerItem,
			abrirCarrinho: LojaMercador.#abrirCarrinho,
			fecharCarrinho: LojaMercador.#fecharCarrinho,
			finalizar: LojaMercador.#finalizar,
			sacola: LojaMercador.#sacola,
			sacolaTudo: LojaMercador.#sacolaTudo,
			limparSacola: LojaMercador.#limparSacola,
			vender: LojaMercador.#vender,
			escolherImagem: LojaMercador.#escolherImagem,
			perfil: LojaMercador.#perfil,
			salvarConfig: LojaMercador.#salvarConfig,
			ocultarItem: LojaMercador.#ocultarItem,
			restaurarItem: LojaMercador.#restaurarItem,
			restaurarTodos: LojaMercador.#restaurarTodos,
			abrirFicha: LojaMercador.#abrirFicha,
			encomendar: LojaMercador.#encomendar,
			fecharEncomenda: LojaMercador.#fecharEncomenda,
			alternarAprim: LojaMercador.#alternarAprim,
			limparEncomenda: LojaMercador.#limparEncomenda,
			abaEncomenda: LojaMercador.#abaEncomenda,
			adicionarEncomenda: LojaMercador.#adicionarEncomenda
		}
	};

	static PARTS = {
		main: {
			template: `${TPL}/loja.hbs`,
			scrollable: [".mc-lista", ".mc-info", ".mc-config", ".mc-carrinhos-lista", ".mc-carrinho-itens", ".mc-encomenda-lista", ".mc-encomenda-escolhas"]
		}
	};

	/** O ator do mercador (relido pelo uuid: o ator sintético de um token pode ser recriado). */
	get loja() {
		const atual = fromUuidSync(this.lojaUuid);
		if (atual) this._loja = atual;
		return this._loja;
	}

	get title() {
		return lerConfig(this.loja).nome;
	}

	get cfg() {
		return lerConfig(this.loja);
	}

	/* ---------------- Comprador ---------------- */

	/** Personagens com que este usuário pode negociar. */
	candidatos() {
		const naoMercador = (a) => a && a !== this.loja && a.uuid !== this.loja.uuid && !ehMercador(a);
		if (game.user.isGM) {
			return game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner && naoMercador(a));
		}
		const lista = game.actors.filter((a) => a.isOwner && naoMercador(a));
		// personagens primeiro
		return lista.sort((a, b) => (a.type === "character" ? 0 : 1) - (b.type === "character" ? 0 : 1) || a.name.localeCompare(b.name, "pt-BR"));
	}

	get comprador() {
		const candidatos = this.candidatos();
		const valido = (uuid) => candidatos.find((a) => a.uuid === uuid);
		const escolhido = valido(this.atorUuid)
			?? valido(carrinhoDe(game.user, this.loja).ator)
			?? valido(game.user.character?.uuid)
			?? canvas?.tokens?.controlled?.map((t) => t.actor).find((a) => valido(a?.uuid))
			?? candidatos[0]
			?? null;
		this.atorUuid = escolhido?.uuid ?? null;
		return escolhido;
	}

	/* ---------------- Contexto ---------------- */

	async _prepareContext() {
		const cfg = this.cfg;
		const gm = game.user.isGM;
		if (!cfg.ativo && !gm) return { fechada: true, cfg };
		if (!cfg.ativo) this.modo = "config";
		if (this.modo === "vender" && !cfg.compra) this.modo = "comprar";
		const catalogo = await carregarCatalogo();
		const ator = this.comprador;
		const carteira = ator ? carteiraTC(ator) : 0;
		const ctx = {
			cfg, gm,
			modo: this.modo,
			comprar: this.modo === "comprar",
			vender: this.modo === "vender",
			config: this.modo === "config",
			abas: [
				{ id: "comprar", nome: "Comprar", icone: "fa-solid fa-cart-shopping", mostrar: cfg.ativo },
				{ id: "vender", nome: "Vender", icone: "fa-solid fa-hand-holding-dollar", mostrar: cfg.ativo && cfg.compra },
				{ id: "config", nome: "Configurar", icone: "fa-solid fa-gear", mostrar: gm }
			].filter((a) => a.mostrar).map((a) => ({ ...a, selecionado: a.id === this.modo })),
			comprador: ator ? { uuid: ator.uuid, nome: ator.name, img: ator.img } : null,
			candidatos: this.candidatos().map((a) => ({ uuid: a.uuid, nome: a.name, selecionado: a.uuid === ator?.uuid })),
			carteira: formatarTC(carteira),
			filtro: this.filtro,
			ocupado: this.ocupado
		};
		if (this.modo === "config") Object.assign(ctx, this.#ctxConfig(cfg, catalogo));
		else if (this.modo === "vender") Object.assign(ctx, await this.#ctxVender(cfg, catalogo, ator, carteira));
		else Object.assign(ctx, await this.#ctxComprar(cfg, catalogo, ator, carteira));
		return ctx;
	}

	async #ctxComprar(cfg, catalogo, ator, carteira) {
		const ofertas = listarOfertas(this.loja, cfg, catalogo);
		const carrinho = carrinhoDe(game.user, this.loja);
		const desconto = descontoDe(this.loja, game.user.id);
		const conta = totalCarrinho(this.loja, cfg, catalogo, carrinho, desconto);
		// quantidade por item base (todas as versões) e por linha (o item comum é a linha com chave = uuid)
		const noCarrinho = new Map();
		for (const i of carrinho.itens) noCarrinho.set(i.uuid, (noCarrinho.get(i.uuid) ?? 0) + i.qtd);
		const porChave = new Map(carrinho.itens.map((i) => [chaveLinha(i.uuid, i.aprim), i.qtd]));
		const disponivel = carteira - conta.total;

		// tipo → categorias com itens (o estoque próprio entra em "Estoque do mercador")
		const temEstoque = ofertas.some((o) => o.origem === "estoque");
		const presentes = new Set(ofertas.filter((o) => o.origem === "catalogo").map((o) => o.categoria));
		const tipos = [
			...(temEstoque ? [{ tipo: "Estoque do mercador", categorias: [] }] : []),
			...ESTRUTURA_LOJA.map((t) => ({ ...t, categorias: t.categorias.filter((c) => presentes.has(c)) })).filter((t) => t.categorias.length)
		];
		const tipo = tipos.find((t) => t.tipo === this.tipo) ?? tipos[0];
		this.tipo = tipo?.tipo ?? null;
		if (tipo && tipo.categorias.length && !tipo.categorias.includes(this.categoria)) this.categoria = tipo.categorias[0];
		const naAba = this.tipo === "Estoque do mercador"
			? (o) => o.origem === "estoque"
			: (o) => o.origem === "catalogo" && o.categoria === this.categoria;

		// todos os itens viram cards: os de fora da categoria aberta só aparecem na busca (ver _onRender).
		// Já saem do template escondidos ou não, para a rolagem da lista ser restaurada no lugar certo.
		const termo = normalizar(this.filtro);
		const cards = ofertas.map((o) => {
			const fora = !naAba(o);
			const f = fichaItem(o.doc);
			const qtd = noCarrinho.get(o.uuid) ?? 0;
			const busca = `${o.nome} ${f.sub} ${o.categoria}`;
			const extras = [
				o.pacote > 1 ? `pacote ×${o.pacote}` : "",
				o.estoque !== null ? `estoque ${textoEstoque(o)}` : "",
				f.sub
			];
			return {
				uuid: o.uuid, nome: o.nome, img: o.img, qtd,
				sub: [formatarTC(o.precoTC), ...extras].filter(Boolean).join(" · "),
				caro: o.precoTC > disponivel && !qtd,
				esgotado: o.estoque !== null && qtd >= o.estoque,
				foco: o.uuid === this.foco,
				fora, busca,
				oculto: termo ? !normalizar(busca).includes(termo) : fora
			};
		});

		let info = null;
		const foco = this.foco ? resolverOferta(this.loja, cfg, catalogo, this.foco) : null;
		if (foco) {
			const f = fichaItem(foco.doc);
			const qtd = porChave.get(foco.uuid) ?? 0;
			const precoTabela = Number(foco.doc.system?.preco) || 0;
			info = {
				uuid: foco.uuid, nome: foco.nome, img: foco.img,
				preco: formatarTC(foco.precoTC),
				pacote: foco.pacote > 1 ? foco.pacote : null,
				estoque: foco.estoque !== null ? textoEstoque(foco) : null,
				qtd,
				podeAdicionar: foco.precoTC <= disponivel && (foco.estoque === null || qtd < foco.estoque),
				motivo: foco.estoque !== null && qtd >= foco.estoque ? "Sem mais unidades em estoque" : "Tibares insuficientes",
				podeRemover: qtd > 0,
				origemEstoque: foco.origem === "estoque",
				stats: [
					...(cfg.margem !== 100 && foco.origem === "catalogo" ? [{ rotulo: "Preço de tabela", valor: formatarTC(Math.round(precoTabela * 10)) }] : []),
					...(foco.fonte ? [{ rotulo: "Fonte", valor: foco.fonte }] : []),
					...f.stats.map(([rotulo, valor]) => ({ rotulo, valor }))
				],
				descricao: await this.#descricao(foco.doc),
				podeEncomendar: !!foco.encomenda && !!aprimoramentosCarregados()
			};
		}
		if (this.encomenda && this.encomenda.uuid !== foco?.uuid) this.encomenda = null;

		return {
			tipos: tipos.map((t) => ({ nome: t.tipo, selecionado: t.tipo === this.tipo })),
			categorias: this.tipo === "Estoque do mercador" ? [] : (tipo?.categorias ?? []).map((c) => ({
				nome: c, selecionado: c === this.categoria,
				qtd: ofertas.filter((o) => o.origem === "catalogo" && o.categoria === c).length
			})),
			cards,
			semItens: !ofertas.length,
			info,
			carrinho: conta.linhas.map((l) => ({
				uuid: l.oferta.uuid, chave: l.oferta.chave, nome: l.oferta.nome, img: l.oferta.img, qtd: l.qtd,
				encomenda: !!l.oferta.aprim,
				preco: l.oferta.pacote > 1 ? `${formatarTC(l.oferta.precoTC)} o pacote com ${l.oferta.pacote}` : `${formatarTC(l.oferta.precoTC)} cada`,
				estoque: l.oferta.estoque !== null ? textoEstoque(l.oferta) : null,
				total: formatarTC(l.totalTC),
				podeMais: l.oferta.precoTC <= disponivel && (l.oferta.estoque === null || l.qtd < l.oferta.estoque)
			})),
			qtdCarrinho: conta.linhas.reduce((t, l) => t + l.qtd, 0),
			carrinhoAberto: this.carrinhoAberto,
			encomenda: this.encomenda && foco?.encomenda ? this.#ctxEncomenda(foco, cfg, catalogo, disponivel) : null,
			encomendaAberta: !this._animarEncomenda,
			removidos: carrinho.itens.length - conta.linhas.length,
			desconto,
			subtotal: formatarTC(conta.subtotal),
			valorDesconto: formatarTC(conta.desconto),
			total: formatarTC(conta.total),
			restante: formatarTC(disponivel),
			negativo: disponivel < 0,
			totalTC: conta.total,
			podeFinalizar: !!ator && conta.linhas.length > 0 && disponivel >= 0 && !this.ocupado,
			carrinhosJogadores: game.user.isGM ? this.#carrinhosJogadores(cfg, catalogo) : null
		};
	}

	/**
	 * Configurador do item sob encomenda (slideout): abas por tipo, as opções da aba à esquerda e,
	 * à direita, o item como está, com as escolhas e o preço.
	 */
	#ctxEncomenda(foco, cfg, catalogo, disponivel) {
		const cat = aprimoramentosCarregados();
		const a = this.encomenda.aprim;
		const op = opcoesDoItem(foco.doc, cat);
		const escolhidas = new Set([...a.melhorias, ...a.encantos]);
		const conflitos = new Set([...escolhidas].flatMap((k) => cat[k]?.conflita ?? []));
		// a incompatibilidade nem sempre vem dos dois lados: confere a escolha e a opção
		const conflita = (key) => conflitos.has(key) || (cat[key]?.conflita ?? []).some((c) => escolhidas.has(c));
		const nMel = qtdMelhorias(a);
		const nomePre = (def) => (def.prereqs ?? []).map((p) => (p === "*" ? "outro do mesmo tipo" : cat[p]?.nome ?? p)).join(def.prereqAlternativo ? " ou " : ", ");

		const abas = [
			cfg.melhorias && { id: "melhoria", nome: "Melhorias", icone: "fa-solid fa-hammer", contador: `${nMel}/${MAX_MELHORIAS}`, lista: op.melhorias },
			cfg.melhorias && op.materiais.length && { id: "material", nome: "Material especial", icone: "fa-solid fa-gem", contador: a.material ? "1" : "", lista: op.materiais },
			cfg.encantos && { id: "encanto", nome: "Encantos", icone: "fa-solid fa-wand-sparkles", contador: `${a.encantos.length}/${MAX_ENCANTOS}`, lista: op.encantos }
		].filter(Boolean);
		if (!abas.some((x) => x.id === this.abaEncomenda)) this.abaEncomenda = abas[0]?.id ?? null;
		const aba = abas.find((x) => x.id === this.abaEncomenda);

		const opcao = ({ key, def }) => {
			const tipo = aba.id;
			const marcada = tipo === "material" ? a.material === key : escolhidas.has(key);
			// quantas a escolha somaria (com os pré-requisitos que entram junto)
			const soma = tipo === "material" ? (a.material ? 0 : 1) : 1 + prereqsParaIncluir(key, a, cat).length;
			let motivo = "";
			if (!marcada) {
				if (tipo !== "material" && conflita(key)) motivo = "Incompatível com o que já foi escolhido";
				else if (tipo !== "encanto" && nMel + soma > MAX_MELHORIAS) motivo = `Limite de ${MAX_MELHORIAS} melhorias (o material conta como uma)`;
				else if (tipo === "encanto" && a.encantos.length + soma > MAX_ENCANTOS) motivo = `Limite de ${MAX_ENCANTOS} encantos`;
			}
			const preco = tipo === "material" ? precoMaterial(def, foco.doc) : 0;
			return {
				tipo, key, nome: def.nome, fonte: def.fonte ?? "", beneficio: def.beneficio || "Sem descrição.",
				marcada, bloqueada: !!motivo, motivo,
				pre: def.prereqs?.length ? nomePre(def) : "",
				preco: preco ? `+${formatarTC(paraTC(preco))}` : "",
				busca: `${def.nome} ${def.beneficio ?? ""} ${def.fonte ?? ""}`
			};
		};
		const escolha = (tipo, key) => ({ tipo, key, nome: cat[key]?.nome ?? key, beneficio: cat[key]?.beneficio ?? "" });

		const preco = precoComAprim(foco.doc, a, cat);
		const problemas = problemasAprim(foco.doc, a, cfg, cat);
		const oferta = temAprim(a) && !problemas.length ? resolverOferta(this.loja, cfg, catalogo, foco.uuid, a) : null;
		const precoTC = paraTC(preco.total * cfg.margem / 100);
		const linha = (rotulo, valor) => ({ rotulo, valor: formatarTC(paraTC(valor)) });
		return {
			nome: nomeComAprim(foco.nome, a, cat),
			img: foco.img,
			abas: abas.map((x) => ({ id: x.id, nome: x.nome, icone: x.icone, contador: x.contador, selecionada: x.id === aba?.id })),
			opcoes: aba ? aba.lista.map(opcao) : [],
			filtro: this.filtroEncomenda,
			grupos: [
				{ titulo: `Melhorias (${a.melhorias.length})`, itens: a.melhorias.map((k) => escolha("melhoria", k)) },
				{ titulo: "Material especial", itens: a.material ? [escolha("material", a.material)] : [] },
				{ titulo: `Encantos (${a.encantos.length})`, itens: a.encantos.map((k) => escolha("encanto", k)) }
			].filter((g) => g.itens.length),
			escolhidas: !!temAprim(a),
			linhas: [
				linha("Item base", preco.base),
				...(nMel ? [linha(`${nMel} ${nMel > 1 ? "melhorias" : "melhoria"}`, preco.melhorias)] : []),
				...(a.material ? [linha(`Material: ${cat[a.material]?.nome}`, preco.material)] : []),
				...(a.encantos.length ? [linha(`${a.encantos.length} ${a.encantos.length > 1 ? "encantos" : "encanto"}`, preco.encantos)] : []),
				...(cfg.margem !== 100 ? [linha("Preço de tabela", preco.total), { rotulo: "Margem do mercador", valor: `${cfg.margem}%` }] : [])
			],
			total: formatarTC(precoTC),
			carteira: formatarTC(disponivel),
			problemas,
			caro: !!oferta && precoTC > disponivel,
			podeAdicionar: !!oferta && precoTC <= disponivel && !this.ocupado
		};
	}

	/** Mestre: carrinhos dos jogadores nesta loja, com o campo de desconto. */
	#carrinhosJogadores(cfg, catalogo) {
		return game.users.filter((u) => !u.isGM).map((u) => {
			const carrinho = carrinhoDe(u, this.loja);
			const desconto = descontoDe(this.loja, u.id);
			if (!carrinho.itens.length && !u.active && !desconto) return null;
			const conta = totalCarrinho(this.loja, cfg, catalogo, carrinho, desconto);
			const ator = carrinho.ator ? fromUuidSync(carrinho.ator) : u.character;
			const carteira = ator ? carteiraTC(ator) : null;
			return {
				id: u.id, nome: u.name, cor: u.color?.css ?? u.color, ativo: u.active,
				ator: ator?.name ?? "—",
				itens: conta.linhas.map((l) => `${l.oferta.nome}${l.qtd > 1 ? ` ×${l.qtd}` : ""}`).join(", "),
				vazio: !conta.linhas.length,
				desconto,
				subtotal: formatarTC(conta.subtotal),
				total: formatarTC(conta.total),
				carteira: carteira === null ? "—" : formatarTC(carteira),
				semDinheiro: carteira !== null && carteira < conta.total
			};
		}).filter(Boolean);
	}

	async #ctxVender(cfg, catalogo, ator, carteira) {
		const vendaveis = itensVendaveis(ator, cfg, catalogo);
		const porId = new Map(vendaveis.map((v) => [v.item.id, v]));
		// tira da sacola o que não existe mais (ou passou da quantidade)
		for (const [id, n] of this.sacola) {
			const v = porId.get(id);
			if (!v) this.sacola.delete(id);
			else if (n > qtdItem(v.item)) this.sacola.set(id, qtdItem(v.item));
		}
		const cards = vendaveis.map(({ item, precoTC }) => {
			const f = fichaItem(item);
			const tem = qtdItem(item);
			const qtd = this.sacola.get(item.id) ?? 0;
			const equipado = !!item.system?.equipado;
			return {
				id: item.id, nome: item.name, img: item.img, qtd, tem,
				sub: [`${formatarTC(precoTC)} cada`, tem > 1 ? `tem ${tem}` : "", equipado ? "equipado" : "", f.sub].filter(Boolean).join(" · "),
				foco: item.id === this.foco,
				busca: `${item.name} ${f.sub}`
			};
		});
		const total = [...this.sacola].reduce((t, [id, n]) => t + (porId.get(id)?.precoTC ?? 0) * n, 0);
		let info = null;
		const v = porId.get(this.foco);
		if (v) {
			const f = fichaItem(v.item);
			const qtd = this.sacola.get(v.item.id) ?? 0;
			info = {
				id: v.item.id, nome: v.item.name, img: v.item.img,
				preco: formatarTC(v.precoTC),
				tem: qtdItem(v.item),
				multiplo: qtdItem(v.item) > 1,
				qtd,
				podeAdicionar: qtd < qtdItem(v.item),
				podeRemover: qtd > 0,
				equipado: !!v.item.system?.equipado,
				stats: [
					{ rotulo: "Preço de tabela", valor: formatarTC(Math.round((Number(v.item.system.preco) || 0) * 10)) },
					...f.stats.map(([rotulo, valor]) => ({ rotulo, valor }))
				],
				descricao: await this.#descricao(v.item)
			};
		}
		const itensSacola = [...this.sacola].filter(([, n]) => n > 0).map(([id, n]) => {
			const vv = porId.get(id);
			return { id, nome: vv.item.name, qtd: n, multiplo: n > 1, total: formatarTC(vv.precoTC * n) };
		});
		return {
			cards, info,
			semItens: !vendaveis.length,
			sacola: itensSacola,
			totalVenda: formatarTC(total),
			totalTC: total,
			depois: formatarTC(carteira + total),
			taxa: cfg.taxaCompra,
			podeVender: !!ator && itensSacola.length > 0 && !this.ocupado
		};
	}

	#ctxConfig(cfg, catalogo) {
		const marcadas = new Set(cfg.categorias);
		return {
			ocultos: cfg.ocultos.map((uuid) => this.#itemOculto(uuid, catalogo))
				.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
			grupos: ESTRUTURA_LOJA.map((t) => ({
				tipo: t.tipo,
				categorias: t.categorias.map((c) => ({ nome: c, marcada: marcadas.has(c) }))
			})),
			perfis: PERFIS.map((p) => ({ id: p.id, nome: p.nome, icone: p.icone })),
			ator: this.loja.name,
			sintetico: this.loja.isToken,
			jogadoresVeem: (this.#atorBase().ownership?.default ?? 0) >= CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED,
			suplementos: game.settings.get(MODULE_ID, "suplementos")
		};
	}

	/** Nome e origem de um item tirado da loja (para a lista da configuração). */
	#itemOculto(uuid, catalogo) {
		const entrada = catalogo.porUuid.get(uuid);
		if (entrada) return { uuid, nome: entrada.doc.name, img: entrada.doc.img, origem: entrada.categoria };
		const id = idEstoque(this.loja, uuid);
		const item = id ? this.loja.items.get(id) : null;
		if (item) return { uuid, nome: item.name, img: item.img, origem: "Estoque do mercador" };
		return { uuid, nome: "Item não encontrado", img: "icons/svg/hazard.svg", origem: "removido do catálogo ou do inventário" };
	}

	/** Ator base (para tokens não vinculados, as permissões ficam no ator do diretório). */
	#atorBase() {
		return this.loja.isToken ? (this.loja.token?.baseActor ?? this.loja) : this.loja;
	}

	async #descricao(doc) {
		if (this._html.has(doc.uuid)) return this._html.get(doc.uuid);
		const bruto = doc.system?.description?.value ?? "";
		const TE = foundry.applications.ux?.TextEditor?.implementation ?? TextEditor;
		const html = bruto ? await TE.enrichHTML(bruto, { relativeTo: doc, secrets: false }) : "";
		this._html.set(doc.uuid, html);
		return html;
	}

	/* ---------------- Render ---------------- */

	_onRender(context, options) {
		super._onRender?.(context, options);
		const el = this.element;
		const filtro = el.querySelector(".mc-filtro");
		if (filtro) {
			const aplicar = () => {
				this.filtro = filtro.value;
				const termo = normalizar(filtro.value);
				let achados = 0;
				for (const card of el.querySelectorAll(".mc-lista .mc-card")) {
					// com busca, vale a loja inteira; sem busca, só a categoria aberta
					card.hidden = termo ? !normalizar(card.dataset.busca).includes(termo) : "fora" in card.dataset;
					if (!card.hidden) achados++;
				}
				el.querySelector(".mc-filtros")?.classList.toggle("buscando", !!termo);
				const nada = el.querySelector(".mc-sem-resultado");
				if (nada) nada.hidden = !termo || achados > 0;
			};
			filtro.addEventListener("input", aplicar);
			aplicar();
		}
		el.querySelector(".mc-seletor-ator")?.addEventListener("change", (ev) => this.#trocarComprador(ev.target.value));
		for (const input of el.querySelectorAll(".mc-qtd-input")) {
			input.addEventListener("change", (ev) => this.#definirQtd(ev.target.dataset.chave, Math.floor(Number(ev.target.value)) || 0));
		}
		const filtroEnc = el.querySelector(".mc-encomenda-filtro");
		if (filtroEnc) {
			const aplicar = () => {
				this.filtroEncomenda = filtroEnc.value;
				const termo = normalizar(filtroEnc.value);
				for (const op of el.querySelectorAll(".mc-opcao")) op.hidden = !!termo && !op.classList.contains("marcada") && !normalizar(op.dataset.busca).includes(termo);
			};
			filtroEnc.addEventListener("input", aplicar);
			aplicar();
		}
		// o slideout entra deslizando (só quando abre; nos outros renders ele já vem aberto)
		if (this._animarEncomenda) {
			this._animarEncomenda = false;
			requestAnimationFrame(() => {
				for (const x of el.querySelectorAll(".mc-encomenda-slide, .mc-encomenda-fundo")) x.classList.add("aberto");
			});
		}
		for (const input of el.querySelectorAll("input[data-desconto]")) {
			input.addEventListener("change", (ev) => this.#definirDesconto(ev.target.dataset.desconto, ev.target.value));
		}
	}

	async #trocarComprador(uuid) {
		this.atorUuid = uuid;
		this.sacola.clear();
		const carrinho = carrinhoDe(game.user, this.loja);
		await salvarCarrinho(game.user, this.loja, { ...carrinho, ator: uuid });
		this.render();
	}

	async #definirDesconto(userId, valor) {
		const v = Math.min(100, Math.max(0, Math.round(Number(valor) || 0)));
		await this.loja.update({ [`flags.${MODULE_ID}.descontos.${userId}`]: v });
	}

	/* ---------------- Ações ---------------- */

	static #modo(event, target) {
		this.modo = target.dataset.valor;
		this.carrinhoAberto = false;
		this.foco = null;
		this.filtro = "";
		this.render();
	}

	static #tipo(event, target) {
		this.tipo = target.dataset.valor;
		this.categoria = null;
		this.filtro = ""; // a busca vale para a loja toda: escolher uma categoria sai dela
		this.render();
	}

	static #categoria(event, target) {
		this.categoria = target.dataset.valor;
		this.filtro = "";
		this.render();
	}

	static #focar(event, target) {
		this.foco = target.dataset.uuid ?? target.dataset.id;
		if (target.closest(".mc-slideout")) this.carrinhoAberto = false;
		this.render();
	}

	/** Mostra/esconde o slideout do carrinho sem re-renderizar (para a animação). */
	#mostrarCarrinho(aberto) {
		this.carrinhoAberto = aberto;
		for (const el of this.element.querySelectorAll(".mc-slideout, .mc-slideout-fundo")) el.classList.toggle("aberto", aberto);
	}

	static #abrirCarrinho() {
		this.#mostrarCarrinho(true);
	}

	static #fecharCarrinho() {
		this.#mostrarCarrinho(false);
	}

	/**
	 * Define a quantidade de uma linha do carrinho (0 remove), validando estoque e carteira.
	 * `chave` é o uuid do item (item comum) ou o uuid com os aprimoramentos (sob encomenda); a linha
	 * nova de um item sob encomenda vem em `aprim`.
	 */
	async #definirQtd(chave, novaQtd, aprim = null) {
		const catalogo = await carregarCatalogo();
		const cfg = this.cfg;
		const carrinho = carrinhoDe(game.user, this.loja);
		const itens = carrinho.itens.map((i) => ({ ...i }));
		let linha = itens.find((i) => chaveLinha(i.uuid, i.aprim) === chave);
		const uuid = linha?.uuid ?? chave.split("#")[0];
		aprim = linha?.aprim ?? aprim;
		const oferta = resolverOferta(this.loja, cfg, catalogo, uuid, aprim);
		const atual = linha?.qtd ?? 0;
		novaQtd = Math.max(0, novaQtd);
		const salvar = () => salvarCarrinho(game.user, this.loja, { ator: this.atorUuid, itens: itens.filter((i) => i.qtd > 0) });
		if (novaQtd > atual) {
			if (!oferta) {
				ui.notifications.warn("Este item não está mais à venda.");
				return this.render();
			}
			if (oferta.estoque !== null && novaQtd > oferta.estoque) {
				ui.notifications.warn(`O mercador só tem ${textoEstoque(oferta)} de ${oferta.nome}.`);
				return this.render();
			}
			if (!linha) itens.push(linha = temAprim(aprim) ? { uuid, qtd: 0, aprim } : { uuid, qtd: 0 });
			linha.qtd = novaQtd;
			const ator = this.comprador;
			const conta = totalCarrinho(this.loja, cfg, catalogo, { itens }, descontoDe(this.loja, game.user.id));
			if (ator && conta.total > carteiraTC(ator)) {
				ui.notifications.warn(`Tibares insuficientes para comprar ${oferta.nome}.`);
				return this.render();
			}
		} else if (linha) {
			linha.qtd = novaQtd;
		} else return;
		await salvar();
	}

	/** +1/−1 de uma linha do carrinho. */
	static async #carrinho(event, target) {
		const chave = target.dataset.chave;
		const atual = carrinhoDe(game.user, this.loja).itens.find((i) => chaveLinha(i.uuid, i.aprim) === chave)?.qtd ?? 0;
		if (!target.closest(".mc-slideout")) this.foco = chave.split("#")[0];
		await this.#definirQtd(chave, atual + Number(target.dataset.delta));
	}

	static async #removerItem(event, target) {
		await this.#definirQtd(target.dataset.chave, 0);
	}

	/* ---------------- Item sob encomenda ---------------- */

	/** Abre o configurador de melhorias e encantos do item em foco. */
	static #encomendar(event, target) {
		this.encomenda = { uuid: target.dataset.uuid, aprim: aprimVazio() };
		this.filtroEncomenda = "";
		this.abaEncomenda = this.cfg.melhorias ? "melhoria" : "encanto";
		this.carrinhoAberto = false;
		this._animarEncomenda = true;
		this.render();
	}

	/** Fecha o slideout (desliza para fora e só então some do contexto). */
	static #fecharEncomenda() {
		this.#fecharSlideEncomenda();
	}

	#fecharSlideEncomenda() {
		for (const x of this.element.querySelectorAll(".mc-encomenda-slide, .mc-encomenda-fundo")) x.classList.remove("aberto");
		setTimeout(() => {
			this.encomenda = null;
			this.render();
		}, 250);
	}

	static #abaEncomenda(event, target) {
		this.abaEncomenda = target.dataset.aba;
		this.filtroEncomenda = "";
		this.render();
	}

	static #limparEncomenda() {
		if (this.encomenda) this.encomenda.aprim = aprimVazio();
		this.render();
	}

	/** Marca/desmarca uma melhoria, material ou encanto (com os pré-requisitos e os dependentes). */
	static #alternarAprim(event, target) {
		if (!this.encomenda) return;
		const cat = aprimoramentosCarregados();
		const { tipo, key } = target.dataset;
		const a = this.encomenda.aprim;
		if (tipo === "material") {
			a.material = a.material === key ? null : key;
			return this.render();
		}
		const lista = (k) => (cat[k]?.tipo === "encanto" ? a.encantos : a.melhorias);
		if (lista(key).includes(key)) {
			// sai junto quem dependia dela (Pungente sem Certeira)
			const tirar = new Set([key]);
			for (const t of tirar) for (const d of dependentesDe(t, a, cat)) tirar.add(d); // o Set visita os que entram
			a.melhorias = a.melhorias.filter((k) => !tirar.has(k));
			a.encantos = a.encantos.filter((k) => !tirar.has(k));
		} else {
			// pré-requisitos entram junto (e os pré-requisitos deles)
			const incluir = [];
			const comIncluidas = () => ({
				melhorias: [...a.melhorias, ...incluir.filter((x) => cat[x].tipo !== "encanto")],
				encantos: [...a.encantos, ...incluir.filter((x) => cat[x].tipo === "encanto")]
			});
			const visitar = (k) => {
				for (const p of prereqsParaIncluir(k, comIncluidas(), cat)) {
					if (incluir.includes(p)) continue;
					visitar(p);
					incluir.push(p);
				}
			};
			visitar(key);
			for (const k of [...incluir, key]) lista(k).push(k);
			if (incluir.length) ui.notifications.info(`${cat[key].nome}: ${incluir.map((k) => cat[k].nome).join(", ")} entra${incluir.length > 1 ? "m" : ""} junto (pré-requisito).`);
		}
		this.render();
	}

	/** Coloca o item sob encomenda no carrinho (cada clique, mais uma unidade). */
	static async #adicionarEncomenda() {
		if (!this.encomenda || !temAprim(this.encomenda.aprim)) return;
		const { uuid, aprim } = this.encomenda;
		const copia = foundry.utils.deepClone(aprim);
		const chave = chaveLinha(uuid, copia);
		const atual = carrinhoDe(game.user, this.loja).itens.find((i) => chaveLinha(i.uuid, i.aprim) === chave)?.qtd ?? 0;
		await this.#definirQtd(chave, atual + 1, copia);
		if (carrinhoDe(game.user, this.loja).itens.some((i) => chaveLinha(i.uuid, i.aprim) === chave)) {
			const base = (await carregarCatalogo()).porUuid.get(uuid)?.doc.name ?? "O item";
			ui.notifications.info(`${nomeComAprim(base, copia)} está no carrinho.`);
			this.#fecharSlideEncomenda();
		}
	}

	static async #esvaziar() {
		const ok = await foundry.applications.api.DialogV2.confirm({
			window: { title: this.cfg.nome },
			content: "<p>Tirar todos os itens do carrinho?</p>"
		});
		if (!ok) return;
		await salvarCarrinho(game.user, this.loja, { ator: this.atorUuid, itens: [] });
	}

	static async #finalizar(event, target) {
		const ator = this.comprador;
		if (!ator || this.ocupado) return;
		const carrinho = carrinhoDe(game.user, this.loja);
		const totalEsperado = Number(target.dataset.total);
		const ok = await foundry.applications.api.DialogV2.confirm({
			window: { title: this.cfg.nome },
			content: `<p>Comprar os itens do carrinho para <strong>${ator.name}</strong> por <strong>${formatarTC(totalEsperado)}</strong>?</p>`
		});
		if (!ok) return;
		this.ocupado = true;
		this.render();
		const r = await pedir("comprar", { lojaUuid: this.loja.uuid, atorUuid: ator.uuid, itens: carrinho.itens, totalEsperado });
		this.ocupado = false;
		if (r.ok) {
			this.carrinhoAberto = false;
			ui.notifications.info(`Compra concluída: ${formatarTC(r.total)}.`);
		}
		else ui.notifications.warn(r.erro);
		this.render();
	}

	/** +1/−1 de um item na sacola de venda. */
	static #sacola(event, target) {
		const id = target.dataset.id;
		const item = this.comprador?.items.get(id);
		if (!item) return;
		const atual = this.sacola.get(id) ?? 0;
		const novo = Math.min(qtdItem(item), Math.max(0, atual + Number(target.dataset.delta)));
		if (novo) this.sacola.set(id, novo);
		else this.sacola.delete(id);
		this.foco = id;
		this.render();
	}

	/** Coloca na sacola todas as unidades do item (ou tira todas, se já estavam). */
	static #sacolaTudo(event, target) {
		const id = target.dataset.id;
		const item = this.comprador?.items.get(id);
		if (!item) return;
		if (this.sacola.get(id) === qtdItem(item)) this.sacola.delete(id);
		else this.sacola.set(id, qtdItem(item));
		this.foco = id;
		this.render();
	}

	static #limparSacola() {
		this.sacola.clear();
		this.render();
	}

	static async #vender(event, target) {
		const ator = this.comprador;
		if (!ator || this.ocupado || !this.sacola.size) return;
		const totalEsperado = Number(target.dataset.total);
		const equipados = [...this.sacola.keys()].map((id) => ator.items.get(id)).filter((i) => i?.system?.equipado);
		const ok = await foundry.applications.api.DialogV2.confirm({
			window: { title: this.cfg.nome },
			content: `<p>Vender os itens marcados de <strong>${ator.name}</strong> por <strong>${formatarTC(totalEsperado)}</strong>?</p>`
				+ (equipados.length ? `<p><i class="fa-solid fa-triangle-exclamation"></i> Itens equipados: ${equipados.map((i) => i.name).join(", ")}.</p>` : "")
		});
		if (!ok) return;
		this.ocupado = true;
		this.render();
		const itens = [...this.sacola].map(([id, qtd]) => ({ id, qtd }));
		const r = await pedir("vender", { lojaUuid: this.loja.uuid, atorUuid: ator.uuid, itens, totalEsperado });
		this.ocupado = false;
		if (r.ok) {
			this.sacola.clear();
			this.foco = null;
			ui.notifications.info(`Venda concluída: +${formatarTC(r.total)}.`);
		} else ui.notifications.warn(r.erro);
		this.render();
	}

	/* ---------------- Configuração (mestre) ---------------- */

	static #escolherImagem(event, target) {
		const input = this.element.querySelector("input[name=imagem]");
		const FP = foundry.applications.apps?.FilePicker?.implementation ?? FilePicker;
		new FP({
			type: "image",
			current: input.value,
			callback: (caminho) => {
				input.value = caminho;
				const img = this.element.querySelector(".mc-config-retrato");
				if (img) img.src = caminho;
			}
		}).render(true);
	}

	/** Marca as categorias de um perfil pronto (sem salvar ainda). */
	static #perfil(event, target) {
		const perfil = PERFIS.find((p) => p.id === target.dataset.perfil);
		if (!perfil) return;
		const somar = event.shiftKey;
		for (const cb of this.element.querySelectorAll("input[name=categoria]")) {
			const dentro = perfil.categorias.includes(cb.value);
			cb.checked = somar ? cb.checked || dentro : dentro;
		}
	}

	static async #salvarConfig() {
		const el = this.element;
		const valor = (n) => el.querySelector(`[name=${n}]`);
		const numero = (n, padrao, max) => {
			const v = Math.round(Number(valor(n)?.value));
			return Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : padrao;
		};
		const config = {
			ativo: valor("ativo").checked,
			nome: valor("nome").value.trim(),
			imagem: valor("imagem").value.trim(),
			saudacao: valor("saudacao").value.trim(),
			categorias: [...el.querySelectorAll("input[name=categoria]:checked")].map((cb) => cb.value),
			margem: numero("margem", 100, 1000),
			taxaCompra: numero("taxaCompra", 50, 100),
			compra: valor("compra").checked,
			revender: valor("revender").checked,
			melhorias: valor("melhorias").checked,
			encantos: valor("encantos").checked,
			ocultos: this.cfg.ocultos
		};
		await this.loja.update({ [`flags.${MODULE_ID}.config`]: config });
		// a loja abre pelo token sem permissão no ator (ver patchPermissaoDoToken)
		if (valor("esconder")?.checked) {
			await this.#atorBase().update({ "ownership.default": CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE });
		}
		ui.notifications.info(config.ativo ? `${config.nome || this.loja.name}: loja aberta.` : `${config.nome || this.loja.name}: loja fechada.`);
		if (config.ativo) this.modo = "comprar";
		this.render();
	}

	/* ---------------- Itens tirados da loja (mestre) ---------------- */

	async #salvarOcultos(ocultos) {
		await this.loja.update({ [`flags.${MODULE_ID}.config.ocultos`]: [...new Set(ocultos)] });
	}

	/** Tira um item da loja: some da lista dos jogadores e não pode mais ser comprado. */
	static async #ocultarItem(event, target) {
		if (!game.user.isGM) return;
		const uuid = target.dataset.uuid;
		const nome = target.dataset.nome;
		const ok = await foundry.applications.api.DialogV2.confirm({
			window: { title: this.cfg.nome },
			content: `<p>Tirar <strong>${nome}</strong> da loja?</p><p class="hint">Ele some da lista dos jogadores e sai dos carrinhos. Você pode devolvê-lo em <em>Configurar</em>.</p>`
		});
		if (!ok) return;
		if (this.foco === uuid) this.foco = null;
		await this.#salvarOcultos([...this.cfg.ocultos, uuid]);
		ui.notifications.info(`${nome} não está mais à venda.`);
	}

	/** Devolve um item à loja. */
	static async #restaurarItem(event, target) {
		if (!game.user.isGM) return;
		await this.#salvarOcultos(this.cfg.ocultos.filter((u) => u !== target.dataset.uuid));
	}

	static async #restaurarTodos() {
		if (!game.user.isGM) return;
		await this.#salvarOcultos([]);
	}

	static #abrirFicha() {
		this.loja.sheet?.render(true);
	}
}
