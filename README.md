# T20 — Mercador

Lojas de mercadores para **Tormenta20** no Foundry VTT (v14). O mestre transforma um ator (ou um token) em mercador; os jogadores abrem a loja com duplo clique no token, montam um carrinho, compram e vendem seus itens. O visual segue o da loja do *T20 — Construtor de Ficha*.

## Para o mestre

**Criar um mercador**
- HUD do token → botão da loja (ícone de barraca). Num token que ainda não é mercador, o botão abre a configuração. Num mercador, o clique abre a loja e o botão direito abre a configuração.
- Também dá pelo cabeçalho da ficha (*Transformar em mercador* / *Configurar mercador*) ou pelo menu de contexto do diretório de atores.

**Configuração**
- **Loja aberta**: liga/desliga o mercador.
- **Nome da loja**, **imagem do vendedor** (retrato redondo no topo da loja) e **fala do vendedor**.
- **O que vende**: categorias da loja do Construtor (armas simples/marciais/exóticas/de fogo, munições, armaduras, escudos, equipamento de aventura, ferramentas, vestuário, esotérico, alquímicos, alimentação, animais, veículos). Há perfis prontos: *Itens de aventureiro*, *Armas e armaduras*, *Alquimista*, *Esotérico*, *Estábulo e veículos* e *Empório*. Use Shift+clique num perfil para somá-lo às categorias já marcadas.
- **Estoque próprio**: os itens no inventário do ator também ficam à venda, em *Estoque do mercador*, com quantidade limitada. Os itens das categorias não têm limite de estoque.
- **Preço de venda** (% do preço de tabela, padrão 100%) e **quanto paga pelos itens** (padrão 50%, ou seja, metade do preço).
- **Compra itens dos jogadores** e **revender o que comprou** (os itens vendidos pelos jogadores vão para o estoque do mercador).
- **Itens sob encomenda**: se o mercador faz armas, armaduras, escudos e esotéricos com **melhorias e material especial**, e se faz **itens mágicos (encantos)**. As duas opções vêm ligadas; valem para os itens das categorias que ele vende.
- **Tirar um item da loja**: na aba *Comprar*, clique no item e use *Tirar da loja* (só o mestre vê o botão). O item some para os jogadores, sai dos carrinhos e não pode mais ser comprado. Funciona para itens das categorias e do estoque próprio (que continuam no inventário do ator). Para devolver, use a lista *Itens tirados da loja* em *Configurar*.
- **Permissão**: os jogadores abrem a loja com duplo clique no token mesmo sem permissão no ator, então o mercador não precisa aparecer na lista de atores deles. Se o ator já estiver visível para todos (como nos mercadores criados em versões anteriores), marque *Esconder da lista de atores dos jogadores* e salve. Permissões dadas a um jogador específico não são alteradas.

**Vínculo com o token**: a configuração fica no ator. Num token vinculado, ela vale para todos os tokens do ator. Num token não vinculado, a configuração e o estoque valem só para aquele token. Assim um mesmo ator "Ferreiro" pode virar várias lojas diferentes.

**Carrinhos e descontos**: na aba *Comprar*, o mestre vê os carrinhos dos jogadores em tempo real (itens, carteira, subtotal e total). Ao lado de cada um há um campo de **desconto (%)**, que o jogador vê na hora. O desconto é usado na compra seguinte e depois volta a zero.

Duplo clique no token de um mercador abre a loja. Para abrir a ficha, segure **Alt** no duplo clique ou use o diretório de atores.

## Para os jogadores

- **Comprar**: escolha o tipo e a categoria, ou use o campo de busca, que procura em todas as categorias e no estoque do mercador ao mesmo tempo (clicar numa categoria limpa a busca). Clique num item para ver os detalhes e use *Adicionar*. O carrinho mostra o subtotal, o desconto, o total e quanto restará. *Finalizar compra* desconta os tibares e põe os itens no inventário. Consumíveis e tesouros com o mesmo nome se empilham.
- **Vender**: marque os itens do inventário (e as quantidades) e confirme. O mercador paga a porcentagem configurada (padrão: metade do preço). Itens que no livro vêm em pacote (ex.: flechas ×20) são avaliados por unidade.
- *Negociando como* escolhe o personagem quando você controla mais de um.
- **Encomendar**: numa arma, armadura, escudo ou esotérico das categorias, use *Encomendar com melhorias ou encantos*. Escolha as melhorias, o material especial e os encantos (passe o mouse sobre cada um para ver o que faz). O preço é calculado na hora e o item vai para o carrinho com o nome dos aprimoramentos, como *Espada longa (Certeira, Pungente, Flamejante)*.

## Itens sob encomenda

- **Regras**: até 4 melhorias por item (o material especial conta como uma) e até 3 encantos. Cada opção aparece só nos itens em que serve. Pré-requisitos entram junto ao escolher (Pungente traz Certeira) e saem junto ao tirar. Opções incompatíveis (Maciça e Precisa) ficam bloqueadas.
- **Preço** (Tormenta20, p. 164-165 e 334): preço do item + melhorias pela quantidade (1: T$ 300, 2: T$ 3.000, 3: T$ 9.000, 4: T$ 18.000) + preço do material para o tipo do item + encantos (1: T$ 18.000, 2: T$ 36.000, 3: T$ 72.000). A margem do mercador vale sobre o total. Materiais sem preço tabelado não são vendidos.
- **Item pronto para usar**: o mestre fabrica o item na compra, já com os efeitos:
  - os aprimoramentos do livro básico vêm do compêndio de melhorias e encantos do Tormenta20 (1.6+) e aparecem na aba nativa do sistema;
  - os demais (Heróis, Ameaças e Deuses de Arton) vêm do catálogo do módulo (`data/aprimoramentos.json`);
  - com o **T20 Hayd Itens** ativo, quem monta o item é ele, com as automações e a aba *Melhorias & Encantos* dele. O módulo não depende dele.
- O catálogo é gerado a partir do t20-hayd-itens com `node tools/gerar-aprimoramentos.mjs ../t20-hayd-itens`.

## Como funciona

- As transações são feitas pelo **mestre conectado**: o jogador envia o pedido por socket e o mestre confere o preço, o estoque e o dinheiro antes de mexer nos inventários. Sem mestre online, não há negociação.
- O resumo de cada compra ou venda vai para o chat, sussurrado ao jogador e aos mestres.
- Moedas: T$ 1 = 10 TC, TO 1 = T$ 10 e a platina vale T$ 100. Moedas maiores só são trocadas quando é preciso; o troco volta em T$ e TC.
- Catálogo: compêndio `tormenta20.equipamentos`, sem as pastas *Tesouro* e *Itens de Origem*. Com a configuração *Itens dos Suplementos de Arton* ligada e o módulo ativo, entram também os itens comuns (não mágicos) dos suplementos.
- Os carrinhos ficam nas flags do usuário e os descontos e a configuração nas flags do ator (`flags.t20-mercador`).

## Créditos

O catálogo de melhorias, encantos e materiais (`data/aprimoramentos.json`) é derivado do T20 Hayd Itens, © 2026 Hayd, sob licença MIT.

## API

```js
const api = game.modules.get("t20-mercador").api;
api.abrirLoja(actorOuToken);      // abre a loja
api.configurarLoja(actorOuToken); // abre na configuração (mestre)
api.ehMercador(actorOuToken);
```
